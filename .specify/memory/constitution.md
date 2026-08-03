<!--
SYNC IMPACT REPORT
Version change: 1.1.0 → 1.2.0

Rationale: MINOR. A principle is added and a workflow section is materially
expanded. No principle is removed or redefined incompatibly, so not MAJOR.

Corrected before commit: the light path initially read "specify then analyze",
which would have omitted tasks.md — but /speckit-analyze requires it to check
requirement coverage, and implementation needs a task list to work from. Only the
four design documents are omitted.

Added:
  - VII. Executable Governance
      A rule that matters MUST be enforced by something that fails the build,
      rather than by review discipline, as soon as it can be — and where it
      cannot be made executable, the specification MUST say so rather than imply
      coverage. Codifies a pattern the project already had four instances of.

Modified sections:
  - Development Workflow and Quality Gates
      WAS: the full Spec-Driven pipeline mandated for all work.
      NOW: specification depth proportional to how hard a change is to reverse —
           full pipeline for architecture-altering, hard-to-reverse, or
           boundary-introducing change; otherwise a light path that keeps
           specify/tasks/analyze/implement and omits the four design documents.
      Why: measured on this project's own history. Specification artifacts grew
      from 1,385 lines for feature 002 to 2,508 for feature 003 — 1.6 lines of
      specification per line of source — while the architecture became *more*
      settled, which is the wrong direction. Two costs were identifiable rather
      than theoretical: data-model.md largely restated types TypeScript expresses
      better and cannot drift from, and a contracts/ document entrenched a
      premature presentation decision that survived unchallenged because it was
      written down and looked authoritative.

  - Architectural Constraints → Model defaults
      WAS: "Model identifiers and reasoning-effort levels MUST be
            user-configurable settings, never hardcoded constants in engine code."
      NOW: the reasoning-effort clause is removed; the model-identifier rule
           stands and is widened to every backend that can select a model.
      Why: **the shipped code violated this constraint before this amendment.**
      Feature 003 removed promptConstructor.anthropic.effort, because effort is an
      Anthropic-specific parameter — the editor's models have no equivalent and a
      local CLI takes none — so requiring it as a setting contradicted Principle
      II's tool-agnostic intent. It also made the cheapest models unusable:
      reasoning effort is rejected outright by Haiku 4.5 and Sonnet 4.5, so a
      request carrying it failed with HTTP 400. The constraint's real intent was
      "the engine must not hardcode which model runs", which is preserved.
      Recorded as a violation found and resolved rather than quietly reconciled.

  - Governance → Compliance review
      WAS: the Constitution Check gate lives in plan-template.md.
      NOW: the Check is required on both paths — in plan.md on the full path, in
           spec.md on the light path.
      Why: the light path omits plan.md, so as written the amendment above would
      have let a feature bypass the Constitution Check entirely. Found while
      propagating this amendment, not after.

Templates requiring updates:
  - .specify/templates/spec-template.md ..... ✅ updated
      Gains a Constitution Check section, so a light-path feature is still gated.
  - .specify/templates/plan-template.md ..... ✅ no change required
      Its Constitution Check stays authoritative on the full path.
  - .specify/templates/tasks-template.md .... ✅ no change required
  - .specify/templates/checklist-template.md  ✅ no change required
  - .claude/skills/speckit-*/SKILL.md ....... ✅ no change required
      The skills are invoked per path; none mandates the full sequence itself.
  - README.md ............................... ✅ no change required
      Describes Principle I and V in user-facing terms; neither changed.

Deferred TODOs: none.

---
PREVIOUS AMENDMENT (retained as history)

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

### VII. Executable Governance

A rule that matters MUST be enforced by something that fails the build rather than
by review discipline, as soon as it can be. Specification intent SHOULD be turned
into an executable gate **before** the code it governs is written.

Where a rule cannot be made executable — appearance, assistive technology, anything
needing a human at a desktop — the specification MUST say so explicitly rather than
leave it implied that automation covers it.

*Rationale*: Prose decays silently; a failing build does not. This project has four
such gates — no `vscode` import under `src/core/`, no reading another tool's stored
credentials, no colour that does not derive from the host theme, no
markup-inserting API in the webview — and every one of them replaced a rule that
everybody agreed with and nobody could enforce.

Writing the gate first also *tests the rule*, which is the less obvious benefit.
Feature 003's colour gate passed when the plan predicted it would fail; that
mismatch is how a contradiction between two of that feature's own requirements was
found. A gate written afterwards proves only the final state, and a gate nobody has
watched fail is a gate nobody knows works.

## Architectural Constraints

- **Language**: TypeScript for all source, including future MCP and CLI
  adapters, so the core is shared rather than reimplemented.
- **Layering**: `src/core/` (engine, no host imports) → `src/extension/`
  (VS Code adapter). Dependencies point one direction only.
- **Provider contract**: Every model backend implements one narrow interface.
  Adding a backend MUST NOT modify the compiler.
- **Model defaults**: Which model a backend uses MUST be a user-configurable
  setting for every backend capable of selecting one, never a hardcoded constant in
  engine code. Defaults SHOULD favour the cheapest tier that does the job, since
  compiling a prompt is structured extraction rather than open-ended reasoning.
  Vendor-specific generation parameters MUST NOT be surfaced as settings — see the
  Sync Impact Report for why reasoning effort was removed from this clause.
- **Prompt caching**: The meta-prompt prefix MUST be byte-stable across
  compilations so provider-side caching can apply. Volatile content (user
  intent, repository context, target profile) MUST follow the stable prefix.
- **Secrets**: `SecretStorage` only, per Principle IV.

## Development Workflow and Quality Gates

Work follows Spec-Driven Development, and specification artifacts under `specs/`
are the source of truth; source code is downstream of them. **How much
specification a change warrants is proportional to how hard that change is to
reverse.**

### The full pipeline

`/speckit-specify` → `/speckit-clarify` → `/speckit-plan` → `/speckit-tasks` →
`/speckit-analyze` → `/speckit-implement`, producing `plan.md`, `research.md`,
`data-model.md`, `quickstart.md`, and `contracts/` as the plan requires.

REQUIRED when a change:

- alters the architecture, or introduces a boundary between layers;
- is hard to reverse — anything touching the intermediate representation, a
  provider contract, or persisted data;
- amends this constitution.

### The light path

`/speckit-specify` → `/speckit-tasks` → `/speckit-analyze` → `/speckit-implement`,
omitting the four **design** documents: `plan.md`, `research.md`, `data-model.md`,
and `quickstart.md`. Sufficient for everything else.

`tasks.md` is **not** omitted. Its ordering is where the load-bearing sequencing
decisions live — gates before the code they guard, a test before the refactor it
covers — and `/speckit-analyze` requires it in order to check requirement coverage
at all. Keep it short: a light-path task list is a dozen items, not fifty.

Two obligations survive the omission:

- **Decisions MUST still be recorded.** What would have gone in `research.md` goes
  in the spec's Assumptions section, or as a comment where the decision lives.
  Omitting the document does not license omitting the reasoning.
- **A `contracts/` document is written only for a boundary.** Adding a setting, a
  command, or a control is not a boundary.

*Rationale*: Measured on this project's own history. Specification artifacts grew
from 1,385 lines for feature 002 to 2,508 for feature 003 — 1.6 lines of
specification per line of source — while the architecture became *more* settled,
which is the wrong direction. Two costs were identifiable rather than theoretical:
`data-model.md` largely restated types that TypeScript expresses better and cannot
drift from, and a `contracts/` document entrenched a premature presentation decision
which then survived unchallenged because it was written down and looked
authoritative.

The decisions that outlive a project are made when nothing exists yet. That is why
feature 001 was right to specify exhaustively — its two-axis target model and
provider contract still hold three features later — and why a feature adding a
control to a settled architecture is not.

### Gates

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

**Compliance review**: Every change is evaluated against these principles by a
Constitution Check, on **both** paths — the light path does not exempt anything from
the gate, only from the documents around it.

- **Full pipeline**: the Check in `plan-template.md`, evaluated before Phase 0
  research and again after Phase 1 design.
- **Light path**: the Check in `spec-template.md`, evaluated once, before
  implementation begins.

Violations MUST be either resolved or recorded with written justification — in the
plan's Complexity Tracking section on the full path, in the spec's Constitution
Check section on the light path. Principle I admits no justification: a `vscode`
import in `src/core/` fails the gate unconditionally.

**Version**: 1.2.0 | **Ratified**: 2026-07-31 | **Last Amended**: 2026-08-03
