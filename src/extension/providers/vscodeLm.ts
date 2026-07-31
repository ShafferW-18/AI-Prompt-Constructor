import * as vscode from 'vscode';
import { CompileError } from '../../core/providers/types.js';
import type {
  CompletionRequest,
  CompletionResult,
  LlmProvider,
  ProviderCapabilities,
} from '../../core/providers/types.js';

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
  readonly id = 'copilot';
  readonly label = 'Copilot';
  readonly capabilities: ProviderCapabilities = { supportsConstrainedDecoding: false };

  private readonly model: vscode.LanguageModelChat;

  private constructor(model: vscode.LanguageModelChat) {
    this.model = model;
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
    const models = await vscode.lm.selectChatModels(
      family === '' ? { vendor: 'copilot' } : { vendor: 'copilot', family },
    );
    const chosen = models[0];
    return chosen ? new VsCodeLmProvider(chosen) : undefined;
  }

  /** Human-readable list of what is on offer, for the no-backend message. */
  static async availableFamilies(): Promise<string[]> {
    const models = await vscode.lm.selectChatModels({ vendor: 'copilot' });
    return [...new Set(models.map((m) => m.family))];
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

      let text = '';
      for await (const chunk of response.text) {
        text += chunk;
      }

      if (req.signal?.aborted) {
        throw new CompileError('cancelled', 'Compilation was cancelled.');
      }
      if (text.trim() === '') {
        throw new CompileError('malformed-output', 'Copilot returned an empty response.');
      }

      return { text, modelId: `${this.model.vendor}/${this.model.family}` };
    } catch (e) {
      throw toCompileError(e, req.signal);
    } finally {
      dispose();
    }
  }
}
