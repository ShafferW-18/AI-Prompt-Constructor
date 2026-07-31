<!--
SYNC IMPACT REPORT
Version change: (none) → 1.0.0
Rationale: Initial ratification. No prior version existed; template placeholders
replaced with concrete governance for the AI Prompt Constructor project.

Principles defined (6; template shipped 5 slots, expanded to 6):
  - I.   Portable Core (NON-NEGOTIABLE)
  - II.  Tool-Agnostic by Construction
  - III. Structured Intermediate Representation
  - IV.  Zero-Config First Run
  - V.   Local and Private
  - VI.  Testable Core

Sections added:
  - Architectural Constraints (template slot SECTION_2)
  - Development Workflow and Quality Gates (template slot SECTION_3)
  - Governance

Sections removed: none

Templates requiring updates:
  - .specify/templates/plan-template.md ...... ✅ no change required
      "Constitution Check" gate at line 39 is generic
      ("[Gates determined based on constitution file]") and resolves against
      this file at plan time.
  - .specify/templates/spec-template.md ...... ✅ no change required
      (contains no constitution/principle/gate references)
  - .specify/templates/tasks-template.md ..... ✅ no change required
      (contains no constitution/principle/gate references)
  - .specify/templates/checklist-template.md . ✅ no change required
  - .claude/skills/speckit-*/SKILL.md ........ ✅ no change required
      (agent-generic; no hardcoded agent-specific names needing correction)
  - README.md ................................ ⚠ pending
      Not yet authored. Must state Principles IV and V verbatim in user-facing
      terms (no API key required to try; no telemetry) when created.

Deferred TODOs: none. All placeholder tokens resolved.
-->

# AI Prompt Constructor Constitution

## Core Principles

### I. Portable Core (NON-NEGOTIABLE)

The prompt-compilation engine MUST NOT import `vscode` or depend on any editor
host API. All engine code lives under `src/core/` and MUST be consumable by a
Node process with no VS Code present. Host integration (commands, webviews,
secret storage, workspace scanning) lives under `src/extension/` and depends on
the core, never the reverse.

Any capability the core needs from a host MUST be expressed as an interface the
core declares and the host implements — notably the model provider and the
repository-context supplier.

*Rationale*: The VS Code extension is the first adapter, not the product. MCP
server and CLI adapters are planned. A single `vscode` import in the core would
force a rewrite or a subprocess shim for every future surface. This is the one
principle whose violation is not recoverable by refactoring later at low cost.

### II. Tool-Agnostic by Construction

No vendor name MAY appear in engine control flow. A compilation target is
modeled as two orthogonal axes:

- **Surface** — what the consuming tool can *do*: `agentic-cli`, `ide-chat`,
  `web-chat`, `api`.
- **Dialect** — the prompt idiom the consuming model responds to best:
  `anthropic`, `openai`, `google`, `generic`.

Named presets (for example "Claude Code", "Codex", "Copilot Chat", "ChatGPT")
MUST be declarative data mapping a label to a `(surface, dialect)` pair.
Supporting a newly released AI tool MUST require adding a preset entry and no
engine changes. A branch keyed on a preset id is a violation; a branch keyed on
surface or dialect is correct.

*Rationale*: The project owner's stated goal is general use across any AI tool.
Enumerating vendors produces combinatorial growth and stale presets; two
composable axes cover tools that do not exist yet.

### III. Structured Intermediate Representation

The engine MUST emit a validated `PromptSpec` object — role, task, objective,
context, sections, output format, constraints, usage notes — and MUST NOT emit
prompt prose directly from the model. Rendering `PromptSpec` to markdown MUST be
a separate, deterministic, side-effect-free function.

Every `PromptSpec` crossing a provider boundary MUST be validated before use.
Providers capable of schema-constrained decoding MUST use it; providers that are
not MUST parse and validate defensively, and MUST fail with an actionable error
rather than pass an unvalidated object downstream.

*Rationale*: Constraining the model to fill known fields converts an open-ended
generation problem into a checkable one. It is also what makes deterministic
per-dialect rendering possible at all, and what makes the output consistent
rather than dependent on model mood.

### IV. Zero-Config First Run

A user with no API key MUST be able to install the extension and compile a
prompt. The VS Code Language Model API (the user's existing Copilot entitlement)
MUST be attempted first; an Anthropic API key stored in `SecretStorage` is the
fallback. The extension MUST NOT prompt for a key on activation, and MUST NOT
block its primary command behind key entry.

API keys MUST be stored only in `SecretStorage`. Writing a key to settings,
workspace state, disk, or logs is prohibited.

*Rationale*: Shareability is an explicit project goal. A tool that demands
account setup and billing before first value is a tool colleagues bounce off.

### V. Local and Private

The extension MUST NOT emit telemetry, analytics, crash reporting, or any
network request other than to the model backend the user has already configured.
Repository grounding reads workspace files solely to make generated prompts cite
real paths, and what it collects MUST be inspectable by the user before it is
sent.

*Rationale*: The tool reads source code from potentially proprietary
repositories. Trust here is binary, and one undisclosed egress destroys it.

### VI. Testable Core

Compilation, rendering, schema validation, and target resolution MUST be unit
testable with no network access and no VS Code host. Providers MUST be
substitutable by a fake in tests. Every bug fixed in core logic MUST arrive with
a regression test.

Prompt *quality* is not asserted by unit tests; structural correctness is.
Tests MUST verify that rendering is deterministic, that dialects produce their
specified structure, and that malformed provider output is rejected.

*Rationale*: The core is pure data transformation and has no excuse for being
untestable. Quality regressions in generated prompts are caught by review;
structural regressions must be caught automatically.

## Architectural Constraints

- **Language**: TypeScript for all source, including future MCP and CLI
  adapters, so the core is shared rather than reimplemented.
- **Layering**: `src/core/` (engine, no host imports) → `src/extension/`
  (VS Code adapter). Dependencies point one direction only.
- **Provider contract**: Every model backend implements one narrow interface.
  Adding a backend MUST NOT modify the compiler.
- **Model defaults**: Model identifiers and reasoning-effort levels MUST be
  user-configurable settings, never hardcoded constants in engine code.
- **Prompt caching**: The meta-prompt prefix MUST be byte-stable across
  compilations so provider-side caching can apply. Volatile content (user
  intent, repository context, target profile) MUST follow the stable prefix.
- **Secrets**: `SecretStorage` only, per Principle IV.

## Development Workflow and Quality Gates

- Work follows Spec-Driven Development: `/speckit-constitution` →
  `/speckit-specify` → `/speckit-clarify` → `/speckit-plan` → `/speckit-tasks`
  → `/speckit-analyze` → `/speckit-implement`. Specification artifacts under
  `specs/` are the source of truth; source code is downstream of them.
- `npm run check` (type check plus tests) MUST pass before any commit is
  proposed as complete.
- Claims of completion MUST be evidence-backed. A change that has not been
  compiled or executed MUST be reported as unverified, naming what was not run.
- External API surfaces (VS Code APIs, model provider APIs) MUST be verified
  against current documentation before use, not recalled from memory.
- Commit authorship MUST use the repository-local identity, not an inherited
  global one.

## Governance

This constitution supersedes ad-hoc practice. Where a principle and a
convenience conflict, the principle wins or the constitution is amended — not
silently ignored.

**Amendment procedure**: Amendments MUST be made by updating this file via
`/speckit-constitution`, MUST include a Sync Impact Report, and MUST propagate
to dependent templates in the same change.

**Versioning policy**: Semantic versioning.
- MAJOR — a principle is removed or redefined in a backward-incompatible way.
- MINOR — a principle or section is added, or guidance materially expanded.
- PATCH — clarification, wording, or typo fixes with no semantic change.

**Compliance review**: The Constitution Check gate in `plan-template.md`
evaluates every plan against these principles before Phase 0 research and again
after Phase 1 design. Violations MUST be either resolved or recorded with
written justification in the plan's Complexity Tracking section. Principle I
admits no justification: a `vscode` import in `src/core/` fails the gate
unconditionally.

**Version**: 1.0.0 | **Ratified**: 2026-07-31 | **Last Amended**: 2026-07-31
