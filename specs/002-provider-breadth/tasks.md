---

description: "Task list for Provider Breadth implementation"
---

# Tasks: Provider Breadth

**Input**: Design documents from `/specs/002-provider-breadth/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/)

**Tests**: Included, per Constitution Principle VI. Two of them are governance
gates rather than ordinary coverage: `no-credential-access.test.ts` enforces the
Principle IV credential clause, and the `spawner` fake in `localCli.test.ts` is
the only automatic proof of SC-004 (no orphaned processes).

**Organization**: Grouped by user story. US1 is the whole feature; US2–US4 are
robustness and control around it.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: parallelizable — different files, no incomplete dependencies
- **[Story]**: US1–US4
- Exact file paths in every task

---

## Phase 1: Setup

- [x] T001 Create the nine fake executables in `test/helpers/fakeCli/` per `contracts/local-cli.contract.md` § Test doubles (`ok`, `fenced`, `prose`, `noisy`, `unauth`, `fail`, `hang`, `spawner`, `needs-input`), each marked executable and committed with its mode bit
- [x] T002 [P] Add the `promptConstructor.localCli.*` settings block to `package.json` (`preset`, `path`, `command`, `args`) and extend the `provider` enum with `local-cli`
- [x] T003 [P] Declare the `promptConstructor.detectClis` command ("Detect AI CLIs") in `package.json`

**Checkpoint**: settings and fakes exist; nothing behaves differently yet.

---

## Phase 2: Foundational (Blocking Prerequisites)

**⚠️ CRITICAL**: no user story work begins until T013 passes.

**⚠️ Constitution I**: everything here lives in `src/core/` and must not import `vscode`. `node:child_process` and `node:fs` are permitted — the principle is about editor coupling, not I/O purity.

- [x] T004 [P] Create `src/core/providers/cliPresets.ts` with `PromptDelivery`, `CliPreset`, and the `claude-code` / `codex` / `opencode` / `custom` presets. Data only — no branching on preset id anywhere (Constitution II, SC-007) (FR-002)
- [x] T005 [P] Create `src/core/cliResolve.ts` implementing three-tier resolution (configured path → inherited `PATH` → known install directories), following symlinks and wrapper scripts, returning `ResolvedTool` with `searched` populated on success as well as failure, cached per session with a bypass for diagnostics (FR-009)
- [x] T006 Extend `src/core/providers/types.ts` with the `backend-failed` error kind and the optional `remedy` field on `CompileError`. Do **not** add CLI-specific kinds — the taxonomy describes cause classes, and per-backend kinds would make the UI branch on backend type
- [x] T007 Create `src/core/providers/localCli.ts` implementing `LlmProvider` with `supportsConstrainedDecoding: false`: spawn detached so the child leads its own process group, write the prompt to stdin and close it on every path including error paths, collect stdout and stderr separately, classify the exit per the contract, and on abort or timeout signal the **process group** with `SIGTERM` then `SIGKILL` after a grace period inside the 2s SC-004 budget (FR-004, FR-005)
- [x] T008 [P] Create `test/cliPresets.test.ts` asserting unique ids, non-empty commands, and that an unknown configured preset falls back rather than throwing
- [x] T009 [P] Create `test/cliResolve.test.ts` covering all three tiers, symlink following, `searched` populated on success, and cache bypass
- [x] T010 [P] Create `test/localCli.test.ts` covering the success paths against the `ok`, `fenced`, `prose`, and `noisy` fakes — including that stderr output with exit 0 is success, not failure
- [x] T011 Extend `test/localCli.test.ts` with the failure and lifecycle paths: `unauth` → `unauthorized` with a populated `remedy`, `fail` → `backend-failed` with truncated stderr, `hang` → `timeout`, `needs-input` → proves stdin was closed, and **`spawner` → asserts no orphaned grandchild survives cancellation (SC-004)**
- [x] T012 [P] Create `test/no-credential-access.test.ts` failing if any source file references another tool's credential storage (`.claude/.credentials`, `.codex/auth`, or equivalent) — the Principle IV clause as a build gate, in the same spirit as `core-purity.test.ts` (FR-003, SC-005)
- [x] T013 Run `npm run check` and confirm type checking plus all tests pass

**Checkpoint**: the CLI backend works and is proven against fakes, with no editor host and no real AI tool.

---

## Phase 3: User Story 1 — Compile through an authenticated CLI (Priority: P1) 🎯 MVP

**Goal**: compile with no API key and no editor models, using a CLI the user already signed in to.

**Independent test**: Scenario 1 of `specs/002-provider-breadth/quickstart.md` — clear the key, force `local-cli`, compile successfully.

- [x] T014 [US1] Add `localCli` accessors (`preset`, `path`, `command`, `args`) to `src/extension/config.ts` with the same validation-and-fallback discipline as the existing settings
- [x] T015 [US1] Construct and return `LocalCliProvider` from `src/extension/providers/resolve.ts`, resolving the tool before spawning so "not installed" is decided without starting a process
- [x] T016 [US1] Show the CLI label and its resolved path in the status line via `src/extension/panel.ts`, so the user can tell which binary answered (FR-015)
- [x] T034 [US1] Autodetect an installed CLI in `src/extension/providers/resolve.ts` when the configured preset is missing: under automatic preference only, fall back to any other installed preset via `resolveFirstAvailable` in `src/core/cliResolve.ts`. A forced backend still never substitutes. Added after implementation — without it, someone with Codex but not Claude Code gets "no backend" while a usable tool sits on the machine (FR-002, FR-013)
- [x] T017 [US1] Execute Scenario 1 of `specs/002-provider-breadth/quickstart.md` in the Extension Development Host

**Checkpoint**: the feature's whole point is delivered. Everything after this is robustness and control.

---

## Phase 4: User Story 2 — Found however the editor launched (Priority: P2)

**Goal**: the CLI is located even when the editor inherited a minimal environment.

**Independent test**: Scenario 2 of quickstart — launch with `env -i PATH=/usr/bin:/bin` and still compile.

- [x] T018 [US2] Create `src/extension/diagnostics.ts` building a `ToolDetectionReport` over every known preset, including the `PATH` the extension actually inherited — the single most useful line in the report, since the whole bug class is the editor's `PATH` differing from the shell's
- [x] T019 [US2] Wire the `promptConstructor.detectClis` command in `src/extension/extension.ts` to render the report as a markdown document, bypassing the resolution cache
- [ ] T020 [US2] Execute Scenario 2 of `specs/002-provider-breadth/quickstart.md`, including the deliberately minimal-environment launch

---

## Phase 5: User Story 3 — Any editor-provided model (Priority: P3)

**Goal**: stop excluding model providers that are not Copilot.

**Independent test**: with a non-Copilot provider available, compile successfully.

- [x] T021 [US3] Remove the hardcoded `{ vendor: 'copilot' }` filter in `src/extension/providers/vscodeLm.ts` so all offered models are eligible, keeping `copilot.family` as an optional cross-vendor pin (FR-011, FR-012)
- [x] T022 [US3] Update the no-models message in `src/extension/providers/resolve.ts` to list what was actually available across all vendors rather than assuming Copilot (FR-012)

---

## Phase 6: User Story 4 — Choose and see the backend (Priority: P4)

**Goal**: ordering is CLI-first, forcing works, and the active backend is always visible.

**Independent test**: Scenario 3 of quickstart — force each backend and confirm the reported one matches.

- [x] T023 [US4] Implement `auto` ordering (local CLI → editor models → API key) in `src/extension/providers/resolve.ts`, and make a forced-but-unavailable backend an error rather than a silent substitution — a user who set `anthropic` and quietly got Copilot output could never notice (FR-014)
- [x] T024 [US4] Render `CompileError.remedy` as an action button in `src/extension/panel.ts` and `media/panel.js`, so "run `claude` to sign in" is one click rather than prose
- [x] T025 [US4] Log backend resolution and child-process lifecycle through `src/extension/log.ts` (FR-016)
- [ ] T026 [US4] Execute Scenario 3 of `specs/002-provider-breadth/quickstart.md`, covering all four forced/auto combinations

---

## Phase 7: Polish & Cross-Cutting

- [x] T027 Execute Scenario 4 of `specs/002-provider-breadth/quickstart.md` — the `pgrep` before/after orphan check against a real CLI, for both cancellation and timeout. The automated `spawner` test covers the mechanism; this confirms it against a real agentic tool that spawns its own helpers
- [ ] T028 Execute Scenario 5 of `specs/002-provider-breadth/quickstart.md` and, if a genuinely signed-out CLI is available, **verify the auth-failure patterns**, which research D7 flags as unverified. A pattern that fails to match must degrade to `backend-failed`, never to a wrong classification
- [ ] T029 Execute Scenario 6 of `specs/002-provider-breadth/quickstart.md` — both constitution gates, plus the `strace` check confirming the extension host opens no credential files during a compile (SC-005)
- [x] T030 Re-measure CLI latency across at least 10 compiles and reconcile against SC-003, whose current numbers rest on n=2. Amend the criterion in `specs/002-provider-breadth/spec.md` if real variance is worse rather than quietly missing it
- [x] T031 [P] Update the backend section of `README.md` for CLI-first resolution, the new settings, and the detection command
- [x] T032 [P] Add the 0.2.0 entry to `CHANGELOG.md` and bump `version` in `package.json`
- [x] T033 Final `npm run check`, `npm run vsix`, and confirm the packaged artifact still contains no source, spec, or agent-folder files

---

## Dependencies

```text
Phase 1 (Setup)
    ↓
Phase 2 (Foundational)  ←── BLOCKS EVERYTHING (gate: T013)
    ↓
Phase 3 (US1, P1) 🎯 MVP
    ↓
    ├── Phase 4 (US2)   diagnostics over the same resolution
    ├── Phase 5 (US3)   independent of the CLI work entirely
    └── Phase 6 (US4)   needs both CLI and editor backends to order between
    ↓
Phase 7 (Polish)
```

**US3 is genuinely independent** — it touches only `vscodeLm.ts` and could be
done at any point after Phase 1, including in parallel with the CLI work by a
second person.

**Notable intra-phase dependencies**: T007 requires T004, T005, T006. T011
requires T007 and the `spawner` fake from T001. T023 requires T015 and T021.

---

## Parallel Execution Examples

Phase 2 engine modules — two fully independent:

```text
T004 src/core/providers/cliPresets.ts
T005 src/core/cliResolve.ts
```

Phase 2 tests, once T007 lands:

```text
T008  T009  T010  T012
```

Phase 7 documentation:

```text
T031 README.md    T032 CHANGELOG.md + package.json
```

---

## Implementation Strategy

**MVP is Phase 1 + Phase 2 + Phase 3 (T001–T017).** That delivers the entire
point of the feature: compiling through an already-authenticated CLI with no
credential. Seventeen tasks.

Then, by marginal value:

1. **US2 (T018–T020)** — highest, because without it US1 works from a terminal
   launch and fails mysteriously from a desktop launch. This project has shipped
   that exact bug twice; treat it as part of the MVP in practice.
2. **US4 (T023–T026)** — makes the trade-off legible. A CLI backend is slower;
   labelled slowness is a choice, unlabelled slowness is a bug report.
3. **US3 (T021–T022)** — two tasks, independent, cheap.

**Highest-risk tasks**: T007 (process-group termination) and T005 (path
resolution). Both are the kind of thing that passes on the author's machine and
fails on someone else's. T011 and T027 exist specifically to catch that.

---

## Task Summary

| Phase | Tasks | Count | Parallelizable |
|---|---|---:|---:|
| 1 — Setup | T001–T003 | 3 | 2 |
| 2 — Foundational | T004–T013 | 10 | 5 |
| 3 — US1 (P1) 🎯 MVP | T014–T017, T034 | 5 | 0 |
| 4 — US2 (P2) | T018–T020 | 3 | 0 |
| 5 — US3 (P3) | T021–T022 | 2 | 0 |
| 6 — US4 (P4) | T023–T026 | 4 | 0 |
| 7 — Polish | T027–T033 | 7 | 2 |
| **Total** | | **34** | **9** |
