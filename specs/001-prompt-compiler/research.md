# Phase 0 Research: Prompt Compiler

**Feature**: `001-prompt-compiler` | **Date**: 2026-07-31

All Technical Context fields in [plan.md](./plan.md) resolved; no
`NEEDS CLARIFICATION` markers remain. Findings below are grouped by decision.

Sources: the VS Code extension-API documentation for `vscode.lm` and chat
participants (fetched 2026-07-31), and the bundled Anthropic API reference
(model and pricing table cached 2026-06-24).

---

## D1. Two backends behind one interface

**Decision**: Define a single `LlmProvider` interface in the core. Ship two
implementations — `vscode.lm` (Copilot entitlement) and the Anthropic API — and
resolve between them with an `auto | copilot | anthropic` setting, `auto`
preferring Copilot.

**Rationale**: Principle IV requires a first run with no credential, which only
the Copilot path can deliver. But that path is gated on the user holding a
Copilot subscription, so it cannot be the only path without excluding users.
Supporting both is roughly 120 extra lines behind an interface the core needs
anyway, and it is the difference between a tool colleagues can install and one
they bounce off.

**Alternatives considered**:
- *Anthropic only* — rejected. Every recipient needs a key and billing before
  first value, directly violating Principle IV and undermining the shareability
  goal.
- *Copilot only* — rejected. Simplest to build, but dead for anyone without a
  Copilot seat, and it surrenders schema-constrained decoding (see D3).

---

## D2. VS Code Language Model API surface

**Decision**: Use `vscode.lm.selectChatModels({ vendor: 'copilot' })` to
enumerate models at runtime, `model.sendRequest(messages, {}, token)` to invoke,
and `for await (const chunk of response.text)` to accumulate. Represent the
meta-prompt as a leading `LanguageModelChatMessage.User(...)` because this API
has no system role. Trigger only from a user-initiated command.

**Rationale**: Verified against current documentation. Two consequences shape the
design. First, consent is an authentication dialog that VS Code shows on first
use and it must originate from a user gesture — our entry point is a command, so
this is satisfied naturally, but it rules out compiling on activation or on a
timer. Second, `LanguageModelError` carries a `code` and `cause`, so credential,
consent, and content failures are distinguishable and can be reported
specifically as FR-005 and SC-006 require.

**Alternatives considered**:
- *Hardcoding a model family string* — rejected. The documentation page lists
  families including `claude-3.5-sonnet`, but that list visibly lags what Copilot
  ships, and availability varies by the user's plan. Runtime enumeration with an
  optional user override (`promptConstructor.copilot.family`) is both more robust
  and lets a user pin a model deliberately.

---

## D3. Structured output is asymmetric between backends

**Decision**: Put a `supportsConstrainedDecoding: boolean` capability flag on the
provider interface. The Anthropic provider sets it true and passes
`output_config: { format: { type: 'json_schema', schema } }`. The `vscode.lm`
provider sets it false, requests JSON in the prompt, and relies on
fence-tolerant extraction plus schema validation. **Both** paths validate before
the result reaches the renderer.

**Rationale**: This is the single most consequential asymmetry in the design and
it must be explicit rather than discovered at runtime. `vscode.lm` exposes no
schema-constrained decoding, so its output is best-effort JSON. Weakening
Principle III to the lesser backend would forfeit the guarantee on the backend
that can honour it; requiring constrained decoding everywhere would eliminate the
zero-config path. Requiring *validation* universally and *constrained decoding*
where available preserves both principles, and the flag documents the difference
in the type system.

**Alternatives considered**:
- *Trust the model to emit clean JSON on both paths* — rejected. Unconstrained
  models wrap JSON in prose or fences often enough that this would surface as
  user-visible failure, violating SC-006.
- *Retry-on-parse-failure loop* — deferred, not rejected. One reparse attempt is
  cheap; a full retry doubles worst-case latency against the SC-003 budget. Left
  out of the MVP and revisitable if failure rates warrant.

---

## D4. Model defaults and reasoning effort

**Decision**: Default `promptConstructor.anthropic.model` to `claude-opus-5`.
Default `promptConstructor.anthropic.effort` to `medium`. Expose both as
settings. Send `max_tokens: 16000`, non-streaming.

**Rationale**: Opus 5 is the current flagship at \$5/\$25 per million tokens, and
prompt compilation is a reasoning-heavy task where quality shows. Effort is a
deliberate deviation from the API default of `high`: this is an interactive panel
with a stated ≤15 s median target (SC-003), and `high` measurably increases
latency. **This is a latency decision, not a cost decision, and it is surfaced
as a user-tunable setting rather than buried.** `max_tokens: 16000` matters
specifically because thinking is on by default on Opus 5 and `max_tokens` caps
thinking plus visible output together — a tighter budget would risk truncating a
`PromptSpec` mid-object.

Note for implementation: Opus 5 rejects `temperature`, `top_p`, and `top_k` with
a 400. None may appear in the request.

**Alternatives considered**:
- *`claude-sonnet-5`* (\$3/\$15, introductory \$2/\$10 through 2026-08-31) —
  a reasonable cheaper default and available as a one-line setting change, but
  defaulting to the stronger model is the right call for output the user will
  reuse many times.
- *`claude-haiku-4-5`* (\$1/\$5) — viable for latency-critical use; too weak a
  default for the flagship capability of the product.

---

## D5. Prompt caching via a byte-stable prefix

**Decision**: Split the meta-prompt. The **system** message holds the compiler's
constitution, the `PromptSpec` field definitions, and the quality bar — identical
bytes on every compile — marked `cache_control: { type: 'ephemeral' }`. The
**user** message holds everything volatile: target profile, workspace context,
and the intent.

**Rationale**: Caching is a prefix match, so any byte that varies early
invalidates everything after it. The recipe body is by far the largest stable
component; putting it first and marking it turns most of the input cost into
cache reads at roughly a tenth of the price from the second compile onward, and
cuts time-to-first-token. Opus 5's minimum cacheable prefix is 512 tokens (down
from 1024 on Opus 4.8), which the recipe comfortably exceeds.

The failure mode to guard against is silent: interpolating a timestamp, a UUID,
or a per-session id into the system prompt would invalidate the cache on every
request with no error. A test asserts the system prefix is byte-identical across
two compiles with different intents.

**Alternatives considered**:
- *Cache the whole rendered prompt including intent* — rejected outright. The
  intent differs every call, so every request would write a fresh entry and
  never read one, paying the write premium for nothing.

---

## D6. Targets modelled as Surface × Dialect

**Decision**: Two orthogonal axes. `Surface ∈ {agentic-cli, ide-chat, web-chat,
api}` determines capability; `Dialect ∈ {anthropic, openai, google, generic}`
determines idiom. Named presets are data mapping a label to a pair.

**Rationale**: The stated goal is general use across any AI tool, including ones
not yet released. Enumerating vendor × mode combinations grows multiplicatively
and goes stale on every product launch. The two axes are genuinely independent
and each drives distinct behaviour:

| Surface | What changes in the compiled prompt |
|---|---|
| `agentic-cli` | May cite file paths, run commands, verify with tests; needs explicit scope and stop conditions |
| `ide-chat` | Sees the open file and selection; context should be referenced, not pasted wholesale |
| `web-chat` | No repository access at all; the prompt must tell the user what to attach |
| `api` | No conversational preamble; output must be machine-parseable |

Dialect drives structural idiom — `anthropic` favours XML-delimited context
blocks and role framing, `openai` favours markdown headers with explicitly
numbered steps.

**Alternatives considered**:
- *A flat enum of tool names* — rejected. Adding a tool would mean touching
  engine control flow, which Principle II forbids and SC-008 measures.

---

## D7. Webview panel as the first surface

**Decision**: Ship a webview panel opened by command (`Ctrl+Alt+P`), plus a
context-menu command that compiles the current selection. Defer the chat
participant.

**Rationale**: The panel is the only surface offering room to show the intent,
target selector, grounding toggle, compiled output, and copy action at once, and
it works regardless of which AI tool the user actually uses — which a Copilot
chat participant would not. Selection-based compilation (User Story 4) is
near-free once the panel exists.

**Alternatives considered**:
- *Chat participant (`@promptc`)* — a genuinely good fit and explicitly
  supported (`contributes.chatParticipants` plus `vscode.chat.createChatParticipant`,
  verified). Deferred because it binds the tool to Copilot chat, contradicting
  tool-agnosticism as the *primary* surface. Worth adding later as a second
  adapter.
- *In-place selection replacement* — rejected as primary. Fastest loop but no
  room for target selection or iteration, and destructive to the buffer.

---

## D8. Workspace grounding, bounded and inspectable

**Decision**: Collect languages by extension frequency, top-level directories,
notable files (`README`, `AGENTS.md`, `CLAUDE.md`, manifests), and probable entry
points. Bound by `promptConstructor.grounding.maxFiles` (default 400). Exclude
VCS and dependency directories. Surface the collected set in the panel before
sending.

**Rationale**: This is the capability that justifies an editor extension over a
browser tab, and SC-004 makes it measurable (≥90% of cited paths must exist).
Collection must be cheap — file *names and paths only*, no content reads beyond a
short excerpt of an agent-instruction file — because it runs on every compile
and the latency budget is tight. Inspectability satisfies FR-019 and is what
makes Principle V credible rather than merely asserted.

**Alternatives considered**:
- *Full-content indexing or embeddings* — rejected. Enormously more expensive
  for a task that needs structural facts, not semantics.
- *Send nothing and let the target agentic tool discover the repo itself* —
  rejected. Correct for `agentic-cli` targets but useless for `web-chat`, and it
  forfeits the differentiator.

---

## D9. Build and test tooling

**Decision**: `esbuild` bundling `src/extension/extension.ts` to
`dist/extension.js`, CJS, `platform: node`, `target: node20`, with `vscode`
marked external. `vitest` for unit tests.

**Rationale**: Standard, fast, and the conventional choice for VS Code
extensions. `vscode` **must** be external — it is injected by the host at
runtime and bundling it produces a broken extension. `media/` assets stay outside
the bundle and load by URI.

**Alternatives considered**:
- *`tsc` only* — workable but ships an unbundled tree with slower activation.
- *webpack* — heavier configuration for no benefit at this size.

---

## D10. Enforcing Principle I mechanically

**Decision**: A unit test (`test/core-purity.test.ts`) scans every file under
`src/core/` and fails if any contains an import of `vscode`.

**Rationale**: Principle I is the one violation the constitution declares
unjustifiable, because it is also the easiest to commit accidentally — a single
convenient import during implementation. Review discipline is a weak guarantee;
a failing test is a strong one. This is cheap to write and converts governance
into a build gate.

**Alternatives considered**:
- *ESLint `no-restricted-imports` rule* — equivalent in effect and arguably more
  idiomatic, but adds an ESLint toolchain the project does not otherwise need. A
  test reuses infrastructure already required by Principle VI.

---

## Resolved unknowns summary

| Technical Context field | Resolution | Source |
|---|---|---|
| Language/Version | TypeScript 5.7 / Node 20 | Extension host requirement |
| Primary Dependencies | `@anthropic-ai/sdk`, `vscode.lm`, esbuild, vitest | D1, D9 |
| Storage | `SecretStorage` (credential only) | Constitution IV |
| Testing | vitest + fake provider; no network | D10, Constitution VI |
| Target Platform | VS Code ^1.95.0 desktop | D2 |
| Project Type | Extension wrapping a portable library | Constitution I |
| Performance Goals | ≤15 s median, ≤30 s p90 | SC-003, informs D4 |
| Constraints | No telemetry; no `vscode` in core; cancellable | Constitution I & V |
| Scale/Scope | Single user, 8 presets, 400-file scan bound | D6, D8 |
