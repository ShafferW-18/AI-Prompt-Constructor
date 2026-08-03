# Feature Specification: Editable Spec and Presentation

**Feature**: `003-editable-spec-and-presentation` | **Git branch**: `worktree-003-editable-spec-and-presentation`

**Created**: 2026-08-03

**Status**: Draft

**Input**: User description: "Retain the compiled PromptSpec in the panel so the operator can edit it and re-render with zero model calls. Make target switching honest. In the same feature, bring the webview to a native-quality visual standard, gated by measurable criteria rather than review taste."

## Context

Feature 001 established the structured intermediate representation and a pure,
deterministic renderer. Feature 002 added backends, and measurement showed the
local CLI — the project owner's daily path — has a **median compile of 43.3s**.

Today every adjustment costs a full recompile. Change one word of the role, wait
43 seconds. That is the single largest friction in daily use, and it is
unnecessary: `compilePrompt` already returns the validated specification
alongside the rendered markdown, and the renderer is already pure. The panel
receives only the rendered string and discards the structure. **The capability
to re-render for free already exists in the engine and is thrown away at the
adapter boundary.**

### A correction discovered while scoping this feature

Feature 001's documentation states that a target change can re-render with no
model call. That is true only of the **dialect** axis. The meta-prompt injects
*surface* guidance into the model request, so the surface shapes prompt
**content** at compile time, not merely form at render time — an agentic-CLI
prompt says "read `src/core/` and run the tests", a web-chat prompt says "attach
these files".

Of the 28 unordered pairs of shipped presets, only 6 share a surface.
Re-rendering across a surface boundary would produce a web-chat-shaped prompt
still instructing the model to read files from disk — precisely the failure the
meta-prompt explicitly warns against. So target switching MUST branch on
surface, and the honest behaviour across a surface change is to **mark the
output stale**, not to silently re-render it. This correction is why US2 exists
in its current form rather than as "re-render on target change".

### Why presentation is in the same feature

The current panel is theme-correct — it derives its colours from the host editor
and defines almost none of its own — but plain: a flat stack of elements, and the
compiled prompt, which is the product of the whole tool, displayed as raw
markdown source in a monospace block.

Latency makes presentation matter more than it otherwise would. A 43-second wait
reported as a bare second counter is the most-felt roughness in the tool, and the
engine already emits the stage information that would make it legible — it
currently reaches only the diagnostic log.

Presentation is bundled with editing rather than sequenced after it because **the
editing surface is the thing to be designed.** Building the editor's markup
first and laying it out second means building it twice.

The constitution has no presentation principle, and Principle VI states that
structural correctness is tested while quality is reviewed. Visual work therefore
needs measurable criteria or it cannot be gated at all. This feature supplies
them, including an automated check, so that "looks finished" becomes a property
the build can verify rather than a matter of review taste.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Edit the compiled specification and see the prompt update instantly (Priority: P1)

An operator compiles an intent, reads the result, and finds the assigned role
slightly wrong, one section redundant, and the output format missing a constraint
they care about. They edit those fields in place. The prompt re-renders
immediately, with no model request and no wait.

**Why this priority**: This is the feature. It converts a 43-second round trip
into an instant one, and it is what makes the compiled prompt a starting point
rather than a black box — something the meta-prompt's operator-notes field
already promises ("these are the knobs you can turn afterward") and which nothing
currently delivers. Every other story in this feature is worth less on its own.

**Independent Test**: Compile once through any backend, edit a field, and confirm
the rendered prompt changes while the diagnostic log records no further backend
request.

**Acceptance Scenarios**:

1. **Given** a compiled prompt is displayed, **When** the operator changes the
   role, task, objective, or tone, **Then** the rendered prompt updates and no
   model request is issued.
2. **Given** a compiled prompt is displayed, **When** the operator adds, edits,
   removes, or reorders a section or one of its directives, **Then** the rendered
   decomposition updates and renumbers accordingly.
3. **Given** an edit leaves a mandatory field empty or removes the last section,
   **When** the operator makes it, **Then** the offending field is named and the
   last valid rendering remains on screen — no partially rendered prompt is ever
   displayed.
4. **Given** edits have been made, **When** the operator copies, **Then** the
   clipboard receives the edited rendering, not the originally compiled one.
5. **Given** edits have been made, **When** the panel is hidden and revealed,
   **Then** the edits are still present.
6. **Given** edits have been made, **When** the operator triggers a recompile
   that would replace them, **Then** they are warned before the edits are
   discarded.

---

### User Story 2 - Switch target without paying for a recompile, and never be misled (Priority: P2)

An operator compiled for Claude Code and decides to paste into Codex instead.
Both are agentic CLIs, so the prompt re-renders instantly in the other dialect's
form. If they instead switch to Claude (web), the panel tells them the displayed
prompt was written for a tool that can read files and offers a recompile, rather
than showing a prompt whose instructions the new target cannot follow.

**Why this priority**: It removes a 43-second wait on the cases that are genuinely
free, and it closes a live correctness hole. Today, changing the target dropdown
after a compile leaves the previous prompt on screen captioned with the previous
target's name — the panel can display a Claude Code prompt labelled "Claude Code"
while the dropdown reads "Gemini", with nothing indicating the mismatch.

**Independent Test**: Compile for one preset; switch to a preset sharing its
surface and confirm the rendering changes with no backend request; switch to a
preset with a different surface and confirm the output is marked as not matching
the selection.

**Acceptance Scenarios**:

1. **Given** a compiled prompt, **When** the operator selects a preset with the
   same surface and a different dialect, **Then** the prompt re-renders in the
   new dialect's form with no model request.
2. **Given** a compiled prompt, **When** the operator selects a preset with an
   identical surface and dialect, **Then** the rendering is unchanged.
3. **Given** a compiled prompt, **When** the operator selects a preset with a
   different surface, **Then** the displayed prompt is marked as no longer
   matching the selection, the reason is stated in terms of the new target's
   capabilities, and the prompt is **not** silently re-rendered.
4. **Given** the displayed prompt is marked stale, **When** the operator
   recompiles, **Then** the mark clears and the status reflects the new target.
5. **Given** a compiled prompt, **When** the operator edits the intent text,
   **Then** the displayed prompt is likewise marked stale, because it no longer
   corresponds to the request that produced it.

---

### User Story 3 - Read the compiled prompt as a document, not as source (Priority: P3)

The operator reads the compiled prompt as formatted text — heading hierarchy,
numbered sections, lists — and can judge at a glance whether the decomposition is
sound. Copy still places the exact markdown on the clipboard, because that is the
artifact being pasted into another tool.

**Why this priority**: The compiled prompt is the product of this tool and is
currently presented as source in a monospace block. Reading its structure is how
the operator evaluates the one thing they are evaluating. It ranks below US1 and
US2 because it improves judgement of the output rather than the ability to act on
it.

**Independent Test**: Compile, confirm the prompt displays as formatted text with
visible structure, and confirm Copy places raw markdown on the clipboard
byte-identical to the renderer's output.

**Acceptance Scenarios**:

1. **Given** a compiled prompt, **When** it is displayed, **Then** it appears as
   formatted text with visible heading hierarchy and list structure.
2. **Given** a displayed prompt, **When** the operator copies, **Then** the
   clipboard receives the exact markdown the renderer produced, byte-identical,
   regardless of which view is on screen.
3. **Given** the operator wants to inspect what will actually be pasted, **When**
   they ask for the source, **Then** a raw view is available.
4. **Given** the prompt contains operator-facing notes, **When** it is displayed,
   **Then** those notes remain unmistakably separated from the prompt body so they
   cannot be mistaken for part of what gets pasted.
5. **Given** model-produced content that contains embedded markup or a remote
   reference, **When** it is displayed, **Then** nothing is executed and no remote
   resource is requested.

---

### User Story 4 - A slow compile that explains itself (Priority: P4)

While a compile runs, the operator sees which stage it has reached — validating,
scanning the workspace, waiting on the model, parsing, rendering — not only how
many seconds have passed. A 43-second wait becomes legible, and a stall becomes
attributable without opening a log.

**Why this priority**: Latency is the dominant cost of the owner's daily backend,
and the stage events already exist in the engine, reaching only the diagnostic
log. Surfacing them is small work against the most-felt roughness. It ranks below
US3 because it improves the wait rather than the result.

**Independent Test**: Compile and observe stage transitions, confirming they
correspond to the stages recorded in the diagnostic log for the same run.

**Acceptance Scenarios**:

1. **Given** a compile is running, **When** the operator watches the panel,
   **Then** the current stage is displayed alongside elapsed time.
2. **Given** a compile stalls, **When** the operator looks at the panel, **Then**
   the last stage reached is still visible, so the stall is attributable without
   opening the log.
3. **Given** workspace grounding is enabled, **When** a compile runs, **Then** the
   scan is distinguishable from waiting on the model — the two differ by three
   orders of magnitude in expected duration, and conflating them is what made a
   stalled compile undiagnosable before.
4. **Given** a compile completes, fails, or is cancelled, **When** it ends,
   **Then** progress reporting stops and does not linger.

---

### User Story 5 - The panel reads as part of the editor (Priority: P5)

The panel looks and behaves like native editor interface in any colour theme and
at any width the operator drags it to, is fully usable from the keyboard, and
explains itself on first open. Its visual standard is enforced by automated checks
rather than by review taste.

**Why this priority**: Presentation is what makes the tool feel finished, and it
is a prerequisite for sharing it with anyone — a listing needs something worth
screenshotting. It ranks last because the preceding stories deliver capability
while this one makes that capability presentable. It must also not regress the
theme correctness the panel already has.

**Independent Test**: Load the panel in a light, a dark, and a high-contrast
theme, at 320 CSS pixels of width and at full width; confirm layout holds, every
control is keyboard reachable, and the automated presentation checks pass.

**Acceptance Scenarios**:

1. **Given** any editor colour theme, including high contrast, **When** the panel
   is displayed, **Then** it uses the theme's own colours and introduces none of
   its own.
2. **Given** the panel is 320 CSS pixels wide, **When** it is displayed, **Then**
   every control remains usable, no content is clipped, and the page body does not
   scroll horizontally.
3. **Given** a keyboard-only operator, **When** they traverse the panel, **Then**
   every interactive control is reachable and shows a visible focus indicator.
4. **Given** the operator has requested reduced motion, **When** the panel would
   animate anything non-essential, **Then** it does not.
5. **Given** assistive technology, **When** a compile completes or fails, **Then**
   the outcome is announced without the operator hunting for what changed.
6. **Given** the panel opens with no prior compile, **When** the operator looks at
   it, **Then** it states in one line what it does and offers an example intent
   that compiles successfully without modification.
7. **Given** a change to presentation assets, **When** the automated checks run,
   **Then** a colour literal appearing anywhere other than as a fallback on a
   host-theme token fails the check.

---

### Edge Cases

- **An edit makes the specification invalid** — the last valid rendering stays on
  screen and the offending field is named. A partially rendered prompt is never
  displayed, because a structurally incomplete prompt is worse than a stale one.
- **The last section is removed** — refused with the reason. A specification
  requires at least one section with at least one directive; that rule already
  exists and applies identically to operator edits and to model output.
- **A field is emptied and then refilled** — the invalid state is transient and
  must not require recompiling to recover from.
- **A very long value is pasted into a directive** — layout absorbs it: no
  clipping, no horizontal scrolling of the page body.
- **The rendered prompt contains XML-style tags** — the anthropic dialect emits
  `<context>` delimiters as part of the prompt text. These MUST display literally
  and MUST never be interpreted as markup.
- **Model-produced content contains markup, script, or a remote reference** —
  displayed inertly. Nothing executes and no network request is made, per
  Principle V.
- **The rendered prompt contains a literal horizontal rule or a fenced code
  block** — must not be confused with the operator-notes separator, and must
  survive the round trip to the clipboard unchanged.
- **Edits are pending when a recompile completes** — the collision is surfaced
  before edits are lost. A 43-second compile silently discarding the operator's
  work is the worst outcome available here.
- **The target is switched while a compile is in flight** — the result is
  attributed to the target it was actually compiled against; the panel never
  shows a prompt captioned with a target that did not produce it.
- **The panel is hidden mid-compile and revealed afterwards** — the displayed
  state is consistent with what actually happened, including progress that
  completed while hidden.
- **The editor is at a large zoom level in a narrow panel** — layout is driven by
  relative units, so zoom behaves like reduced width rather than breaking.
- **Copy is invoked with nothing compiled** — a no-op, not an empty clipboard
  write that silently destroys the operator's previous clipboard contents.
- **A theme leaves a token undefined** — the fallback is another host token or a
  documented neutral, never an introduced brand colour.

## Requirements *(mandatory)*

### Functional Requirements

**Retaining and editing the specification**

- **FR-001**: System MUST retain the validated specification behind a displayed
  prompt for the lifetime of the panel.
- **FR-002**: Users MUST be able to edit every field of the retained
  specification: title, role, task, objective, context entries, sections and
  their directives, output medium, output structure, tone, constraints, and
  operator notes.
- **FR-003**: Users MUST be able to add, remove, and reorder entries in every
  ordered collection within the specification.
- **FR-004**: System MUST re-render the prompt from an edited specification
  without issuing any model request.
- **FR-005**: System MUST validate an edited specification by the same rules
  applied to a model-produced one, and MUST NOT display a prompt rendered from an
  invalid specification.
- **FR-006**: When an edit is invalid, System MUST name the offending field and
  retain the last valid rendering.
- **FR-007**: System MUST preserve edits across panel hide and reveal.
- **FR-008**: System MUST warn before replacing an edited specification with a
  newly compiled one.
- **FR-009**: Copy MUST place the currently displayed rendering on the clipboard,
  reflecting every edit made.

**Target changes**

- **FR-010**: When a newly selected target shares the previous target's surface,
  System MUST re-render the retained specification without a model request.
- **FR-011**: When a newly selected target has a different surface, System MUST
  mark the displayed prompt as no longer matching the selection, MUST state the
  reason in terms of the new target's capabilities, and MUST NOT re-render it
  silently.
- **FR-012**: System MUST offer a recompile from the stale state and MUST clear
  the mark when one completes.
- **FR-013**: System MUST mark the displayed prompt stale when the intent is
  edited after compilation.
- **FR-014**: The staleness rule MUST be derived from the surface and dialect
  axes, never from an enumeration of preset identities. *(Constitution
  Principle II.)*

**Presenting the prompt**

- **FR-015**: System MUST display the compiled prompt as formatted text with
  visible structure, and MUST offer a raw source view.
- **FR-016**: Copy MUST yield the exact markdown the renderer produced,
  byte-identical, regardless of which view is displayed.
- **FR-017**: System MUST display model-produced content inertly: no embedded
  markup is executed, and no remote resource is requested at any point.
  *(Constitution Principle V.)*
- **FR-018**: The operator-notes region MUST remain unmistakably separated from
  the prompt body.

**Compilation progress**

- **FR-019**: System MUST display the current compilation stage while a compile
  runs, in addition to elapsed time.
- **FR-020**: System MUST retain the last stage reached when a compile stalls,
  fails, or is cancelled.
- **FR-021**: Stage reporting MUST consume the stages the engine already emits,
  without introducing a second source of truth for what a compile is doing.

**Presentation standard**

- **FR-022**: The panel MUST derive every colour from the host editor's theme, or
  from the single declared accent hue permitted by FR-028a. Derivation via
  `color-mix()` counts: a tint mixed from a theme token tracks that theme.
- **FR-028a**: The panel MAY declare **one** accent hue of its own, and MUST
  declare it in exactly one place as a set of `--brand*` custom properties. Every
  other colour MUST reference a token. The accent MUST NOT be used to carry text
  contrast — foreground colours come from theme tokens — and MUST be suppressed
  under `forced-colors`, so a high-contrast user gets the theme's own palette
  untouched.

  *Added during implementation.* The panel as first built satisfied every
  presentation requirement and still felt like nothing had changed, because
  `contracts/presentation.contract.md` had narrowed "visually pleasing" to
  "indistinguishable from the editor". A single declared accent buys a visual
  identity while keeping the property that actually matters: nothing breaks in a
  theme nobody enumerated. Zero invented colours was never the goal — colours
  scattered through the stylesheet were.
- **FR-023**: The panel MUST remain fully usable at 320 CSS pixels of width.
- **FR-024**: Every interactive control MUST be reachable by keyboard and MUST
  show a visible focus indicator.
- **FR-025**: System MUST suppress non-essential motion when the operator has
  requested reduced motion.
- **FR-026**: Compile completion and failure MUST be announced to assistive
  technology.
- **FR-027**: The panel MUST present a first-run state that states what it does
  and offers a working example intent.
- **FR-028**: The presentation standard MUST be enforced by an automated check
  that fails when a colour literal appears anywhere in the panel's presentation
  assets, **including as a fallback on a host-theme token**. A fallback chain MUST
  terminate in another host token or in a keyword that carries no colour of its
  own. *(Extends Principle VI's "structure is tested, not reviewed" to
  presentation.)*

  *Amended during implementation.* This requirement originally exempted `var()`
  fallbacks, which contradicted both SC-008 ("zero colours originate from the
  panel" — a hardcoded fallback is such a colour) and the edge case below ("never
  an introduced brand colour"). The contradiction was found when the gate passed
  against a stylesheet the plan predicted it would fail. Resolved toward the
  stricter reading because two statements outvoted one and because the strict rule
  is achievable: `currentColor` and `transparent` terminate any chain without
  introducing a colour.
- **FR-029**: Displaying the panel MUST NOT require any network request.
  *(Constitution Principle V.)*

### Key Entities

- **Retained Specification** — the validated specification behind the displayed
  prompt. Editable, re-renderable, and the source of truth; the rendered markdown
  is derived from it and never edited directly.
- **Staleness** — whether the displayed prompt still corresponds to the current
  intent and target selection. Derived from those inputs, never stored as a user
  choice.
- **Compilation Stage** — the phase a running compile has reached. Already
  emitted by the engine; newly surfaced to the operator.
- **Presentation Token** — a colour, spacing, or type value taken from the host
  theme rather than defined by the panel.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Editing any field and seeing the prompt update completes in under
  1 second and issues zero model requests, verifiable by the absence of a backend
  request in the diagnostic log.
- **SC-002**: Every adjustment expressible as a specification edit is achievable
  without a recompile, replacing a 43.3s median round trip (feature 002, SC-003)
  with an interactive one.
- **SC-003**: Across the 28 unordered pairs of shipped target presets, the 6 that
  share a surface re-render with zero model requests, and the 22 that cross a
  surface are marked stale rather than silently re-rendered. Zero pairs produce a
  displayed prompt whose content contradicts the selected target's capabilities.
- **SC-004**: 100% of invalid edits name the offending field, and zero invalid
  edits result in a displayed prompt.
- **SC-005**: A running compile is attributable to a specific stage at all times,
  and a stalled compile is attributable without opening the diagnostic log.
- **SC-006**: The panel is fully usable at 320 CSS pixels of width and in light,
  dark, and high-contrast themes, with zero clipped controls and zero horizontal
  scrolling of the page body.
- **SC-007**: 100% of interactive controls are keyboard reachable with a visible
  focus indicator.
- **SC-008**: Every colour in the panel traces to a host-theme token, except one
  declared accent hue confined to `--brand*` declarations, enforced by an automated
  check that fails the quality gate. Zero colour literals appear anywhere else, and
  the accent is inert under `forced-colors`.
- **SC-009**: Zero network requests are made to display the panel or any compiled
  prompt.
- **SC-010**: The first-run state names the primary action and supplies an example
  intent that compiles successfully without modification.
- **SC-011**: Rendered dialect output is byte-identical to feature 001's for the
  same specification and target, verifying that this feature changes presentation
  and editability without changing what the renderer emits.

## Assumptions

- **The specification is the artifact being edited, not the rendered text.**
  Editing rendered markdown directly is out of scope: it would discard the
  structure that makes re-rendering and re-targeting possible, which is the entire
  basis of Principle III.
- **Editing is field-level, with a raw escape hatch.** The primary surface is
  structured fields. A raw view of the underlying specification may be offered for
  bulk changes, but the panel is not primarily a text editor for a data format.
- **Nothing is persisted beyond the panel's lifetime.** Saving and reusing
  specifications is feature 004. This feature holds a specification in memory
  only, so Principle V's "nothing is persisted" continues to hold unchanged.
- **Re-rendering is free because rendering is already pure**, a property asserted
  by existing tests. This feature adds no rendering rules and changes no dialect's
  output — SC-011 exists to prove that.
- **Presentation means native, not branded.** Success is indistinguishability from
  editor interface, not a distinctive appearance. A panel with its own palette
  would look broken in themes this project cannot enumerate, which is why FR-022
  and FR-028 are stated as prohibitions rather than aspirations.
- **Markdown display fidelity is bounded by the renderer's own vocabulary** —
  headings, bullets, numbered lists, bold, code spans, horizontal rules, and
  literal tag lines. Content outside that vocabulary must display safely and
  legibly, not necessarily beautifully. Full CommonMark support is not a
  requirement.
- **No constitution amendment is proposed.** Presentation is made gateable by
  FR-028 and SC-008 within this feature, and Principle VI's existing "structure is
  tested" framing accommodates that. Adding a presentation principle remains
  available later if the standard needs to bind features beyond this one.
- **Icon artwork and listing screenshots are out of scope.** They belong with
  distribution. This feature makes the panel worth screenshotting; it does not
  produce the assets.
- **Stage vocabulary is the engine's existing set.** Renaming stages, adding new
  ones, or reporting sub-stage progress within the model call is not part of this
  feature.
- **Verifying themes and widths requires a GUI session**, as with feature 002's
  remaining validation tasks. Automated checks cover colour discipline and
  structure; human verification covers appearance.
