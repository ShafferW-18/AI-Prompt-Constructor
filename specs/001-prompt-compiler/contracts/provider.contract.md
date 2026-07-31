# Contract: `LlmProvider`

**Feature**: `001-prompt-compiler` | **Date**: 2026-07-31

The single interface the core depends on for model access. Declared in
`src/core/providers/types.ts`. Implementations may live in the core (Anthropic,
which needs only an HTTP client) or in a host adapter (`vscode.lm`, which needs
the editor). **The core never imports an implementation directly** — one is
injected at call time. This is what keeps Constitution Principle I satisfiable
and what makes the planned MCP and CLI adapters reuse rather than reimplement.

---

## Interface

```ts
export interface ProviderCapabilities {
  /**
   * True only when the backend can constrain decoding to a JSON Schema.
   * When false the caller must extract and validate defensively.
   */
  supportsConstrainedDecoding: boolean;
}

export interface LlmMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface CompletionRequest {
  /** Byte-stable across compilations. Cacheable prefix. See §Caching. */
  system: string;
  messages: LlmMessage[];
  /** Present only when capabilities.supportsConstrainedDecoding is true. */
  jsonSchema?: { name: string; schema: object };
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface CompletionResult {
  /** Raw assistant text. Never pre-parsed by the provider. */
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
```

---

## Obligations on every implementation

1. **Return raw text.** A provider MUST NOT parse, repair, or validate the
   response. Parsing lives in the core so that behaviour is identical across
   backends and testable without one.
2. **Honour cancellation.** If `signal` is provided and aborts, the in-flight
   request MUST be abandoned and the promise MUST reject with a `cancelled`
   error (FR-006).
3. **Classify failures.** Errors MUST map onto the `CompileError` taxonomy in
   [data-model.md](../data-model.md) — in particular `unauthorized`,
   `consent-denied`, `refused`, and `network` MUST be distinguishable from one
   another. Returning a generic error defeats SC-006.
4. **Declare capabilities honestly.** Setting
   `supportsConstrainedDecoding: true` without genuinely constraining decoding
   would cause the core to skip nothing (validation always runs) but would
   misreport reliability to the user.
5. **Emit no telemetry** and contact no host other than the model backend
   (Constitution V).

## Obligations on the caller (the core)

1. **Always validate.** Regardless of `supportsConstrainedDecoding`, the parsed
   object MUST pass `PromptSpec` validation before rendering. Constrained
   decoding reduces failure probability; it does not remove the check.
2. **Only send `jsonSchema` when supported.** Passing it to a provider that
   ignores it is harmless but misleading.
3. **Keep `system` byte-stable.** See §Caching.

---

## Caching

The `system` field MUST be identical bytes across compilations. It carries the
compiler's constitution, the `PromptSpec` field definitions, and the quality
bar — none of which vary with the user's intent. All volatile content (target
profile, workspace context, the intent itself) belongs in `messages`.

Providers that support prefix caching SHOULD mark `system` accordingly. The
Anthropic implementation sets `cache_control: { type: 'ephemeral' }` on it.

**Failure mode to guard against**: interpolating a timestamp, UUID, or session id
into `system` invalidates the cache on every request and produces no error —
just silently higher cost and latency. `test/recipes.test.ts` asserts byte
equality of `system` across two compiles with different intents and targets.

---

## Implementation notes

### `copilot` — VS Code Language Model API

- `capabilities.supportsConstrainedDecoding = false`.
- No system role exists in this API. The `system` string is prepended as the
  first `LanguageModelChatMessage.User(...)`, ahead of the real user turn.
- Model selection: `vscode.lm.selectChatModels({ vendor: 'copilot' })`, filtered
  by `promptConstructor.copilot.family` when the user has pinned one. Families
  are enumerated at runtime, never hardcoded — the published family list lags
  what Copilot actually ships and varies by the user's plan.
- Response is accumulated via `for await (const chunk of response.text)`.
- First use triggers VS Code's consent dialog. It must therefore be reached from
  a user-initiated command, never from activation or a timer.
- `LanguageModelError.code` distinguishes consent and permission failures.

### `anthropic` — Anthropic Messages API

- `capabilities.supportsConstrainedDecoding = true`.
- `system` is sent as a single text block carrying
  `cache_control: { type: 'ephemeral' }`.
- Schema is passed as `output_config: { format: { type: 'json_schema', schema } }`.
- `output_config.effort` comes from settings (default `medium`, a latency choice
  — see research D4).
- `max_tokens: 16000`. Thinking is enabled by default on the default model and
  `max_tokens` bounds thinking **plus** visible output together, so a tighter
  budget risks truncating the object mid-emit.
- `temperature`, `top_p`, and `top_k` MUST NOT be sent — the default model
  rejects them with HTTP 400.
- Response content may contain thinking blocks ahead of text; only blocks of
  type `text` are concatenated.
- `stop_reason === 'refusal'` maps to `CompileError.kind = 'refused'`, not to a
  generic failure.

---

## Schema subset constraint

`contracts/prompt-spec.schema.json` deliberately avoids `minItems`, `minLength`,
`maxLength`, `minimum`, and `maximum`. Those keywords fall outside the subset
supported by schema-constrained decoding and would be rejected or silently
dropped.

Consequence: **cardinality and non-emptiness rules are enforced by the
validator, not by the schema.** Specifically `sections.length >= 1` and the
non-empty requirements on `role`, `task`, `objective`, and
`outputFormat.medium` (the SC-002 structural completeness rule) are checked in
`src/core/schema.ts` after parsing. The schema constrains *shape*; the validator
constrains *content*.

---

## Test double

`test/` supplies a `FakeProvider` implementing this interface with a canned
response, letting every core test run with no network and no editor host
(Constitution VI). It is also the vehicle for malformed-output tests: returning
prose, fenced JSON, truncated JSON, and schema-valid-but-empty objects, each of
which must produce the correct `CompileError.kind`.
