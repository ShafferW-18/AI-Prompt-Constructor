import * as vscode from 'vscode';
import { emptyResponseMessage, summarizeParts } from '../../core/providers/responseParts.js';
import { CompileError } from '../../core/providers/types.js';
import type {
  CompletionRequest,
  CompletionResult,
  LlmProvider,
  ProviderCapabilities,
} from '../../core/providers/types.js';
import { log } from '../log.js';

/**
 * Copilot backend, via the VS Code Language Model API.
 *
 * This is the zero-configuration path (Constitution Principle IV): it borrows
 * the model access the user already has, so no credential is ever required.
 *
 * Two properties of this API shape the implementation:
 *
 *  1. There is no system role. The stable system prefix is prepended as the
 *     first user message instead. Prefix caching is handled by the provider
 *     behind this API, not by us.
 *  2. There is no schema-constrained decoding, so `supportsConstrainedDecoding`
 *     is false and the core falls back to fence-tolerant extraction plus
 *     validation. Validation runs on both paths regardless (Principle III).
 */

/** Bridge an AbortSignal to the CancellationToken this API expects. */
function tokenFrom(signal: AbortSignal | undefined): {
  token: vscode.CancellationToken;
  dispose: () => void;
} {
  const source = new vscode.CancellationTokenSource();
  if (signal) {
    if (signal.aborted) {
      source.cancel();
    } else {
      const onAbort = (): void => source.cancel();
      signal.addEventListener('abort', onAbort, { once: true });
      return {
        token: source.token,
        dispose: () => {
          signal.removeEventListener('abort', onAbort);
          source.dispose();
        },
      };
    }
  }
  return { token: source.token, dispose: () => source.dispose() };
}

/**
 * Name a response part for a diagnostic message.
 *
 * `instanceof` for the kinds this API documents, then the runtime constructor
 * name for anything else. The stream's type ends in `unknown` as an explicit
 * placeholder for parts that do not exist yet, so an unrecognised part must be
 * *described* rather than dropped — being told "a ThinkingPart arrived" is what
 * turns the next report of this into something actionable.
 */
function partKind(part: unknown): string {
  if (part instanceof vscode.LanguageModelTextPart) return 'text';
  if (part instanceof vscode.LanguageModelToolCallPart) return 'tool-call';
  if (part instanceof vscode.LanguageModelDataPart) return 'data';
  const name = (part as { constructor?: { name?: string } })?.constructor?.name;
  return name !== undefined && name !== 'Object' ? name : typeof part;
}

function toCompileError(e: unknown, signal: AbortSignal | undefined): CompileError {
  if (CompileError.is(e)) {
    return e;
  }
  if (signal?.aborted || (e instanceof vscode.CancellationError)) {
    return new CompileError('cancelled', 'Compilation was cancelled.');
  }
  if (e instanceof vscode.LanguageModelError) {
    switch (e.code) {
      case 'NoPermissions':
        return new CompileError(
          'consent-denied',
          'Access to Copilot models was declined. Run the command again and choose Allow to grant it.',
          { cause: e },
        );
      case 'Blocked':
        return new CompileError(
          'refused',
          'Copilot declined this request. Rephrasing the intent may help.',
          { cause: e },
        );
      case 'NotFound':
        return new CompileError(
          'no-backend',
          'The requested Copilot model is unavailable. Clear promptConstructor.copilot.family to auto-select one.',
          { cause: e },
        );
      default:
        return new CompileError('network', `Copilot request failed: ${e.message}`, { cause: e });
    }
  }
  const message = e instanceof Error ? e.message : String(e);
  return new CompileError('unknown', `Copilot request failed: ${message}`, { cause: e });
}

export class VsCodeLmProvider implements LlmProvider {
  // The id stays `copilot` because it maps to the user-facing setting value,
  // which is what people recognise. The label reports the vendor that actually
  // answered, which may not be Copilot at all.
  readonly id = 'copilot';
  readonly label: string;
  readonly capabilities: ProviderCapabilities = { supportsConstrainedDecoding: false };

  private readonly model: vscode.LanguageModelChat;

  private constructor(model: vscode.LanguageModelChat) {
    this.model = model;
    this.label = `Editor model (${model.vendor})`;
  }

  /**
   * Enumerate available models at runtime and pick one.
   *
   * Families are never hardcoded: the published family list lags what Copilot
   * actually ships and varies by the user's plan. `family` pins a choice when
   * the user has set one, otherwise the first offered model wins.
   *
   * Returns undefined when no model is available, so the caller can fall back
   * rather than treating it as an error.
   */
  static async create(family: string): Promise<VsCodeLmProvider | undefined> {
    // No vendor filter. The selector is optional, so filtering to Copilot was
    // a self-imposed restriction that excluded every other provider — including
    // ones that do not exist yet, which is what Principle II forbids elsewhere.
    const models = await vscode.lm.selectChatModels(family === '' ? undefined : { family });
    const chosen = models[0];

    // Which model answers is otherwise unknowable after the fact: with no family
    // pinned this is "whichever the editor happened to list first", and that
    // choice explains most of what can go wrong downstream.
    if (chosen === undefined) {
      log(`copilot: no models offered${family === '' ? '' : ` for family "${family}"`}`);
      return undefined;
    }
    log(
      `copilot: selected ${chosen.vendor}/${chosen.family} ` +
        `(${models.length} offered${family === '' ? ', none pinned' : `, pinned to "${family}"`})`,
    );
    return new VsCodeLmProvider(chosen);
  }

  /** What the editor is actually offering, across all vendors. */
  static async availableModels(): Promise<Array<{ vendor: string; family: string }>> {
    const models = await vscode.lm.selectChatModels();
    const seen = new Set<string>();
    const out: Array<{ vendor: string; family: string }> = [];
    for (const m of models) {
      const key = `${m.vendor}/${m.family}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push({ vendor: m.vendor, family: m.family });
      }
    }
    return out;
  }

  /** Family names only, for a terse "available: …" message. */
  static async availableFamilies(): Promise<string[]> {
    return (await VsCodeLmProvider.availableModels()).map((m) => m.family);
  }

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    const { token, dispose } = tokenFrom(req.signal);
    try {
      // No system role in this API — the stable prefix leads as a user turn.
      const messages = [
        vscode.LanguageModelChatMessage.User(req.system),
        ...req.messages.map((m) =>
          m.role === 'assistant'
            ? vscode.LanguageModelChatMessage.Assistant(m.content)
            : vscode.LanguageModelChatMessage.User(m.content),
        ),
      ];

      const response = await this.model.sendRequest(messages, {}, token);

      // The part stream, not the `text` view. `text` is documented as the stream
      // with every non-text part filtered out, so a model answering in reasoning
      // or tool-call parts reads as a silent empty string through it — the whole
      // response discarded, with nothing left to explain why.
      let text = '';
      const kinds: string[] = [];
      const parts: unknown[] = [];
      for await (const part of response.stream) {
        kinds.push(partKind(part));
        parts.push(part);
        if (part instanceof vscode.LanguageModelTextPart) {
          text += part.value;
        }
      }

      // Reading the stream and keeping text parts is *equivalent* to the `text`
      // view — so on its own the change above buys diagnosis, not recovery, and it
      // would regress if `instanceof` ever failed on a part that really is text
      // (a different module realm is the usual way that happens).
      //
      // This fallback runs only where the request was already lost: any part
      // carrying a string `value` is taken as text. It cannot do worse than the
      // empty string that was the alternative, and it recovers the realm case
      // outright. Restricted to the already-failed path because a reasoning part
      // also carries a `value`, and folding reasoning into the output when the
      // real answer is present would corrupt a working compile.
      if (text.trim() === '') {
        const salvaged = parts
          .map((p) => (p as { value?: unknown }).value)
          .filter((v): v is string => typeof v === 'string')
          .join('');
        if (salvaged.trim() !== '') {
          log(
            `copilot: recovered ${salvaged.length} chars from non-text parts ` +
              `(${summarizeParts(kinds)}) — text parts were not recognised`,
          );
          text = salvaged;
        }
      }

      if (req.signal?.aborted) {
        throw new CompileError('cancelled', 'Compilation was cancelled.');
      }
      if (text.trim() === '') {
        // Logged as well as thrown: the message has to stay readable, and the
        // part sequence is the part a bug report needs.
        log(
          `copilot: no text in response from ${this.model.vendor}/${this.model.family} ` +
            `(${kinds.length === 0 ? 'no parts at all' : summarizeParts(kinds)})`,
        );
        throw new CompileError('malformed-output', emptyResponseMessage(this.label, kinds));
      }
      log(
        `copilot: ${text.length} chars from ${this.model.vendor}/${this.model.family} ` +
          `(${summarizeParts(kinds)})`,
      );

      return { text, modelId: `${this.model.vendor}/${this.model.family}` };
    } catch (e) {
      throw toCompileError(e, req.signal);
    } finally {
      dispose();
    }
  }
}
