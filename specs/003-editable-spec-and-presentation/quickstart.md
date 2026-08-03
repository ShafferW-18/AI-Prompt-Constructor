# Quickstart & Validation Guide: Editable Spec and Presentation

**Feature**: `003-editable-spec-and-presentation` | **Date**: 2026-08-03

Runnable validation for feature 003. Scenarios 1 through 5 need one compile each;
scenarios 6 and 7 need none. Every scenario names the requirement it proves.

## Prerequisites

```bash
export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"   # Node is under nvm here and
                                                    # non-interactive shells miss it
npm install
npm run check      # the gate: tsc --noEmit && vitest run
npm run build
```

Then **F5** for an Extension Development Host, or `npm run vsix` and install from
the VS Code integrated terminal (this is a Mac → Linux Remote-SSH setup, so the
extension must land on the remote):

```bash
code --install-extension ./ai-prompt-constructor-*.vsix   # version-agnostic on purpose
```

Open the panel with `Ctrl+Alt+P` / `Cmd+Alt+P`.

Keep the **Prompt Constructor** output channel visible throughout. Several
scenarios are proved by what *does not* appear in it.

---

## Scenario 1 — Edit and re-render with no model call (US1, SC-001, SC-002)

1. Target **Claude Code**. Compile `explain this codebase to a new team member`.
   Note the elapsed time — expect roughly 40s on the local CLI backend.
2. Note the last line in the output channel.
3. Open the specification editor. Change **role** to something clearly different,
   e.g. prefix it with `Principal Engineer:`.
4. Watch the prompt.

**Expected**: the rendered prompt updates within a second — in practice
immediately. The output channel gains **no new compile line**: no
`--- compile start`, no `resolving provider…`, no `stage:` entries.

That absence is the proof. SC-001 requires zero model requests, and the log is
where a request would be visible.

5. Add a section. Remove a different one. Reorder two with the move controls.

**Expected**: the numbered decomposition renumbers each time, contiguously from 1.
Still no compile lines.

6. Edit a directive, then **Copy**, then paste into a scratch file.

**Expected**: the pasted text contains the edited directive (FR-009).

7. Switch to another editor tab so the panel is hidden, then switch back.

**Expected**: every edit is still present, and the prompt still shows the edited
rendering (FR-007). `retainContextWhenHidden` should make this work already — the
step exists because "it should already work" is how a requirement quietly breaks.

---

## Scenario 2 — An invalid edit keeps the last good prompt (US1.3, SC-004, FR-006)

With the result from scenario 1 on screen:

1. Clear the **role** field entirely.

**Expected**: the field is flagged and named, and **the previously rendered prompt
stays on screen unchanged**. No partial prompt, no empty output, no thrown error
in the log.

2. Type a new role.

**Expected**: the flag clears and rendering resumes. Recovering required no
recompile.

3. Remove sections until one remains, then try to remove the last.

**Expected**: refused, with the reason. A specification needs at least one section
with at least one directive — the same rule `parsePromptSpec` applies to model
output, which is the point of research D2.

4. Empty a directive so its section has none.

**Expected**: named and refused on the same grounds.

---

## Scenario 3 — Free re-target, and honest staleness (US2, SC-003)

The scenario that proves the correction this feature is built around.

With a **Claude Code** result on screen:

1. Switch the target to **Codex** — same surface (`agentic-cli`), different dialect.

**Expected**: the prompt re-renders into markdown-dialect form (`# Role`,
`## Step 1 — …`) with **no compile lines in the log**. The status line names Codex.

2. Switch to **Cursor (Agent)** — identical surface *and* dialect.

**Expected**: the rendering does not change. The status line follows the selection.

3. Switch to **Claude (web)** — surface changes to `web-chat`.

**Expected**: the displayed prompt is **marked as no longer matching the
selection**, and the reason is stated in terms of capability — the previous target
could read files and run commands, this one sees only what you paste. The prompt is
**not** re-rendered. A recompile is offered.

4. Read the still-displayed prompt.

**Expected**: it instructs the model to read paths and run tests — which is exactly
why re-rendering it for a browser chat would have been wrong. This step is worth
doing deliberately: it is the failure the feature exists to prevent.

5. Recompile.

**Expected**: the mark clears; the new prompt names files to attach rather than
paths to read.

6. Edit the intent text without compiling.

**Expected**: marked stale, reason `intent-changed` (FR-013).

---

## Scenario 4 — A document, not source (US3, FR-016, FR-017)

1. With any result on screen, confirm the default view.

**Expected**: formatted text — visible heading hierarchy, bulleted and numbered
lists — not a monospace block of markdown source.

2. Confirm the operator notes are unmistakably separated from the prompt body
   (FR-018).

3. Switch to the source view.

**Expected**: the exact markdown, monospace.

4. **Copy** from each view in turn and diff the two pastes.

**Expected**: byte-identical (FR-016). The rendered view is a lossy projection for
reading; the artifact is the markdown.

5. Target **Claude Code** and find the `<context>` delimiters in the rendered view.

**Expected**: displayed **literally**, as text. If they have vanished, they were
parsed as markup — an FR-017 failure and the most important thing this scenario
checks.

6. Edit a directive to contain `<img src="http://example.invalid/x.png">` and
   `<b>bold?</b>`, then look at the rendered view.

**Expected**: both appear as literal text. No image request, no bold. Confirm with
the browser devtools network panel on the webview (Developer: Open Webview
Developer Tools) that **zero network requests** occur (FR-029, SC-009).

---

## Scenario 5 — A slow compile that explains itself (US4, SC-005)

1. Ensure workspace grounding is enabled, then compile.
2. Watch the progress display for the whole run.

**Expected**, in order: resolving a backend, scanning the workspace, then waiting
on the model for the bulk of the duration, then parsing, then rendering. Elapsed
seconds throughout.

The scan should flash past — it is ~25ms against a ~43s model call. Its visibility
is the point: US4 scenario 3 exists because attributing that time to the model
made a stalled compile undiagnosable.

3. Cross-check the sequence against the output channel's `stage:` lines.

**Expected**: they agree. One source of truth (FR-021).

4. Set `promptConstructor.timeoutSeconds` to `5` and compile again.

**Expected**: it times out, and **the last stage reached remains visible** so the
stall is attributable without opening the log (FR-020). Restore the setting
afterwards.

---

## Scenario 6 — Presentation, verified by eye (US5, SC-006, SC-007, SC-010)

No compile needed for steps 1 to 4.

1. **First run.** Open a fresh panel with nothing compiled.

**Expected**: one line stating what the panel does, and an example intent.
Compile that example **unmodified** — it must work (SC-010, FR-027).

2. **Themes.** Cycle Default Light+, Default Dark+, and one high-contrast theme.

**Expected**: legible in all three, with no colour that looks foreign to the theme.
High contrast is the one that finds bugs — it removes background fills a dark theme
quietly supplies, so anything relying on a fill rather than a border disappears.

3. **Width.** Drag the panel to roughly 320px, or split the editor three ways.

**Expected**: every control reachable and operable, nothing clipped, and **the page
body does not scroll horizontally**. Long content scrolls inside its own container.
Then widen it: the editor and output should move side by side (research D10).

4. **Zoom.** `Ctrl+=` several times.

**Expected**: behaves like reduced width. Nothing overlaps or is cut off.

5. **Keyboard only.** Put the mouse aside. Tab from the intent box through every
   control, compile, edit a field, reorder a section, toggle the view, and copy.

**Expected**: everything reachable, focus always visible, tab order matching the
visual layout. Reordering by keyboard is why move controls exist rather than drag
(research D8).

6. **Reduced motion.** Enable the OS reduced-motion setting and repeat a compile.

**Expected**: no decorative transition. Anything still moving should be conveying
information.

7. **Screen reader.** With one active, compile and let it fail (disconnect the
   network with the Anthropic backend forced, or set the timeout to `1`).

**Expected**: both completion and failure are announced without hunting for the
change (FR-026).

---

## Scenario 7 — Constitution gates (SC-008, SC-009, Principle V)

Automated, and fast:

```bash
npm run check
```

**Expected**: `presentation.test.ts` and `webview-safety.test.ts` both pass,
proving no colour originates from the panel (SC-008), no CSP directive names a
remote origin, and no markup-inserting API appears in `media/`.

Then confirm each gate actually bites, because a gate nobody has seen fail is a
gate nobody knows works:

1. Add `color: #ff0000;` to a rule in `media/panel.css`. Run `npm run check`.
   **Expected**: `presentation.test.ts` fails and names the line. Revert.
2. Add `el.output.innerHTML = '';` to `media/panel.js`. Run `npm run check`.
   **Expected**: `webview-safety.test.ts` fails. Revert.
3. Add `img-src https://example.com` to the CSP in `src/extension/panel.ts`. Run
   `npm run check`. **Expected**: `webview-safety.test.ts` fails. Revert.

Also confirm nothing is persisted (Principle V): compile, edit, close the panel,
reopen it.

**Expected**: an empty panel. The specification is gone, because this feature holds
it in memory for the panel's lifetime and writes nothing. Reuse across sessions is
feature 004.

---

## Automated coverage

What the suite proves without a GUI:

| Requirement | Test | What it asserts |
|---|---|---|
| SC-003, FR-014 | `staleness.test.ts` | All 28 preset pairs partition into 6 same-surface and 22 cross-surface, with the right outcome for each — and no preset id appears in the logic |
| FR-015, FR-017 | `display.test.ts` | Every construct `render.ts` emits parses into blocks; text content round-trips without loss; `<context>` and HTML-looking input stay literal text |
| SC-011 | `render.test.ts` | `renderPrompt` output is byte-identical to fixtures, and equals the join of its parts |
| FR-005, FR-006 | `schema.test.ts` | Operator edits are validated by the same rules as model output; failures carry the offending field path |
| FR-019, FR-021 | `stageLabel.test.ts` | The label map is total over the panel stage union — an unlabelled stage is a build failure |
| FR-028, SC-008 | `presentation.test.ts` | No colour literal in `media/` outside a `var()` fallback |
| FR-017, FR-029 | `webview-safety.test.ts` | No markup-inserting API in `media/`; no remote origin in the CSP |
| Principle I | `core-purity.test.ts` | No new core module imports `vscode` |

What it cannot prove, and which scenario covers it instead:

| Gap | Covered by |
|---|---|
| Appearance in each theme | Scenario 6, step 2 |
| Layout at 320px and under zoom | Scenario 6, steps 3–4 |
| Keyboard traversal and focus visibility | Scenario 6, step 5 |
| Reduced motion | Scenario 6, step 6 |
| Screen-reader announcements | Scenario 6, step 7 |
| Zero network requests at display time | Scenario 4, step 6 |

The DOM-construction layer is not unit tested, because the test environment is
`node` and has no DOM. That is stated rather than papered over: the design keeps
logic out of that layer precisely so the untested surface stays small, and the two
gate tests cover its riskiest properties statically.
