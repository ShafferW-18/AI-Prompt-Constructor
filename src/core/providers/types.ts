/**
 * The single interface the core depends on for model access.
 *
 * Implementations may live in the core (Anthropic — needs only an HTTP client)
 * or in a host adapter (`vscode.lm` — needs the editor). The core never imports
 * an implementation directly; one is injected at call time. That is what keeps
 * Constitution Principle I satisfiable and lets planned MCP and CLI adapters
 * reuse this engine rather than reimplement it.
 *
 * Contract: specs/001-prompt-compiler/contracts/provider.contract.md
 */

/**
 * Distinguishable failure causes. SC-006 requires naming the likely cause
 * rather than surfacing a raw payload, so a generic error is never acceptable.
 */
export type CompileErrorKind =
  /** Blank intent. Rejected locally; no request is made. */
  | 'empty-intent'
  /** Neither a Copilot model nor a stored credential is available. */
  | 'no-backend'
  /** The user declined the editor's model-access dialog. */
  | 'consent-denied'
  /** Credential rejected by the backend. */
  | 'unauthorized'
  /** Response failed schema validation. */
  | 'malformed-output'
  /**
   * The backend ran and failed for a reason we could not identify.
   *
   * Deliberately generic rather than CLI-specific: the taxonomy describes
   * cause classes, and a per-backend kind would force the UI to branch on
   * backend type, which Principle II exists to prevent.
   */
  | 'backend-failed'
  /** The model declined the request. Distinct from a failure. */
  | 'refused'
  /** Caller aborted. No result is shown. */
  | 'cancelled'
  /** Exceeded the configured time budget. Distinct from cancelled: nobody asked. */
  | 'timeout'
  /** Transport failure. Distinct from a credential problem. */
  | 'network'
  /** Genuinely unclassified. Providers should avoid reaching for this. */
  | 'unknown';

/**
 * A concrete action the user can take to fix the failure.
 *
 * Lets the panel render "Run `claude` to sign in" as a button rather than
 * burying the instruction in prose.
 */
export interface CompileRemedy {
  label: string;
  /**
   * A **shell** command the user should run in a terminal, e.g. `claude`.
   *
   * Always displayed, never executed automatically — running a sign-in flow on
   * someone's behalf is not ours to do. In-editor actions are surfaced as
   * dedicated buttons instead of squeezed through this field.
   */
  command: string;
}

export class CompileError extends Error {
  readonly kind: CompileErrorKind;
  readonly remedy: CompileRemedy | undefined;
  /**
   * Path of the offending field, when a failure is attributable to one — for
   * example `sections[2].directives[0]`.
   *
   * Set by schema validation and undefined everywhere else. Naming the field in
   * the message satisfies FR-006 on its own; carrying it as data is what lets the
   * panel highlight the input the operator just broke, instead of recovering a
   * path by parsing our own English sentence back apart.
   */
  readonly field: string | undefined;

  constructor(
    kind: CompileErrorKind,
    message: string,
    options?: { cause?: unknown; remedy?: CompileRemedy; field?: string },
  ) {
    super(message, options);
    this.name = 'CompileError';
    this.kind = kind;
    this.remedy = options?.remedy;
    this.field = options?.field;
  }

  static is(value: unknown): value is CompileError {
    return value instanceof CompileError;
  }
}

export interface ProviderCapabilities {
  /**
   * True only when the backend can constrain decoding to a JSON Schema.
   *
   * When false the caller must extract and validate defensively. Note that
   * validation runs regardless — constrained decoding lowers the probability
   * of malformed output, it does not remove the check (Principle III).
   */
  supportsConstrainedDecoding: boolean;
}

export interface LlmMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface CompletionRequest {
  /**
   * Byte-stable across compilations so provider-side prefix caching applies.
   * All volatile content belongs in `messages`.
   */
  system: string;
  messages: LlmMessage[];
  /** Sent only when `capabilities.supportsConstrainedDecoding` is true. */
  jsonSchema?: { name: string; schema: object };
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface CompletionResult {
  /** Raw assistant text. Providers MUST NOT parse, repair, or validate it. */
  text: string;
  /** Concrete model that served the request, for display. */
  modelId: string;
}

export interface LlmProvider {
  readonly id: string;
  readonly label: string;
  readonly capabilities: ProviderCapabilities;
  complete(req: CompletionRequest): Promise<CompletionResult>;
}
