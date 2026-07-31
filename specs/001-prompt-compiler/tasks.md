---

description: "Task list for Prompt Compiler implementation"
---

# Tasks: Prompt Compiler

**Input**: Design documents from `/specs/001-prompt-compiler/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/)

**Tests**: Test tasks ARE included. Not because the feature description asked for
them, but because [Constitution](../../.specify/memory/constitution.md)
Principle VI ("Testable Core") makes them mandatory for core logic, and
Principle I is enforced *by* a test (`core-purity.test.ts`) rather than by review.
Extension-host behaviour remains manually validated per [quickstart.md](./quickstart.md).

**Organization**: Grouped by user story so each is independently implementable,
testable, and shippable.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete work)
- **[Story]**: Which user story the task serves (US1–US4)
- Exact file paths are given in every task

## Path Conventions

Single project, repository root. `src/core/` (portable engine), `src/extension/`
(VS Code adapter), `media/` (webview assets), `test/` (vitest). Layout per
[plan.md](./plan.md) § Project Structure.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Toolchain and project skeleton

> Several of these files already exist in the worktree, written before Spec Kit
> was adopted. Those tasks are reconciliation against the plan, not creation from
> scratch.

- [x] T001 Reconcile `package.json` against plan.md: confirm `engines.vscode ^1.95.0`, the four commands, the `promptConstructor.*` settings block, `@anthropic-ai/sdk` dependency, and the `build`/`watch`/`check`/`test` scripts
- [x] T002 [P] Verify `tsconfig.json` targets ES2022 / Node16 modules with `strict: true` and includes both `src/**/*.ts` and `test/**/*.ts`
- [x] T003 [P] Verify `esbuild.js` bundles `src/extension/extension.ts` → `dist/extension.js` as CJS with `vscode` marked external and `target: node20` (the extension-host runtime, not the local Node 24)
- [x] T004 [P] Create `vitest.config.mts` restricting the suite to `test/**/*.test.ts` with the Node environment (`.mts` rather than `.ts` so Vite loads it as ESM — the package is CJS because the extension bundle must be)
- [x] T005 [P] Create `.vscode/launch.json` and `.vscode/tasks.json` so F5 opens an Extension Development Host with a pre-launch build (required by every quickstart scenario)
- [x] T006 [P] Verify `.gitignore` excludes `node_modules/`, `dist/`, `out/`, `*.vsix`, `coverage/`
- [x] T007 Run `npm install` and confirm a clean install tree

**Checkpoint**: Toolchain builds and `npm run check` executes (with zero tests so far).

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: The portable engine. Every user story depends on this phase.

**⚠️ CRITICAL**: No user story work begins until Phase 2 completes and T025 passes.

**⚠️ Constitution I**: Every file in this phase lives under `src/core/` and MUST NOT import `vscode`.

### Engine modules

- [x] T008 [P] Create `src/core/target.ts` defining `Surface`, `Dialect`, `Target`, `TargetPreset`, `SurfaceProfile`, `DialectProfile`, the eight launch presets, and resolver functions. Branch on surface/dialect only — never on preset id (Constitution II)
- [x] T009 [P] Create `src/core/schema.ts` with `PromptSpec`, `PromptSection`, `OutputFormat`, `PromptNote` types, the JSON Schema constant mirroring `contracts/prompt-spec.schema.json`, and `parsePromptSpec()` enforcing the SC-002 structural-completeness rule (cardinality and non-emptiness live here, NOT in the schema — see contracts/provider.contract.md § Schema subset constraint)
- [x] T010 [P] Create `src/core/json.ts` with `extractJson()` handling bare JSON, ```json fences, prose-wrapped JSON, and balanced-brace scanning for trailing commentary
- [x] T011 [P] Create `src/core/repo.ts` defining the `RepoContext` type and `formatRepoContext()`, which must state truncation explicitly when `truncated` is true (FR-018)
- [x] T012 [P] Create `src/core/providers/types.ts` with `LlmProvider`, `ProviderCapabilities`, `CompletionRequest`, `CompletionResult`, and the `CompileError` kind union from data-model.md
- [x] T013 Create `src/core/recipes.ts` building the meta-prompt as a byte-stable `system` string plus a volatile user message carrying target profile, repo context, and intent (research D5). Depends on T008, T009, T011
- [x] T014 Create `src/core/render.ts` with a pure `renderPrompt(spec, target)` emitting XML-delimited context for the `anthropic` dialect and numbered markdown sections for `openai`/`google`. Depends on T008, T009
- [x] T015 Create `src/core/compile.ts` orchestrating intent → provider → extract → validate → render, rejecting empty intent locally (FR-004) and honouring `AbortSignal` (FR-006). Depends on T009, T010, T012, T013, T014

### Test scaffolding and core tests

- [x] T016 [P] Create `test/helpers/fakeProvider.ts` implementing `LlmProvider` with configurable canned responses, including malformed shapes
- [x] T017 [P] Create `test/helpers/fixtures.ts` with a known-good `PromptSpec` and a representative `RepoContext`
- [x] T018 [P] Create `test/core-purity.test.ts` asserting no file under `src/core/` imports `vscode` — the executable form of the Constitution I gate (research D10)
- [x] T019 [P] Create `test/target.test.ts` asserting all eight presets resolve, ids are unique, an unknown `defaultTarget` falls back to `claude-code`, and behaviour keys off surface/dialect
- [x] T020 [P] Create `test/schema.test.ts` asserting the validator accepts a conforming spec and rejects each malformed shape: missing role, empty task, zero sections, empty `outputFormat.medium`
- [x] T021 [P] Create `test/json.test.ts` covering bare, fenced, prose-wrapped, and truncated JSON inputs
- [x] T022 [P] Create `test/render.test.ts` asserting rendering is deterministic across repeated calls, that `anthropic` and `openai` dialects produce structurally different output from the same spec, and that all five mandatory elements appear (SC-002)
- [x] T023 [P] Create `test/recipes.test.ts` asserting the `system` string is **byte-identical** across two compiles with different intents and different targets (the silent cache-invalidation guard from research D5)
- [x] T024 [P] Create `test/compile.test.ts` driving `compile()` against `FakeProvider`, asserting the happy path and that each failure mode maps to the correct `CompileError.kind`
- [x] T025 Run `npm run check` and confirm type checking plus all core tests pass

**Checkpoint**: Portable engine complete and proven with no network and no editor host. User stories may now begin.

---

## Phase 3: User Story 1 — Compile rough intent into a structured prompt (Priority: P1) 🎯 MVP

**Goal**: A developer types an intent, picks a target, and receives a fully structured prompt they can copy.

**Independent test**: Quickstart Scenario 1 — enter a one-sentence intent, compile, confirm all five mandatory structural elements plus usage notes, copy to clipboard, switch target and recompile without re-entering the intent.

> This phase includes the Anthropic backend and credential commands because US1
> needs *a* working backend to be demonstrable. The zero-config Copilot path is
> US2's deliverable.

- [x] T026 [P] [US1] Create `src/extension/config.ts` reading the `promptConstructor.*` settings with typed accessors and defaults
- [x] T027 [P] [US1] Create `src/extension/secrets.ts` wrapping `SecretStorage` for get/set/clear of the Anthropic credential — never settings, never disk, never logs (FR-016)
- [x] T028 [US1] Create `src/core/providers/anthropic.ts` implementing `LlmProvider` with `supportsConstrainedDecoding: true`, `cache_control: ephemeral` on the system block, `output_config.format` carrying the schema, `output_config.effort` from settings, `max_tokens: 16000`, and **no** `temperature`/`top_p`/`top_k` (HTTP 400 on the default model). Map `stop_reason: 'refusal'` to `CompileError.kind = 'refused'`
- [x] T029 [US1] Create `src/extension/extension.ts` with `activate()` registering all four commands and disposing cleanly
- [x] T030 [US1] Create `src/extension/panel.ts` hosting the webview: intent field, target picker populated from core presets, grounding toggle, compile/cancel buttons, output pane, copy button, and a status line displaying the selected target preset alongside the provider and model that served the compile (FR-011)
- [x] T031 [P] [US1] Create `media/panel.css` styled with VS Code theme variables so it honours light, dark, and high-contrast themes
- [x] T032 [P] [US1] Create `media/panel.js` handling the webview message protocol and rendering state transitions per data-model.md § State transitions
- [x] T033 [US1] Wire the panel↔extension message protocol across `src/extension/panel.ts` and `media/panel.js`: compile, cancel, copy, change-target. Enforce the invariant that cancellation displays no partial output and leaves any prior result intact
- [x] T034 [US1] Implement the `setApiKey` and `clearApiKey` commands in `src/extension/extension.ts` using `src/extension/secrets.ts`
- [x] T035 [US1] Run `npm run build`, launch the Extension Development Host, and execute Quickstart Scenario 1 including the empty-intent negative check

**Checkpoint**: US1 is a shippable MVP on the Anthropic path.

---

## Phase 4: User Story 2 — Work immediately without any setup (Priority: P2)

**Goal**: A colleague installs and compiles using their existing Copilot entitlement, with no credential prompt.

**Independent test**: Quickstart Scenario 2 — clear the stored key, compile, confirm success with no credential prompt, then confirm the credential never appears in settings or on disk.

- [x] T036 [US2] Create `src/extension/providers/vscodeLm.ts` implementing `LlmProvider` with `supportsConstrainedDecoding: false`: enumerate via `vscode.lm.selectChatModels({ vendor: 'copilot' })` filtered by the optional pinned family, prepend the `system` string as a leading `LanguageModelChatMessage.User(...)` (this API has no system role), and accumulate `for await (const chunk of response.text)`
- [x] T037 [US2] Create `src/extension/providers/resolve.ts` implementing `auto | copilot | anthropic` selection with Copilot-preferred fallback, invoked only from user-initiated commands so the VS Code consent dialog is legal
- [x] T038 [US2] Map `LanguageModelError` codes onto the `CompileError` taxonomy in `src/extension/providers/vscodeLm.ts` so `consent-denied`, `unauthorized`, and `network` are distinguishable (SC-006)
- [x] T039 [US2] Implement the no-backend guidance path in `src/extension/providers/resolve.ts`: when neither a Copilot model nor a credential is available, explain both options and offer to store a credential rather than surfacing a raw error
- [x] T040 [US2] Execute Scenario 2 of `specs/001-prompt-compiler/quickstart.md` in the Extension Development Host, including the credential-hygiene grep confirming no key in settings or workspace files

**Checkpoint**: Zero-config first run works; the extension is now genuinely shareable.

---

## Phase 5: User Story 3 — Ground the prompt in the real workspace (Priority: P3)

**Goal**: Compiled prompts cite directories that actually exist instead of plausible inventions.

**Independent test**: Quickstart Scenario 3 — compile against a real workspace and confirm ≥90% of cited paths exist (SC-004).

- [x] T041 [US3] Create `src/extension/repoContext.ts` collecting languages by extension frequency, top-level directories, notable files (`README`, `AGENTS.md`, `CLAUDE.md`, manifests), and probable entry points via `workspace.findFiles`, bounded by `grounding.maxFiles` and excluding VCS and dependency directories. Paths and names only — no content reads beyond a short agent-doc excerpt
- [x] T042 [US3] Wire `grounding.enabled` and `grounding.maxFiles` through `src/extension/config.ts` into the compile path, and set `truncated` when the limit is reached
- [x] T043 [US3] Add a "view collected context" affordance to `src/extension/panel.ts` and `media/panel.js` showing exactly what will be sent, before sending (FR-019 — this is what makes Constitution V credible rather than merely asserted)
- [x] T044 [P] [US3] Create `test/repo.test.ts` asserting `formatRepoContext()` states truncation when flagged and emits nothing when context is absent (FR-020)
- [x] T045 [US3] Execute Scenario 3 of `specs/001-prompt-compiler/quickstart.md` including the SC-004 path-existence measurement, plus the grounding-disabled and no-folder negative checks

**Checkpoint**: The differentiator over a browser chat window is live and measured.

---

## Phase 6: User Story 4 — Compile from an editor selection (Priority: P4)

**Goal**: Selected text becomes the intent with one command, no retyping.

**Independent test**: Quickstart Scenario 4 — select rough text, invoke the command, confirm the panel opens pre-populated and compiles.

- [x] T046 [US4] Implement the `compileSelection` command in `src/extension/extension.ts`, reading the active editor selection and opening the panel pre-populated
- [x] T047 [US4] Confirm the `editorHasSelection` when-clause in `package.json` hides the context-menu entry when nothing is selected
- [x] T048 [US4] Execute Scenario 4 of `specs/001-prompt-compiler/quickstart.md` in the Extension Development Host

**Checkpoint**: All four user stories delivered.

---

## Phase 7: Polish & Cross-Cutting Concerns

- [ ] T049 Execute Scenario 5 of `specs/001-prompt-compiler/quickstart.md` (failure handling): induce network loss, invalid credential, declined consent, and mid-compile cancellation, confirming each yields a specific human-readable cause and never a raw payload (SC-006)
- [x] T050 Execute Scenario 6 of `specs/001-prompt-compiler/quickstart.md` (constitution and privacy gates): confirm `core-purity.test.ts` passes, audit `package.json` to confirm no telemetry or analytics dependency is declared and no such call exists in `src/` (FR-024), observe outbound connections during a compile to verify SC-007, and verify SC-008 by adding a throwaway preset and confirming `git diff --name-only` lists exactly one source file
- [x] T051 [P] Create `README.md` covering install, the two backend paths, the target presets, and the privacy posture — stating Principles IV and V in user-facing terms (flagged ⚠ pending in the constitution's Sync Impact Report)
- [x] T052 [P] Create `LICENSE` with the MIT text declared in `package.json`
- [x] T053 [P] Create `CHANGELOG.md` with the 0.1.0 entry
- [x] T054 [P] Create `.vscodeignore` excluding `src/`, `test/`, `specs/`, `.specify/`, and config files from the packaged artifact
- [x] T055 Run `npm run package` and confirm a `.vsix` builds cleanly, keeping distribution options open (public marketplace or direct file) per the spec's deferred-distribution assumption
- [x] T056 Final `npm run check`, then commit with the repo-local identity

---

## Dependencies

### Phase order

```text
Phase 1 (Setup)
    ↓
Phase 2 (Foundational)  ←── BLOCKS EVERYTHING
    ↓
    ├──→ Phase 3 (US1, P1)  🎯 MVP
    │        ↓
    │    Phase 4 (US2, P2)   depends on US1's panel + resolution seam
    │        ↓
    │    Phase 5 (US3, P3)   depends on US1's panel + compile path
    │        ↓
    │    Phase 6 (US4, P4)   depends on US1's panel
    ↓
Phase 7 (Polish)
```

### Story independence

US1 is fully independent once Phase 2 lands. US2, US3, and US4 each extend the
panel and compile path created in US1, so they depend on US1 but **not on each
other** — after US1, the three can proceed in any order or concurrently by
different people.

### Notable intra-phase dependencies

- T013, T014 require T008 and T009
- T015 requires T009, T010, T012, T013, T014
- T025 gates all of Phase 3
- T028 requires T012 (interface) and T009 (schema)
- T033 requires T030, T031, T032
- T037 requires T036 and T028 (both providers must exist to resolve between them)
- T043 requires T041

---

## Parallel Execution Examples

**Phase 2 — the widest parallel opportunity.** Five engine modules have no
interdependencies:

```text
T008 src/core/target.ts
T009 src/core/schema.ts
T010 src/core/json.ts
T011 src/core/repo.ts
T012 src/core/providers/types.ts
```

Then, once T008–T015 land, seven test files are fully parallel:

```text
T016 T017 T018 T019 T020 T021 T022 T023 T024
```

**Phase 3** — three independent files:

```text
T026 src/extension/config.ts
T027 src/extension/secrets.ts
T031 media/panel.css   (T032 depends on the protocol shape, so serialize it after T030)
```

**Phase 7** — four documentation and packaging files:

```text
T051 README.md   T052 LICENSE   T053 CHANGELOG.md   T054 .vscodeignore
```

---

## Implementation Strategy

**MVP scope is Phase 1 + Phase 2 + Phase 3 (T001–T035).** That delivers a working
prompt compiler on the Anthropic backend — the entire core value proposition. It
is shippable and independently useful before a single line of Copilot integration
exists.

**Then, in order of marginal value:**

1. **US2 (T036–T040)** — the largest adoption unlock. Turns a tool requiring an
   API key into one a colleague can install and use immediately. If the goal is
   sharing this with other people, this is the phase that matters most.
2. **US3 (T041–T045)** — the largest *quality* unlock and the differentiator over
   a browser chat window. SC-004 is the number worth watching.
3. **US4 (T046–T048)** — convenience; small and cheap once the panel exists.

**Deliberately out of scope** (spec § Assumptions): automated hand-off into the
target tool, a self-critique refinement pass, and prompt persistence or history.
Each is additive and none is blocked by these tasks.

---

## Task Summary

| Phase | Tasks | Count | Parallelizable |
|---|---|---:|---:|
| 1 — Setup | T001–T007 | 7 | 5 |
| 2 — Foundational | T008–T025 | 18 | 14 |
| 3 — US1 (P1) 🎯 MVP | T026–T035 | 10 | 3 |
| 4 — US2 (P2) | T036–T040 | 5 | 0 |
| 5 — US3 (P3) | T041–T045 | 5 | 1 |
| 6 — US4 (P4) | T046–T048 | 3 | 0 |
| 7 — Polish | T049–T056 | 8 | 4 |
| **Total** | | **56** | **27** |
