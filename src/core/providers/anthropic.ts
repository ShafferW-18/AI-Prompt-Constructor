/**
 * Anthropic backend.
 *
 * Lives in the core because it needs only an HTTP client — no editor host — so
 * planned MCP and CLI adapters get it for free (Constitution I).
 *
 * Verified against @anthropic-ai/sdk 0.115.0:
 *   output_config.effort : 'low' | 'medium' | 'high' | 'xhigh' | 'max'
 *   output_config.format : { type: 'json_schema', schema }
 *   response.stop_details: RefusalStopDetails | null
 */

import Anthropic from '@anthropic-ai/sdk';
import { CompileError } from './types.js';
import type {
  CompletionRequest,
  CompletionResult,
  LlmProvider,
  ProviderCapabilities,
} from './types.js';

export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export interface AnthropicProviderOptions {
  apiKey: string;
  model: string;
  effort: Effort;
}

/** Translate an SDK failure into a cause the user can act on (SC-006). */
function toCompileError(e: unknown): CompileError {
  if (CompileError.is(e)) {
    return e;
  }
  if (e instanceof Anthropic.APIUserAbortError) {
    return new CompileError('cancelled', 'Compilation was cancelled.');
  }
  if (e instanceof Anthropic.AuthenticationError) {
    return new CompileError(
      'unauthorized',
      'Your Anthropic API key was rejected. Run "Prompt Constructor: Set Anthropic API Key" to replace it.',
      { cause: e },
    );
  }
  if (e instanceof Anthropic.PermissionDeniedError) {
    return new CompileError(
      'unauthorized',
      'Your Anthropic API key does not have access to this model. Try a different model in settings.',
      { cause: e },
    );
  }
  if (e instanceof Anthropic.RateLimitError) {
    return new CompileError(
      'network',
      'Anthropic rate-limited this request. Wait a moment and try again.',
      { cause: e },
    );
  }
  if (e instanceof Anthropic.APIConnectionError) {
    return new CompileError(
      'network',
      'Could not reach the Anthropic API. Check your network connection.',
      { cause: e },
    );
  }
  if (e instanceof Anthropic.NotFoundError) {
    return new CompileError(
      'unknown',
      'The configured Anthropic model was not found. Check promptConstructor.anthropic.model.',
      { cause: e },
    );
  }
  const message = e instanceof Error ? e.message : String(e);
  return new CompileError('unknown', `Anthropic request failed: ${message}`, { cause: e });
}

export class AnthropicProvider implements LlmProvider {
  readonly id = 'anthropic';
  readonly label = 'Anthropic API';
  readonly capabilities: ProviderCapabilities = { supportsConstrainedDecoding: true };

  private readonly client: Anthropic;
  private readonly model: string;
  private readonly effort: Effort;

  constructor(options: AnthropicProviderOptions) {
    this.client = new Anthropic({ apiKey: options.apiKey });
    this.model = options.model;
    this.effort = options.effort;
  }

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    try {
      const response = await this.client.messages.create(
        {
          model: this.model,
          max_tokens: req.maxTokens ?? 16_000,
          // Marked cacheable: this prefix is byte-stable across compiles, so
          // from the second request onward it bills at cache-read rates.
          system: [
            {
              type: 'text',
              text: req.system,
              cache_control: { type: 'ephemeral' },
            },
          ],
          messages: req.messages.map((m) => ({ role: m.role, content: m.content })),
          output_config: {
            effort: this.effort,
            ...(req.jsonSchema
              ? {
                  format: {
                    type: 'json_schema' as const,
                    schema: req.jsonSchema.schema as Record<string, unknown>,
                  },
                }
              : {}),
          },
          // temperature / top_p / top_k are deliberately absent: the default
          // model rejects them with HTTP 400.
        },
        req.signal ? { signal: req.signal } : undefined,
      );

      if (response.stop_reason === 'refusal') {
        const category = response.stop_details?.category;
        throw new CompileError(
          'refused',
          category
            ? `The model declined this request (category: ${category}). Rephrasing the intent may help.`
            : 'The model declined this request. Rephrasing the intent may help.',
        );
      }

      // Thinking blocks may precede text; concatenate text blocks only.
      const text = response.content
        .filter((block): block is Anthropic.TextBlock => block.type === 'text')
        .map((block) => block.text)
        .join('');

      if (text.trim() === '') {
        throw new CompileError(
          'malformed-output',
          response.stop_reason === 'max_tokens'
            ? 'The model ran out of output budget before producing a prompt. Try a shorter intent.'
            : 'The model returned an empty response.',
        );
      }

      return { text, modelId: response.model };
    } catch (e) {
      throw toCompileError(e);
    }
  }
}
