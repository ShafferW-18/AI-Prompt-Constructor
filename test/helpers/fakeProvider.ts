import type {
  CompletionRequest,
  CompletionResult,
  LlmProvider,
  ProviderCapabilities,
} from '../../src/core/providers/types.js';

export interface FakeProviderOptions {
  /** Raw text the provider returns. */
  response?: string;
  /** Throw this instead of responding. */
  throws?: unknown;
  capabilities?: Partial<ProviderCapabilities>;
  id?: string;
  modelId?: string;
}

/**
 * Substitutable provider for core tests — no network, no editor host
 * (Constitution VI). Records the last request so tests can assert on what the
 * core actually sent, which is how the caching guarantee is verified.
 */
export class FakeProvider implements LlmProvider {
  readonly id: string;
  readonly label = 'Fake';
  readonly capabilities: ProviderCapabilities;

  /** The most recent request received. Undefined until complete() is called. */
  lastRequest: CompletionRequest | undefined;
  /** Every request received, in order. */
  readonly requests: CompletionRequest[] = [];

  private readonly options: FakeProviderOptions;

  constructor(options: FakeProviderOptions = {}) {
    this.options = options;
    this.id = options.id ?? 'fake';
    this.capabilities = {
      supportsConstrainedDecoding: options.capabilities?.supportsConstrainedDecoding ?? true,
    };
  }

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    this.lastRequest = req;
    this.requests.push(req);
    if (this.options.throws !== undefined) {
      throw this.options.throws;
    }
    return {
      text: this.options.response ?? '{}',
      modelId: this.options.modelId ?? 'fake-model-1',
    };
  }
}
