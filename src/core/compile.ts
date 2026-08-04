/**
 * Compilation orchestration: intent → provider → extract → validate → render.
 *
 * Host-agnostic (Constitution I) and fully testable against a fake provider
 * with no network (Constitution VI).
 */

import { extractJson } from './json.js';
import { buildUserMessage, META_PROMPT_SYSTEM } from './recipes.js';
import { renderPrompt } from './render.js';
import {
  parsePromptSpec,
  PROMPT_SPEC_JSON_SCHEMA,
  PROMPT_SPEC_SCHEMA_NAME,
} from './schema.js';
import type { PromptSpec } from './schema.js';
import type { RepoContext } from './repo.js';
import type { ContextAttachment } from './contextAttachments.js';
import type { Target } from './target.js';
import { CompileError } from './providers/types.js';
import type { CompletionRequest, LlmProvider, ProviderCapabilities } from './providers/types.js';

/**
 * Thinking is enabled by default on the recommended model and `max_tokens`
 * bounds thinking plus visible output together, so this needs headroom well
 * beyond the size of a PromptSpec or the object can truncate mid-emit.
 */
const MAX_TOKENS = 16_000;

/** Stages reported for diagnosis. A hung compile must be attributable. */
export type CompileStage =
  | 'validating-intent'
  | 'building-request'
  | 'awaiting-model'
  | 'parsing-response'
  | 'rendering';

export interface CompileInput {
  intent: string;
  target: Target;
  repo?: RepoContext | undefined;
  attachments?: readonly ContextAttachment[] | undefined;
  signal?: AbortSignal | undefined;
  /**
   * Wall-clock budget. Without one, a backend that never responds leaves the
   * caller waiting forever with no way to distinguish slow from wedged.
   */
  timeoutMs?: number | undefined;
  onStage?: ((stage: CompileStage) => void) | undefined;
}

export function buildCompletionRequest(
  input: CompileInput,
  capabilities: ProviderCapabilities,
  signal?: AbortSignal,
): CompletionRequest {
  return {
    system: META_PROMPT_SYSTEM,
    messages: [{ role: 'user', content: buildUserMessage(input) }],
    maxTokens: MAX_TOKENS,
    ...(signal ? { signal } : {}),
    ...(capabilities.supportsConstrainedDecoding
      ? { jsonSchema: { name: PROMPT_SPEC_SCHEMA_NAME, schema: PROMPT_SPEC_JSON_SCHEMA } }
      : {}),
  };
}

export interface CompileOutput {
  spec: PromptSpec;
  markdown: string;
  providerId: string;
  modelId: string;
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) {
    throw new CompileError('cancelled', 'Compilation was cancelled.');
  }
}

/**
 * Compile a rough intent into a validated, rendered prompt.
 *
 * @throws {CompileError} Always a CompileError with a specific `kind`; callers
 * can rely on that to report a cause rather than a raw payload (SC-006).
 */
export async function compilePrompt(
  input: CompileInput,
  provider: LlmProvider,
): Promise<CompileOutput> {
  const stage = input.onStage ?? ((): void => {});

  stage('validating-intent');
  // FR-004: reject locally, without contacting any backend.
  if (input.intent.trim() === '') {
    throw new CompileError(
      'empty-intent',
      'Enter what you want the AI to do, and this will compile it into a structured prompt.',
    );
  }

  throwIfAborted(input.signal);

  stage('building-request');

  // Combine the caller's signal with a timeout. The provider sees one signal
  // and does not need to know which fired; the flag below tells them apart so
  // "nobody responded" is never reported as "you cancelled".
  const controller = new AbortController();
  let timedOut = false;
  const onCallerAbort = (): void => controller.abort();
  input.signal?.addEventListener('abort', onCallerAbort, { once: true });

  const timer =
    input.timeoutMs !== undefined && input.timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, input.timeoutMs)
      : undefined;

  const failedWith = (): CompileError | undefined => {
    if (timedOut) {
      const seconds = Math.round((input.timeoutMs ?? 0) / 1000);
      return new CompileError(
        'timeout',
        `The model did not respond within ${seconds}s. It may still be working, the backend may be ` +
          'rate-limited, or a pending permission prompt may be blocking the request. ' +
          'Raise promptConstructor.timeoutSeconds if compiles are simply slow.',
      );
    }
    if (input.signal?.aborted) {
      return new CompileError('cancelled', 'Compilation was cancelled.');
    }
    return undefined;
  };

  try {
    const request = buildCompletionRequest(input, provider.capabilities, controller.signal);

    stage('awaiting-model');

    // Race the request against the abort rather than merely signalling it.
    // Signalling alone is not enough: a provider that ignores the signal, or a
    // socket that never closes, leaves this await pending forever — which is
    // exactly the wedged state the timeout exists to prevent.
    let fireAbort: (() => void) | undefined;
    const abortRace = new Promise<never>((_, reject) => {
      const fire = (): void =>
        reject(failedWith() ?? new CompileError('cancelled', 'Compilation was cancelled.'));
      if (controller.signal.aborted) {
        fire();
        return;
      }
      fireAbort = fire;
      controller.signal.addEventListener('abort', fire, { once: true });
    });
    // If the request wins the race, this promise may still reject later with
    // nobody listening. Observe it so it never becomes an unhandled rejection.
    abortRace.catch(() => undefined);

    let result;
    try {
      result = await Promise.race([provider.complete(request), abortRace]);
    } catch (e) {
      throw failedWith() ?? e;
    } finally {
      if (fireAbort) {
        controller.signal.removeEventListener('abort', fireAbort);
      }
    }

    const aborted = failedWith();
    if (aborted) {
      throw aborted;
    }

    stage('parsing-response');
    // extractJson and parsePromptSpec both throw CompileError('malformed-output')
    // with a message naming the offending field.
    const spec = parsePromptSpec(extractJson(result.text));

    stage('rendering');
    return {
      spec,
      markdown: renderPrompt(spec, input.target),
      providerId: provider.id,
      modelId: result.modelId,
    };
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
    input.signal?.removeEventListener('abort', onCallerAbort);
  }
}
