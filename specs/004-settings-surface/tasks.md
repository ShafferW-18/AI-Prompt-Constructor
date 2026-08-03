---

description: "Task list for Settings Surface implementation"
---

# Tasks: Settings Surface

**Input**: `spec.md` only — this is the **light path** (Constitution v1.2.0). There is
no `plan.md`, `research.md`, `data-model.md`, or `quickstart.md` by design.

**Prerequisites**: [spec.md](./spec.md), [checklists/requirements.md](./checklists/requirements.md)

**Tests**: Included, per Principle VI and FR-017. One is a governance gate rather than
ordinary coverage: it asserts the decision/plumbing classification stays honest, since
that classification is the thing most likely to drift as settings are added.

**Length**: Fifteen tasks. The constitution asks for roughly a dozen on this path,
because the load-bearing content here is the *ordering*, not the granularity.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: parallelizable — different files, no incomplete dependencies
- **[Story]**: US1–US4
- Exact file paths in every task

---

## Phase 1: The gate, first

Principle VII: gate the rule before writing the code it governs. This one is written
first because it will **fail immediately** — no commands exist yet and
`defaultTarget` is still contributed — so it also serves as the feature's own
definition of done.

- [x] T001 Create `test/settings-classification.test.ts` asserting FR-017: every setting classified as a *decision* has a corresponding command contributed in `package.json`, no setting is classified twice or not at all, and `promptConstructor.defaultTarget` is absent. **Expected to FAIL** until T013.

**Checkpoint**: the gate fails for the right reasons, and states them.

Named `settings-classification.test.ts` rather than folded into the module's own test
file, matching `presentation.test.ts` and `webview-safety.test.ts`: a governance gate
and unit coverage of a module are different things, and a reader should be able to tell
which is which from the filename.

---

## Phase 2: Foundational (blocking)

**⚠️ Constitution I**: both files below live in `src/core/` and must not import `vscode`.
The configuration *policy* is pure; only reading and writing configuration needs the
editor, and that stays in the adapter.

- [x] T002 Create `src/core/settingsSurface.ts` holding three things, all pure and all data rather than control flow: (a) the decision/plumbing classification, one record per setting; (b) the **model options offered per backend**, plus which setting supplies the active backend's model — each backend has its own, and an unset value means "defer to the tool" rather than blank (FR-002, FR-007, and Principle II, which requires this be a table and not a branch); (c) `scopeToWrite()`, deciding which configuration scope a change must target given where the value currently resolves from, including the case where no writable scope would take effect, which FR-010 requires be reported rather than silently attempted
- [x] T003 [P] Create `test/settingsSurface.test.ts` covering `scopeToWrite()` — value unset anywhere, set in one scope, overridden in a higher-precedence scope, and no writable scope available; the overridden case is the one this feature exists for, so it gets the most cases — plus the model table: every backend that selects a model has options, every option list includes deferring to the tool, and no backend id appears in a conditional (Principle II)
- [x] T004 Run `npm run check` and confirm the classification and scope policy pass while T001's manifest assertions still fail

**Checkpoint**: the policy that decides "will this change actually apply?" is settled and testable, before anything writes configuration.

---

## Phase 3: User Story 1 — See what will compile (Priority: P1) 🎯 MVP

**Goal**: know which backend and model will answer, before spending 43 seconds finding out.

**Independent test**: open the panel with nothing compiled; read the backend and model off it and cross-check against **Detect AI CLIs**.

- [x] T005 [US1] Extend `src/core/panelState.ts` with the resolved-backend display: a field on state, an outbound message carrying backend label and model, and the rule that a resolution failure is a reportable state rather than an empty one (FR-001, FR-002, FR-003, FR-004)
- [x] T006 [US1] Resolve the backend for display in `src/extension/panel.ts`, reusing the existing per-session resolution cache so this is a cache hit rather than a filesystem sweep. It MUST NOT block the panel opening — a slow or failed resolution arrives late or reports failure (FR-003, SC-007)
- [x] T007 [US1] Render the backend row in `media/panel.js` and `media/panel.css`, above Compile, using the accent tokens already defined. No new colour literal — `presentation.test.ts` enforces that
- [x] T008 [P] [US1] Extend `test/panelState.test.ts`: the display names the resolved backend rather than the preference, a failure is surfaced with what was tried, and the pre-compile display agrees with the post-compile status line (FR-005)
- [ ] T009 [US1] Verify in the Extension Development Host: open the panel cold and read the backend before compiling; force an unavailable backend and confirm it says so **without** a 43-second wait

**Checkpoint**: the information exists. Everything after this acts on it.

---

## Phase 4: User Story 2 — Change it from the panel (Priority: P2)

**Goal**: switch backend or model without leaving the panel, and have it actually take effect.

**Independent test**: change the backend from the panel with a Workspace-scope override in place, and confirm either the change applies or the reason it cannot is stated.

- [x] T010 [US2] Add `promptConstructor.chooseBackend` and `promptConstructor.chooseModel` in `package.json` and `src/extension/extension.ts`, each opening the editor's own quick-pick, each showing the value in effect and the scope it resolves from, and each writing via `scopeToWrite()` from T002. A write that cannot take effect MUST report why (FR-006, FR-007, FR-008, FR-009, FR-010, FR-011). Both are palette-invocable by virtue of being commands, and keyboard operation plus assistive-technology support are inherited from the editor's picker rather than implemented, which is why SC-004 needs no per-control verification
- [x] T011 [US2] Wire the panel's backend row to those commands in `media/panel.js` and `src/extension/panel.ts`, and refresh the row on `onDidChangeConfiguration` so a change made anywhere is reflected without a reload (FR-013). Dismissing a picker changes nothing (FR-012)
- [ ] T012 [US2] Verify in the Extension Development Host, **including the conflicting-scope case**: set the backend in Workspace settings, change it from the panel, and confirm the outcome is either applied or explained. This is the case the feature exists for and the one most likely to be skipped (SC-003). Also count the interactions: changing backend or model must take at most two from the panel (SC-002)

---

## Phase 5: User Story 4 — Remove the inert setting (Priority: P4, but unblocks T001)

**Goal**: one mechanism decides the starting target.

Sequenced here rather than last because T001 cannot pass until it is done — the gate
asserts `defaultTarget` is absent.

- [x] T013 [US4] Remove `promptConstructor.defaultTarget` from `package.json`, drop `defaultTargetId()` from `src/extension/config.ts`, and have `createPanelState()` in `src/core/panelState.ts` take the built-in fallback directly. The webview's remembered target already wins (`saved.targetId || msg.selectedTargetId`), so no restore behaviour changes — this removes a setting that has had no observable effect, not a feature (FR-016). Leaves exactly one mechanism deciding the starting target (SC-005) and eleven contributed settings, down from twelve (SC-006)

**Checkpoint**: T001 passes. The gate that opened the feature now closes it.

---

## Phase 6: User Story 3 — Reach the rest (Priority: P3)

**Goal**: the plumbing settings are one step away, without knowing their names.

- [x] T014 [US3] Add a settings link to the panel in `media/panel.js` and `src/extension/panel.ts`, opening the editor's settings filtered to this extension (FR-014). Confirm no decision setting is now reachable by two competing routes (FR-015)

---

## Phase 7: Polish

- [x] T015 Update `README.md` (the settings table loses `defaultTarget`, gains the two commands) and `CHANGELOG.md` under 0.4.0; bump `version` in `package.json`; final `npm run check` and `npm run vsix`, confirming the packaged artifact still contains no source, spec, or agent-folder files

---

## Dependencies

```text
Phase 1 (T001, the gate — fails on purpose)
    ↓
Phase 2 (T002-T004, the scope policy)  ←── BLOCKS US2; US1 does not need it
    ↓
Phase 3 (US1, P1) 🎯 MVP — read-only, ships alone
    ↓
Phase 4 (US2)  needs T002's scopeToWrite and US1's row to hang off
    ↓
Phase 5 (T013) — closes T001
    ↓
Phase 6 (US3)  independent of everything above
    ↓
Phase 7 (polish)
```

**US1 ships alone and is worth shipping alone.** Read-only visibility fixes the
problem that actually cost time — a 43-second wait to discover which backend
answered — and needs none of the configuration-writing machinery.

**US3 is genuinely independent.** A settings deep link touches nothing else and could
be done at any point after Phase 1.

**T013 is out of priority order deliberately.** It is the lowest-value story but the
gate cannot pass without it, so it lands before Phase 6 rather than last.

**Notable dependencies**: T006 requires T005. T010 requires T002. T011 requires T010
and T007. T001 passes only after T010 and T013.

---

## Parallel Execution Examples

Phase 2 — policy and its tests are separate files:

```text
T002 src/core/settingsSurface.ts
T003 test/settingsSurface.test.ts
```

Phase 3 — the reducer test is independent of the webview work:

```text
T007 media/panel.js + media/panel.css
T008 test/panelState.test.ts
```

---

## Implementation Strategy

**MVP is Phase 1 + Phase 2 + Phase 3 (T001–T009).** Nine tasks, and it delivers the
thing that actually cost time: knowing which backend will answer before waiting for
it. Everything after is convenience.

Then by marginal value:

1. **US2 (T010–T012)** — acting on the information. The scope-correctness work is
   here, so this is where the feature earns or loses its credibility.
2. **T013** — small, and it closes the gate.
3. **US3 (T014)** — one task.

**Highest-risk task**: **T010**. Writing configuration to a scope that an existing
override supersedes is the failure this whole feature is shaped around avoiding, and
it fails *silently* — the panel updates, the setting reads back as changed in one
scope, and behaviour does not move. T003 and T012 exist for it specifically.

**Second-highest**: **T006**. Resolving the backend on panel open must never block.
Getting this wrong turns a fast panel into a slow one, and the cost is paid on every
open rather than once.

---

## Task Summary

| Phase | Tasks | Count | Parallelizable |
|---|---|---:|---:|
| 1 — Gate first | T001 | 1 | 0 |
| 2 — Foundational | T002–T004 | 3 | 1 |
| 3 — US1 (P1) 🎯 MVP | T005–T009 | 5 | 1 |
| 4 — US2 (P2) | T010–T012 | 3 | 0 |
| 5 — US4 (P4) | T013 | 1 | 0 |
| 6 — US3 (P3) | T014 | 1 | 0 |
| 7 — Polish | T015 | 1 | 0 |
| **Total** | | **15** | **2** |

**Requires a GUI session**: T009, T012 — two tasks, against feature 003's eight. T012
is the one that matters, because the conflicting-scope case cannot be checked any
other way.

*Amended after `/speckit-analyze`*: the per-backend model options had no owner —
US2 scenario 5 and FR-007 require them, the Assumptions require them curated, and no
task defined where they live. Folded into T002 rather than added as a task, since it
is the same kind of thing that module already holds. SC-007's "no perceptible delay"
and US4's "sensible target" were replaced with numbers and a named fallback.

**Requirement coverage**: all 17 functional requirements and all 8 success criteria are
cited by at least one task, spelled out individually rather than as ranges so the
mapping can be checked mechanically.

Where each success criterion is settled: SC-001 and SC-007 by T009, SC-002 and SC-003
by T012, SC-004 by construction in T010 (inherited from the editor's picker), SC-005
and SC-006 by T013, SC-008 by the T001 gate together with the absence of any
form-building task.

---

## Status

Thirteen of fifteen tasks are done. `npm run check` passes — 492 tests across 20
files, including the FR-017 gate — and `npm run vsix` packages 0.4.0 as nine files
with no source, spec, or agent-folder content.

**T009 and T012 remain, and both need a GUI Extension Development Host.** They were
identified as the feature's only GUI tasks when the list was written, so this is the
expected stopping point for work done without a display, not a shortfall discovered
late. What they still owe:

- **T009** — SC-001 and SC-007: the backend is readable on a cold panel open, and a
  forced-unavailable backend says so without the 43-second wait.
- **T012** — SC-002 and SC-003: the conflicting-scope case. Set the backend in
  Workspace settings, change it from the panel, and confirm the outcome is applied or
  explained. **This is the case the feature exists for.** The scope policy underneath
  it is unit-tested exhaustively (`test/settingsSurface.test.ts` covers all thirty-two
  combinations of the five scope booleans), and the read-back guard in
  `settingsPicker.ts` catches a write that did not move the effective value — but
  neither substitutes for exercising it against a real configuration host.

### FR-015, honestly scoped

FR-015 says a setting surfaced in the panel must not be duplicated by a second
competing mechanism, and US3 scenario 2 asks that the decision settings not appear as
a second route when the settings UI is opened from the panel.

**As written, the second half is not satisfiable and was not implemented.**
`workbench.action.openSettings` takes a search query, not an exclusion list, so the
settings UI necessarily shows `provider`, `anthropic.model`, and `localCli.model`
alongside the plumbing. There is no API to hide a contributed setting from it.

What FR-015 was actually protecting against *is* fixed: `defaultTarget` was a second
mechanism that could **disagree** with the first, and it always lost. The picker and
the settings UI are two doors to the same setting — they cannot disagree, because
there is one stored value and one place it resolves from. That is a route, not a
competing mechanism.

Recorded rather than quietly reinterpreted, following feature 003's handling of
FR-026.
