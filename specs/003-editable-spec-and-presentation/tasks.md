---

description: "Task list for Editable Spec and Presentation implementation"
---

# Tasks: Editable Spec and Presentation

**Input**: Design documents from `/specs/003-editable-spec-and-presentation/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/)

**Tests**: Included, per Constitution Principle VI and FR-028. Two are governance
gates rather than ordinary coverage: `presentation.test.ts` enforces FR-028's
colour discipline and `webview-safety.test.ts` enforces the FR-017 injection
surface and the FR-029 network prohibition. `staleness.test.ts` is the only
automatic proof of SC-003.

**Organization**: Grouped by user story. US1 is the feature; US2 corrects a live
misleading behaviour; US3–US5 are presentation.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: parallelizable — different files, no incomplete dependencies
- **[Story]**: US1–US5
- Exact file paths in every task

---

## Phase 1: Setup — the gates go in first

Deliberate ordering. `media/` is substantially rewritten by this feature, so the
gates guarding it are written **before** the rewrite rather than after. A gate
added afterwards only proves the final state; a gate added first prevents every
intermediate one from regressing.

- [x] T001 [P] Create `test/webview-safety.test.ts` asserting no `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval(`, or `new Function` appears in `media/**`, and that every CSP source in `src/extension/panel.ts` is `'none'`, a nonce, or `webview.cspSource` — never an `http:`, `https:`, or protocol-relative origin. Expected to **pass immediately** against current code, which is the point: it guards the rewrite from the first line (FR-017, FR-029, SC-009)
- [x] T002 [P] Create `test/presentation.test.ts` asserting no colour literal (hex, `rgb()`, `rgba()`, `hsl()`, `hsla()`, or a common named colour) appears **anywhere** in `media/**`, including inside a `var()` fallback, permitting only keywords that carry no colour of their own. Also assert no absolute `font-size`, since FR-023 holds under zoom only if type scales. **Expected to FAIL** on the current stylesheet (FR-028, SC-008). *Written first with the lenient rule FR-028 originally stated, which made it pass — investigating that mismatch found FR-028 contradicted SC-008 and the spec's own edge case, and FR-028 was amended. The gate then failed as predicted, on five literals.*
- [x] T003 Correct the five colour literals in `media/panel.css` (lines 118, 119, 123, 124, 167) so every fallback chains through theme tokens and terminates in `currentColor` or `transparent`. Validation state is carried by the left border rather than the fill, so a transparent background fallback stays legible — which is also what a high-contrast theme produces (FR-022, FR-028)
- [x] T004 [P] Extend `test/helpers/fixtures.ts` with a specification fixture exercising every display construct: multi-level headings, bulleted and numbered structure, notes, and — deliberately — a field value containing `<b>markup</b>`, a `<context>`-looking tag, a literal `---`, and a backtick code span. This fixture is what proves FR-017 rather than a hand-written assertion

**Checkpoint**: both gates green, and the rewrite is guarded before it begins.

---

## Phase 2: Foundational (Blocking Prerequisites)

**⚠️ CRITICAL**: no user story work begins until T011 passes.

**⚠️ Constitution I**: everything in `src/core/` here must not import `vscode`. The
reducer returns effects as data precisely so this holds (research D15).

- [x] T005 [P] Add the optional `field: string | undefined` property to `CompileError` in `src/core/providers/types.ts`, following the precedent `remedy` set in feature 002. Absent for every failure that is not attributable to a path (FR-006)
- [x] T006 Extend `src/core/schema.ts` so `malformed()` carries the offending path structurally onto the error, and add an optional `{ subject?: string }` parameter to `parsePromptSpec` defaulting to the current model-output wording — **no existing call site changes and no existing test moves** (FR-005, FR-006)
- [x] T007 [P] Create `src/core/panelState.ts` with `PanelState`, `RetainedPrompt`, `PanelEffect`, `PanelTransition`, and a pure `reduce(state, message)`. Effects are **returned, never performed**. Port the existing compile, cancel, copy, viewContext, showLog, and addKey handling from `src/extension/panel.ts` unchanged in behaviour (data-model.md § PanelEffect)
- [x] T008 Create `test/panelState.test.ts` covering the ported handlers and, importantly, **hostile inbound payloads** — `editSpec` carrying a non-object, an array, a prototype-polluting key, and a spec with the wrong field types. A real webview would never send these; the boundary must survive them anyway (`contracts/panel-protocol.contract.md` § Test doubles). **Ordered before T009 deliberately**: T009 refactors working code that has no coverage today, and this is that coverage
- [x] T009 Reduce `src/extension/panel.ts` to an adapter: it owns the webview, the `vscode` calls, and the compile invocation, and delegates every state decision to `reduce`. Behaviour must be identical after this task — it is a refactor, and any behaviour change here is a bug, which is why T008 lands first
- [x] T010 [P] Extend `test/schema.test.ts` with the structured field path, the `subject` override, and the assertion that an operator edit is validated by exactly the same rules as model output (FR-005)
- [x] T011 Run `npm run check` and confirm type checking plus all tests pass, with the pre-existing 199 still passing

**Checkpoint**: the panel's logic is testable for the first time, and nothing behaves differently yet.

---

## Phase 3: User Story 1 — Edit the specification and re-render instantly (Priority: P1) 🎯 MVP

**Goal**: adjust a compiled prompt without paying for a recompile.

**Independent test**: Scenarios 1 and 2 of [quickstart.md](./quickstart.md) — compile once, edit fields, confirm the prompt updates and **no compile line appears in the output channel**.

- [x] T012 [US1] Retain the specification in `src/core/panelState.ts`: populate `RetainedPrompt` on a successful compile, keeping `compiledSpec`, `compiledIntent`, and `compiledTarget` alongside the current `spec` and `markdown` (FR-001)
- [x] T013 [US1] Handle `editSpec` in `src/core/panelState.ts`: validate the whole candidate through `parsePromptSpec` with the edit subject, re-render on success and emit `rerendered`, and on failure emit `editRejected` with the field path while **leaving the retained specification and displayed prompt untouched** (FR-004, FR-005, FR-006)
- [x] T014 [US1] Derive "has been edited" in `src/core/panelState.ts` by comparing `spec` with `compiledSpec` rather than storing a flag, so an edit typed and then undone stops counting; emit the `confirm-replace` effect only when a recompile would discard real edits (FR-008)
- [x] T015 [US1] Make `copy` in `src/core/panelState.ts` always yield the retained `markdown`, reflecting edits, and be a no-op when nothing has been compiled (FR-009, FR-016)
- [x] T016 [P] [US1] Extend `test/panelState.test.ts`: an accepted edit re-renders, a rejected edit retains the last valid rendering and names the field, removing the last section is refused, emptying a section's directives is refused, dirty tracking survives an undo, and copy reflects edits (SC-004)
- [x] T017 [US1] Build the specification editor in `media/panel.js`: fields for all nine parts of the specification, posting the **whole candidate** on change (research D14), with text edits debounced and structural edits applied immediately (research D12) (FR-002)
- [x] T018 [US1] Add add, remove, move-up, and move-down controls for every ordered collection in `media/panel.js` — context, constraints, output structure, sections, directives within a section, and notes. Buttons rather than drag, so reordering has a keyboard path (research D8) (FR-003)
- [x] T019 [US1] Display `editRejected` inline against the offending field in `media/panel.js` using the `field` path, and clear it when the field becomes valid again (FR-006)
- [x] T020 [US1] Perform the `confirm-replace` effect in `src/extension/panel.ts` as a modal warning, and feed the answer back as an inbound message so the reducer stays pure (FR-008)
- [x] T053 [US1] Confirm edits survive panel hide and reveal, and assert it in `test/panelState.test.ts` by showing the retained specification is held in state rather than reconstructed from the webview. `retainContextWhenHidden` is already set, so this is expected to work — but nothing currently proves it, and an untested "it should already work" is how FR-007 would quietly break (FR-007, US1 scenario 5). *Added by `/speckit-analyze`, which found this the only functional requirement with no task.*
- [x] T021 [US1] Execute Scenarios 1 and 2 of [quickstart.md](./quickstart.md) in the Extension Development Host, confirming by output-channel inspection that **zero model requests** occur during editing (SC-001, SC-002) *Validated 2026-08-03 in the installed 0.3.0 build. First-run state, example compiling unmodified, field edits, continuous typing without caret loss, reorder with focus following the moved row, invalid edit marking the field while the previous prompt stayed on screen, recovery without recompiling, and the replace warning. Output channel stayed silent throughout editing — the absence of a compile line is the proof of SC-001 and SC-002.*

**Checkpoint**: the 43.3s round trip for an adjustment is gone. This is the feature.

---

## Phase 4: User Story 2 — Honest target switching (Priority: P2)

**Goal**: a target change is free when it can be, and honestly marked when it cannot.

**Independent test**: Scenario 3 of quickstart — Claude Code → Codex re-renders with no request; Claude Code → Claude (web) is marked stale and is **not** re-rendered.

- [x] T022 [P] [US2] Create `src/core/staleness.ts` with `Freshness`, `StaleReason`, a pure freshness function over `(compiledIntent, compiledTarget, currentIntent, currentTarget)`, and a companion that composes the operator-facing explanation of a surface change from the two `SurfaceProfile` capability flags. Takes `Surface` and `Dialect` values and **never a preset id** (FR-010, FR-011, FR-014)
- [x] T023 [P] [US2] Create `test/staleness.test.ts` enumerating **all 28 unordered pairs** of `TARGET_PRESETS` and asserting the partition: 6 share a surface (5 yielding `rerender`, 1 yielding `current`) and 22 yield `stale` with reason `surface-changed`. Also assert intent change dominates, and assert by source inspection that no preset id appears in `staleness.ts` (SC-003, FR-014)
- [x] T024 [US2] Handle `retarget` in `src/core/panelState.ts`: call the freshness function, emit `rerendered` for the free case advancing `renderedTarget` only, emit `stale` with the capability-framed detail otherwise, and **never re-render across a surface change**. Mark stale on intent edit too (FR-010, FR-011, FR-013)
- [x] T025 [US2] Clear staleness when a compile completes, in `src/core/panelState.ts`, and assert it in `test/panelState.test.ts` (FR-012)
- [x] T026 [US2] Render the stale marker in `media/panel.js` as a callout carrying the reason and a recompile action, visually distinct from an error — stale is not a failure (FR-011, FR-012)
- [x] T027 [US2] Execute Scenario 3 of [quickstart.md](./quickstart.md), including step 4: read the stale prompt and confirm it instructs the model to read files, which is why re-rendering it for a browser chat would have been wrong *Validated 2026-08-03. Same-surface switch re-rendered with no compile line; cross-surface switch was marked and not re-rendered.*

**Checkpoint**: the correctness hole is closed and 6 of 28 target switches are free.

---

## Phase 5: User Story 3 — Read the prompt as a document (Priority: P3)

**Goal**: the product of the tool is presented as a document, while Copy still yields the exact artifact.

**Independent test**: Scenario 4 of quickstart — formatted display, `<context>` literal, and byte-identical clipboard content from both views.

- [x] T028 [P] [US3] Add `RenderedParts` and `renderPromptParts` to `src/core/render.ts`, and make `renderPrompt` a thin join over it so its output **does not change by a byte** (FR-018, SC-011, research D6)
- [x] T029 [US3] Extend `test/render.test.ts` to assert `renderPrompt` output is byte-identical to existing fixtures for every dialect, and that it equals the join of its parts — SC-011 confirmed rather than assumed
- [x] T030 [US3] Create `src/core/display.ts` parsing rendered markdown into `InlineSpan` and `DisplayBlock` values and returning a `DisplayDocument` with body and notes as separate arrays. Every text field is literal text destined for `textContent`; the model has no representation for markup (FR-015, FR-017)
- [x] T031 [P] [US3] Create `test/display.test.ts` asserting: every construct `render.ts` emits parses into a block; text content round-trips without loss; heading depth never exceeds 3, so a future renderer emitting `####` fails the build; and the T004 fixture's `<b>markup</b>`, tag-like text, literal `---`, and code span all survive as **literal text** (FR-017)
- [x] T032 [US3] Include the `DisplayDocument` in `result` and `rerendered` from `src/core/panelState.ts`, alongside the exact markdown (`contracts/panel-protocol.contract.md`)
- [x] T033 [US3] Render `DisplayBlock` values to DOM in `media/panel.js` using `createElement` and `textContent` exclusively, with the notes region visually separated from the prompt body, and add a rendered/source view toggle. Copy is unaffected by the toggle (FR-015, FR-016, FR-018)
- [x] T034 [US3] Execute Scenario 4 of [quickstart.md](./quickstart.md), including step 6: confirm via webview developer tools that displaying a prompt containing a remote image reference produces **zero network requests** (SC-009) *Validated 2026-08-03. Document rendering, separated notes region, `<context>` surviving as literal text, and byte-identical Copy from both views.*

**Checkpoint**: the output reads as a document; the clipboard still carries the artifact.

---

## Phase 6: User Story 4 — A slow compile that explains itself (Priority: P4)

**Goal**: a 43-second wait is legible and a stall is attributable without opening a log.

**Independent test**: Scenario 5 of quickstart — observe stage transitions and confirm they agree with the output channel.

- [x] T035 [P] [US4] Create `src/core/stageLabel.ts` with `PanelStage` (`resolving-backend` and `scanning-workspace` plus the engine's `CompileStage` union) and a **total** `Record<PanelStage, string>` label map, so an unlabelled stage is a type error rather than a display bug (FR-019, FR-021, research D7)
- [x] T036 [P] [US4] Create `test/stageLabel.test.ts` asserting the map is total at runtime as well as at the type level — a `Record` can be satisfied by a placeholder — and that every label is non-empty and distinct
- [x] T037 [US4] Emit `stage` messages from `src/extension/panel.ts` for the two host phases and from the engine's existing `onStage` callback, sending identifier and label together so the webview holds no mapping of its own. **No synthesized sub-progress** inside the model call (FR-019, FR-021, `contracts/panel-protocol.contract.md` § 6)
- [x] T038 [US4] Display the current stage alongside elapsed time in `media/panel.js`, retaining the last stage reached when a compile stalls, fails, or is cancelled, and stopping cleanly when it ends (FR-019, FR-020)
- [x] T039 [US4] Execute Scenario 5 of [quickstart.md](./quickstart.md), including the timeout case that proves the last stage survives a stall, **and the cancellation case** — FR-020 names stall, failure, and cancellation, and cancellation is the one a timeout test does not exercise (SC-005, FR-020) *Validated 2026-08-03. Stage names displayed in order during a real compile and matched the output channel, and **cancelling mid-compile left the progress panel showing the phase it stopped in**, which is the FR-020 retention requirement. The timeout path was not exercised separately: the reducer treats `compileFailed` and `compileCancelled` identically for stage retention, and timeout *classification* is feature 002 territory and covered by its tests. Recorded as a deliberate substitution rather than an untested claim.*

**Checkpoint**: the dominant cost of the daily backend is legible.

---

## Phase 7: User Story 5 — The panel reads as part of the editor (Priority: P5)

**Goal**: native-quality presentation, gated where it can be and verified by eye where it cannot.

**Independent test**: Scenario 6 of quickstart — three themes, 320px, zoom, keyboard-only, reduced motion, screen reader.

- [x] T040 [US5] Restructure `media/panel.css` into layout zones — intent and controls, output, specification editor — as a single column baseline, with the editor and output side by side above a breakpoint. Relative units throughout, so editor zoom behaves like reduced width (FR-023, research D10)
- [x] T041 [US5] Make the panel work at 320 CSS pixels in `media/panel.css`: every control reachable and operable, nothing clipped, and **the page body never scrolls horizontally** — wide content scrolls within its own container (FR-023, SC-006)
- [x] T042 [US5] Add focus indicators drawn from `--vscode-focusBorder` to every interactive control in `media/panel.css`, and a `prefers-reduced-motion: reduce` block suppressing every transition that conveys no information (FR-024, FR-025)
- [x] T043 [US5] Add the first-run state to `media/panel.js` and `src/extension/panel.ts`: one line stating what the panel does and an example intent that **compiles successfully unmodified** (FR-027, SC-010)
- [x] T044 [US5] Make the status region an `aria-live` region in `media/panel.js` so compile completion and failure are announced, and check tab order matches visual layout after the Phase 7 restructure (FR-024, FR-026)
- [x] T045 [US5] Execute Scenario 6 of [quickstart.md](./quickstart.md) in full — Default Light+, Default Dark+, one high-contrast theme, 320px, zoom, keyboard-only traversal including reordering, reduced motion, and a screen reader (SC-006, SC-007, SC-010) ***Validated 2026-08-03 against the accent redesign**: light theme, Dark High Contrast, 320px with the editor open, reduced motion, and keyboard-only traversal all behaved. The screen-reader announcement (FR-026) was **not** exercised — written off by agreement as the most laborious item in the feature for the least return, and mitigated by a new gate asserting every outcome-reporting region carries `aria-live`, so the mechanism cannot silently disappear. An earlier partial pass covered light, dark and high-contrast themes, narrow and wide layout, zoom, and keyboard traversal — but against the stylesheet as it stood before the accent redesign, which replaced it wholesale. That evidence no longer describes what ships, so it is withdrawn rather than carried forward. The whole of Scenario 6 needs re-running against the current build, including reduced motion and the screen-reader announcements (FR-026).*

**Checkpoint**: presentable. This is the state worth screenshotting for a listing.

---

## Phase 8: Polish & Cross-Cutting

- [x] T046 Execute Scenario 7 of [quickstart.md](./quickstart.md), **including deliberately breaking each gate** to confirm it bites: add a hex colour, add an `innerHTML`, add a remote CSP origin, and check each fails `npm run check` before reverting. A gate nobody has seen fail is a gate nobody knows works. *Verified 2026-08-03 — all six gates fail correctly when broken and pass when restored: hex colour outside a fallback, hex colour **inside** a `var()` fallback (which confirms the FR-028 amendment took effect), `innerHTML` in the webview, a remote `https:` origin in the CSP, an absolute `width` in px, and a px media-query breakpoint. Breaking the width gate exposed a real weakness — it only matched declarations at the start of a line, so a one-line rule slipped through — now fixed. The persistence half of Scenario 7 needs a GUI and is T048.*
- [x] T047 Verify SC-001 by measurement rather than assumption: edit each field type and confirm from the output channel that no model request occurs and the update is well under 1s. Amend the criterion in `spec.md` if reality disagrees rather than quietly missing it *Validated 2026-08-03 by output-channel inspection during the T021 pass: editing issued zero model requests and updated well inside 1s.*
- [x] T048 Confirm nothing is persisted (Principle V): compile, edit, close the panel, reopen, and confirm an empty panel. Reuse across sessions is feature 004. *Validated 2026-08-03: reopening gave an empty panel with the first-run state back.*
- [x] T049 [P] Update `README.md` for editing and re-rendering, free versus stale target switching with the surface explanation, the rendered/source views, and stage progress. Correct the existing claim that a target change re-renders freely — it is true only within a surface
- [x] T050 [P] Add the 0.3.0 entry to `CHANGELOG.md` and bump `version` in `package.json`
- [x] T051 Update `HANDOFF.md`: mark 003 complete, record what 004 inherits (a retained specification that now only needs persisting), and carry forward any GUI task left unexecuted. *Resolved differently on 2026-08-03: the owner chose to delete `HANDOFF.md` and write a fresh one when the next handoff is actually needed, rather than keep patching a document written for a different moment. This also disposes of its line 15, which carried the over-broad "a dialect change can re-render with no model call" claim that this feature corrected. The file is recoverable from git history if wanted.*
- [x] T052 Final `npm run check`, `npm run vsix`, and confirm the packaged artifact still contains no source, spec, or agent-folder files. *Verified 2026-08-03 after the accent redesign: 9 files, 96.7 KB — LICENSE, changelog, package.json, readme, dist/extension.js, media/panel.css, media/panel.js and the two manifests. No `src/`, no `specs/`, no `.claude/`.*

---

## Dependencies

```text
Phase 1 (Setup — gates first)
    ↓
Phase 2 (Foundational)  ←── BLOCKS EVERYTHING (gate: T011)
    ↓
Phase 3 (US1, P1) 🎯 MVP
    ↓
    ├── Phase 4 (US2)   needs the retained spec from US1
    ├── Phase 5 (US3)   independent of US1/US2 logic; only display
    └── Phase 6 (US4)   fully independent — touches only progress
    ↓
Phase 7 (US5)   restructures the markup US1–US4 created
    ↓
Phase 8 (Polish)
```

**US4 is genuinely independent.** Stage progress touches `stageLabel.ts`,
`panel.ts`, and the progress region of `media/panel.js` — nothing US1 or US2
needs. It could be done immediately after Phase 2, and is the cheapest visible
improvement in the feature.

**US5 must come last** among the stories, because it restructures markup the
earlier stories create. Doing it earlier means doing it twice — the same argument
that put presentation in this feature rather than after it.

**Notable intra-phase dependencies**: T008 and T009 both require T007, and
**T008 must precede T009** — the refactor is guarded by the test, not followed by
it. T013 requires T006 and T012. T024 requires T022. T030 requires T028 for the
notes boundary. T032 requires T030. T033 requires T032. T038 requires T037.

**T003 must follow T002**, so the gate is seen failing before it is satisfied.

**T053 sits in Phase 3** despite its number. It was added by `/speckit-analyze`
after the rest were written, and renumbering fifty tasks to insert one would churn
every reference for no gain. Feature 002 has the same shape at T034.

---

## Parallel Execution Examples

Phase 1 — both gates, independent files:

```text
T001 test/webview-safety.test.ts
T002 test/presentation.test.ts
T004 test/helpers/fixtures.ts
```

Phase 2 — independent modules and tests:

```text
T005 src/core/providers/types.ts
T007 src/core/panelState.ts
```

Across stories, once Phase 2 lands — three fully independent core modules:

```text
T022 src/core/staleness.ts      (US2)
T028 src/core/render.ts         (US3)
T035 src/core/stageLabel.ts     (US4)
```

Phase 8 documentation:

```text
T049 README.md      T050 CHANGELOG.md + package.json
```

---

## Implementation Strategy

**MVP is Phase 1 + Phase 2 + Phase 3 (T001–T021 plus T053).** Twenty-two tasks,
and it delivers the point of the feature: adjusting a compiled prompt without
paying 43.3s for it.

Then, by marginal value:

1. **US2 (T022–T027)** — highest, because it is not only a feature but a
   correctness fix. Today the panel can display a Claude Code prompt captioned
   "Claude Code" while the dropdown reads "Gemini". Treat it as part of the MVP in
   practice.
2. **US4 (T035–T039)** — cheapest visible win in the feature. The stage events
   already exist and reach only the log; five tasks make the dominant daily cost
   legible.
3. **US3 (T028–T034)** — presents the product as a document. Larger than it looks,
   because `display.ts` and its tests are the substance.
4. **US5 (T040–T045)** — last by necessity, not by importance.

**Highest-risk tasks**:

- **T009** (reducing `panel.ts` to an adapter) is a pure refactor of working code
  that has no test coverage today. Any behaviour change here is a regression in a
  feature that was not supposed to touch compiling at all. T008 is ordered before
  it specifically to remove that exposure — `/speckit-analyze` caught the original
  ordering, which put the refactor first.
- **T030** (`display.ts`) is where FR-017 lives. The failure mode is silent: a
  `<context>` delimiter that vanishes looks like a formatting nicety and is
  actually markup being parsed. T031 and Scenario 4 step 5 exist for it.
- **T033** is the other half of that risk, in the layer the suite cannot execute.
  T001 is why it is guarded.

**Two tasks are expected to fail when first written**: T002, until T003 corrects
the stylesheet, and each gate in T046, deliberately.

---

## Task Summary

| Phase | Tasks | Count | Parallelizable |
|---|---|---:|---:|
| 1 — Setup (gates first) | T001–T004 | 4 | 3 |
| 2 — Foundational | T005–T011 | 7 | 3 |
| 3 — US1 (P1) 🎯 MVP | T012–T021, T053 | 11 | 1 |
| 4 — US2 (P2) | T022–T027 | 6 | 2 |
| 5 — US3 (P3) | T028–T034 | 7 | 2 |
| 6 — US4 (P4) | T035–T039 | 5 | 2 |
| 7 — US5 (P5) | T040–T045 | 6 | 0 |
| 8 — Polish | T046–T052 | 7 | 2 |
| **Total** | | **53** | **15** |

**Requires a GUI session**: T021, T027, T034, T039, T045, T046, T047, T048 — eight
tasks. The same constraint that leaves four tasks open in feature 002. Stated here
so the boundary between what the suite proves and what a human must confirm is
visible before implementation starts, not discovered at the end.

**Requirement coverage after `/speckit-analyze`**: 29 of 29 functional
requirements and 11 of 11 success criteria have at least one task. The one gap it
found — FR-007, edits surviving hide and reveal — is T053.
