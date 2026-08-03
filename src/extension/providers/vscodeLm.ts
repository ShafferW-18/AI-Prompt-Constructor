import * as vscode from 'vscode';
import { noTextMessage, summarizeParts } from '../../core/providers/responseParts.js';
import type { AttemptReport } from '../../core/providers/responseParts.js';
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
  readonly capabilities: ProviderCapabilities = { supportsConstrainedDecoding: false };

  /**
   * The vendor named to the operator.
   *
   * Derived rather than fixed at construction, because with a fallback the model
   * that answers is not always the first one offered. Reporting the first would
   * name a vendor that did not serve the prompt — and since the status line
   * shows the family without its vendor, the two together would read as a model
   * belonging to the wrong provider.
   */
  get label(): string {
    return `Editor model (${(this.answered ?? this.models[0]).vendor})`;
  }

  /**
   * Every model the editor offered, in the order it offered them.
   *
   * All of them rather than just the first, because the first is not reliably
   * able to answer — see `complete`.
   */
  private readonly models: readonly vscode.LanguageModelChat[];

  /** The model that last answered, once one has. */
  private answered: vscode.LanguageModelChat | undefined;

  private constructor(models: readonly vscode.LanguageModelChat[]) {
    this.models = models;
  }

  /**
   * Enumerate available models at runtime.
   *
   * Families are never hardcoded: the published family list lags what Copilot
   * actually ships and varies by the user's plan. `family` narrows the list when
   * the user has pinned one.
   *
   * Returns undefined when no model is available, so the caller can fall back
   * rather than treating it as an error.
   */
  static async create(family: string): Promise<VsCodeLmProvider | undefined> {
    // No vendor filter. The selector is optional, so filtering to Copilot was
    // a self-imposed restriction that excluded every other provider — including
    // ones that do not exist yet, which is what Principle II forbids elsewhere.
    const models = await vscode.lm.selectChatModels(family === '' ? undefined : { family });

    if (models.length === 0) {
      log(`copilot: no models offered${family === '' ? '' : ` for family "${family}"`}`);
      return undefined;
    }

    // Which model answers is otherwise unknowable after the fact, and the choice
    // explains most of what can go wrong downstream.
    log(
      `copilot: ${models.length} model(s) offered` +
        `${family === '' ? ', none pinned' : `, pinned to "${family}"`}: ` +
        models.map((m) => `${m.vendor}/${m.family}`).join(', '),
    );
    return new VsCodeLmProvider(models);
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

  /**
   * Send to one model and read its whole response.
   *
   * Reads the part stream rather than the `text` view. `text` is documented as
   * that stream with every non-text part filtered out, so a model answering in
   * reasoning or tool-call parts reads as a silent empty string through it — the
   * response discarded with nothing left to explain why.
   */
  private async stream(
    model: vscode.LanguageModelChat,
    messages: vscode.LanguageModelChatMessage[],
    token: vscode.CancellationToken,
  ): Promise<{ text: string; kinds: string[] }> {
    const response = await model.sendRequest(messages, {}, token);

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

    // Keeping text parts off the stream is *equivalent* to reading `text`, so the
    // change above buys diagnosis rather than recovery — and it would regress if
    // `instanceof` ever failed on a part that really is text (a different module
    // realm is the usual cause).
    //
    // This fallback runs only where the attempt had already produced nothing: any
    // part carrying a string `value` is taken as text. It cannot do worse than the
    // empty string it replaces, and it recovers the realm case outright. Confined
    // to the failed path because a reasoning part also carries a `value`, and
    // folding reasoning into a working compile would corrupt it.
    if (text.trim() === '') {
      const salvaged = parts
        .map((p) => (p as { value?: unknown }).value)
        .filter((v): v is string => typeof v === 'string')
        .join('');
      if (salvaged.trim() !== '') {
        log(
          `copilot: recovered ${salvaged.length} chars from unrecognised parts ` +
            `(${summarizeParts(kinds)}) — text parts were not recognised`,
        );
        text = salvaged;
      }
    }

    return { text, kinds };
  }

  /**
   * Compile, trying each offered model until one actually answers.
   *
   * **Why a fallback and not just the first model.** This previously sent to
   * `models[0]` — whichever the editor happened to list first — and treated a
   * silent non-answer as the end of the road. In the field that first model was
   * `copilotcli/claude-sonnet-4.5`, a provider registered by a companion
   * extension, which accepted the request and returned zero parts in zero
   * seconds. A perfectly good Copilot model was sitting behind it in the list,
   * unused.
   *
   * The fallback is deliberately *generic*: no vendor or family is named or
   * ranked here. Principle II forbids branching on a tool's identity, and a
   * blocklist would also be wrong on the merits — it would need updating for
   * every provider that ships, and the property that matters ("does it answer?")
   * is observable at request time. Cheap, too: a provider that cannot serve the
   * request fails immediately rather than after a wait.
   *
   * Cancellation and a declined consent dialog stop the loop rather than being
   * retried against every remaining model — re-prompting for permission N times
   * would be its own defect.
   */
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

      const attempts: AttemptReport[] = [];
      let firstFailure: CompileError | undefined;

      for (const model of this.models) {
        const id = `${model.vendor}/${model.family}`;
        let outcome: { text: string; kinds: string[] };

        try {
          outcome = await this.stream(model, messages, token);
        } catch (e) {
          const failure = toCompileError(e, req.signal);
          if (failure.kind === 'cancelled' || failure.kind === 'consent-denied') {
            throw failure;
          }
          firstFailure ??= failure;
          attempts.push({ model: id, kinds: [], error: failure.message });
          log(`copilot: ${id} failed — ${failure.message}`);
          continue;
        }

        if (req.signal?.aborted) {
          throw new CompileError('cancelled', 'Compilation was cancelled.');
        }

        if (outcome.text.trim() !== '') {
          // Recorded so `label` names the vendor that actually served the prompt.
          this.answered = model;
          log(`copilot: ${outcome.text.length} chars from ${id} (${summarizeParts(outcome.kinds)})`);
          return { text: outcome.text, modelId: id };
        }

        attempts.push({ model: id, kinds: outcome.kinds });
        log(
          `copilot: no text from ${id} ` +
            `(${outcome.kinds.length === 0 ? 'no parts at all' : summarizeParts(outcome.kinds)})` +
            `${this.models.length > 1 ? ' — trying the next model' : ''}`,
        );
      }

      // Every model threw: the underlying error is more actionable than a report
      // saying none of them produced text.
      if (firstFailure !== undefined && attempts.every((a) => a.error !== undefined)) {
        throw firstFailure;
      }
      throw new CompileError('malformed-output', noTextMessage(this.label, attempts));
    } catch (e) {
      throw toCompileError(e, req.signal);
    } finally {
      dispose();
    }
  }
}
