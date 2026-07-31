<!--
SYNC IMPACT REPORT
Version change: 1.0.0 → 1.1.0

Rationale: MINOR. Principle IV's guidance is materially widened and a new
prohibition is added within it. No principle is removed or redefined
incompatibly, so not MAJOR; the change alters meaning rather than wording, so
not PATCH.

Modified principles:
  - IV. Zero-Config First Run
      WAS: "The VS Code Language Model API (the user's existing Copilot
            entitlement) MUST be attempted first."
      NOW: "At least one credential-free backend MUST be attempted before any
            credential is requested," with the choice of which one demoted to a
            user preference.
      Why: the original mechanism assumed Copilot was the only credential-free
      path. It is not. An already-authenticated local CLI invoked as a
      subprocess (verified working on the owner's machine via enterprise SSO,
      `claude -p`, ~15-22s) is equally credential-free. The principle's intent
      and rationale are unchanged; only the mandated mechanism is relaxed.
      ADDED within IV: an explicit prohibition on reading, copying, or replaying
      another tool's stored credentials. Composing with a vendor's own client is
      permitted; lifting its tokens is not. Stated because the shortcut is
      tempting, breaches vendor terms, and would be published publicly.

Principles unchanged: I, II, III, V, VI.
Sections added: none. Sections removed: none.

Templates requiring updates:
  - .specify/templates/plan-template.md ...... ✅ no change required
      Constitution Check gate is generic and resolves against this file.
  - .specify/templates/spec-template.md ...... ✅ no change required
  - .specify/templates/tasks-template.md ..... ✅ no change required
  - .specify/templates/checklist-template.md . ✅ no change required
  - .claude/skills/speckit-*/SKILL.md ........ ✅ no change required
  - README.md ................................ ✅ resolved at 1.1.0
      Authored during feature 001; states Principles IV and V in user-facing
      terms. Feature 002 must update its backend section for CLI-first
      resolution.

Known stale references, deliberately left as historical record:
  - specs/001-prompt-compiler/plan.md, Constitution Check row IV, cites the
      superseded "vscode.lm attempted first" gate. It accurately describes what
      feature 001 was built against. Feature 002's plan states the 1.1.0 gate.

Deferred TODOs: none.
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
prompt. At least one credential-free backend MUST be attempted before any
credential is requested. The extension MUST NOT prompt for a key on activation,
and MUST NOT block its primary command behind key entry.

**Which** credential-free backend is preferred is a user preference, not a
governance rule. Any backend that authenticates without the extension handling a
credential satisfies this principle — the editor's own model access, or an
already-authenticated local CLI invoked as a subprocess.

The extension MUST NOT read, copy, or replay credentials belonging to another
tool. Composing with a vendor's own authenticated client is permitted; lifting
that client's stored tokens and using them directly is not. The distinction is
that in the permitted case the credential never enters this extension's process.

API keys the user supplies to this extension MUST be stored only in
`SecretStorage`. Writing a key to settings, workspace state, disk, or logs is
prohibited.

*Rationale*: Shareability is an explicit project goal. A tool that demands
account setup and billing before first value is a tool colleagues bounce off.
The original wording named the editor's Language Model API as the mandatory
first attempt, on the assumption it was the only credential-free path. It is
not, so the mechanism has been demoted to preference while the intent stands.
The credential-handling rule is stated explicitly because the tempting
shortcut — reusing another tool's saved subscription tokens — would breach
vendor terms and is not a trade this project makes.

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

**Version**: 1.1.0 | **Ratified**: 2026-07-31 | **Last Amended**: 2026-07-31
