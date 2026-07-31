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
import type { Target } from './target.js';
import { CompileError } from './providers/types.js';
import type { LlmProvider } from './providers/types.js';

/**
 * Thinking is enabled by default on the recommended model and `max_tokens`
 * bounds thinking plus visible output together, so this needs headroom well
 * beyond the size of a PromptSpec or the object can truncate mid-emit.
 */
const MAX_TOKENS = 16_000;

export interface CompileInput {
  intent: string;
  target: Target;
  repo?: RepoContext | undefined;
  signal?: AbortSignal | undefined;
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
  // FR-004: reject locally, without contacting any backend.
  if (input.intent.trim() === '') {
    throw new CompileError(
      'empty-intent',
      'Enter what you want the AI to do, and this will compile it into a structured prompt.',
    );
  }

  throwIfAborted(input.signal);

  const request = {
    system: META_PROMPT_SYSTEM,
    messages: [{ role: 'user' as const, content: buildUserMessage(input) }],
    maxTokens: MAX_TOKENS,
    signal: input.signal,
    // Only sent to backends that can honour it. Validation runs either way.
    ...(provider.capabilities.supportsConstrainedDecoding
      ? { jsonSchema: { name: PROMPT_SPEC_SCHEMA_NAME, schema: PROMPT_SPEC_JSON_SCHEMA } }
      : {}),
  };

  const result = await provider.complete(request);

  throwIfAborted(input.signal);

  // extractJson and parsePromptSpec both throw CompileError('malformed-output')
  // with a message naming the offending field.
  const spec = parsePromptSpec(extractJson(result.text));

  return {
    spec,
    markdown: renderPrompt(spec, input.target),
    providerId: provider.id,
    modelId: result.modelId,
  };
}
