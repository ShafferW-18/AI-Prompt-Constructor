# Phase 0 Research: Editable Spec and Presentation

**Feature**: `003-editable-spec-and-presentation` | **Date**: 2026-08-03

All Technical Context fields in [plan.md](./plan.md) are resolved; no
`NEEDS CLARIFICATION` markers remain. Findings marked **verified** were checked
against the repository or the installed toolchain before this document was
written. One item is marked **unverified** and says so.

---

## D1. The host renders and validates; the webview is a view

**Decision**: The validated specification lives in the extension host. The webview
posts edits, the host applies them, revalidates, re-renders, and posts back both
the exact markdown and its parsed display blocks. No rendering or validation logic
exists in `media/`.

**Verified**: `esbuild.js` declares a single entry point,
`src/extension/extension.ts`. `media/` is loaded by webview URI and is never
bundled. `vitest.config.mts` sets `environment: 'node'`.

**Rationale**: This is forced by the build, not chosen for elegance. `panel.js`
has no module loader, so it cannot import `renderPrompt` or `parsePromptSpec`.
The only alternatives are to reimplement them in the webview or to add a second
bundle target.

Reimplementing validation would create exactly the duplicated source of truth
Principle III forbids, and would put it in the single layer the test suite cannot
execute. Adding a webview bundle is technically clean but buys nothing: the
round trip it would eliminate costs tens of milliseconds against a 1-second
budget, and it would move logic *out* of the layer where it is testable.

The cost is one `postMessage` round trip per edit, which D12 handles.

**Alternatives considered**:
- *Second esbuild entry point for the webview* — would let the webview import the
  core directly. Rejected: it relocates testable logic into an untestable
  environment to save latency that is already three orders of magnitude inside
  budget, and it doubles the build surface.
- *Spec mirrored in both host and webview* — two copies drift, and the copy the
  operator edits would be the unvalidated one.

---

## D2. Reuse `parsePromptSpec` at the webview boundary, and carry the field structurally

**Decision**: An edited specification arriving from the webview is validated by
`parsePromptSpec`, the same function that validates model output. `CompileError`
gains an optional `field` property so the offending path arrives as data, not only
inside prose. `parsePromptSpec` gains an optional subject so the message can say
"this edit" rather than "the model returned".

**Verified**: `parsePromptSpec` already validates an untrusted `unknown`, already
enforces the non-empty rules FR-005 needs (title, role, task, objective;
at least one section; at least one directive per section), and already names the
offending field in its message. `CompileError` already carries one optional
structured field (`remedy`), added by feature 002, so this follows precedent
rather than setting one.

**Rationale**: FR-005 requires operator edits to be held to the same rules as
model output. The cheapest way to guarantee "the same rules" is for it to be the
same function — any other approach lets the two rule sets drift silently, and the
drift would surface as an edit the panel accepts but a re-compiled spec rejects.

The structured `field` exists because FR-006 requires naming the offending field
and the good version of that is highlighting the input the operator just broke.
Recovering a field path by parsing it back out of an English sentence would be
string surgery on our own error message.

The subject parameter defaults to the current wording, so no existing call site
changes and no existing test moves.

**Alternatives considered**:
- *A separate validator for edits* — rejected; two rule sets, guaranteed drift.
- *Re-frame the message at the extension boundary by string manipulation* —
  fragile, and it still leaves the field path unavailable as data.
- *Validate optimistically in the webview for responsiveness* — a third rule set,
  in the untested layer, contradicting Principle III.

---

## D3. Freshness is derived from the axes, in three outcomes

**Decision**: A pure core function compares what a prompt was compiled against
with what is currently selected, and returns one of three outcomes:

| Outcome | Condition | Behaviour |
|---|---|---|
| `current` | same intent, same surface, same dialect | nothing to do |
| `rerender` | same intent, same surface, **different dialect** | re-render, no model request |
| `stale` | different intent, **or** different surface | mark, offer recompile, do not re-render |

**Verified**: computed from the shipped preset table rather than estimated. Of 28
unordered pairs of the 8 presets, 6 share a surface — 5 differing in dialect and
1 identical — and 22 cross a surface.

**Rationale**: This is the correction that reshaped the feature. `buildUserMessage`
injects `surfaceProfile().guidance` into the model request, so the surface
determines what the compiled prompt *says*: an agentic-CLI prompt instructs the
model to read paths and run tests, a web-chat prompt states which files the human
must attach. Only the dialect is resolved at render time, by `dialectProfile()`.

So re-rendering across a surface boundary would emit a prompt in the new
dialect's form whose content still assumes the old tool's capabilities — a
web-chat prompt telling the model to read `src/core/`. `META_PROMPT_SYSTEM` names
that exact failure as broken. Refusing to re-render is therefore the correct
behaviour, not a limitation.

Returning three outcomes rather than a boolean matters: `rerender` and `current`
are both "not stale" but only one requires work, and collapsing them would either
re-render needlessly or leave the identical-target case looking like a change.

The function takes `Surface` and `Dialect` values and never a preset id, which is
what makes FR-014 mechanically true. A test enumerating all 28 pairs asserts the
partition directly, which is SC-003.

**Alternatives considered**:
- *Re-render on every target change* — the naive reading of feature 001's
  documentation, and wrong for 22 of 28 pairs.
- *Recompile on every target change* — always correct, and throws away the free
  case, which is the point of the feature.
- *Boolean staleness* — cannot express "free re-render available".

---

## D4. Display our own markdown by parsing it into blocks; add no library

**Decision**: A pure core function parses the rendered markdown into a small
block model — headings, paragraphs, bullet lists, numbered lists, rules — with
inline spans for plain text, strong text, and code spans. The webview turns blocks
into DOM nodes. No markdown dependency is added.

**Rationale**: The markdown to display is not arbitrary; it is whatever
`render.ts` emits, which is a closed vocabulary this project controls: `#`/`##`/`###`
headings, `- ` bullets, `1. ` numbered items, `**strong**`, `---` rules, and
literal tag lines. A parser for that is small, and putting it in the core makes it
unit-testable — which a library configured inside `panel.js` would never be, given
the node test environment.

Parsing the rendered markdown, rather than building a display model directly from
the specification, is deliberate. Copy must yield exactly what the renderer
produced (FR-016), and deriving display and clipboard content from a single string
makes them incapable of disagreeing. Two independent renderers from the
specification would need the dialect branch duplicated and could drift.

Because the parser's only input is our own renderer's output, drift is testable in
both directions: a fixture test asserts every construct `render.ts` emits is
understood, and a round-trip test asserts no text content is lost.

**Known limitation, stated rather than hidden**: the parser is line-oriented and
cannot tell a `#` that `render.ts` emitted from a `#` a model wrote inside a field
value. A role of `# Boss` would display as a heading. The consequence is
cosmetic only — never a security issue, because D5 makes all text inert, and never
a fidelity issue, because Copy uses the source string. The alternative, escaping
model text at render time, would change `renderPrompt`'s output and breach SC-011.

**Alternatives considered**:
- *`marked` or `markdown-it`* — correct and general, adds a dependency to a tool
  that reads proprietary source, needs configuring for inert output, and lands in
  the untestable layer. Feature 002 rejected `tree-kill` on the same reasoning.
- *Display as preformatted text with better typography* — cheapest, and fails
  FR-015 and US3 scenario 1, which require visible heading and list structure.
- *Build display blocks from the specification in parallel with the markdown* —
  no parser needed, but two render paths that must agree, with the dialect branch
  duplicated in both.

---

## D5. Inert by construction, then gated by a test

**Decision**: The webview builds DOM with `document.createElement` and assigns
text exclusively via `textContent`. `innerHTML`, `outerHTML`,
`insertAdjacentHTML`, `document.write`, `eval`, and `new Function` appear nowhere
in `media/`. A test asserts this, and additionally asserts the CSP references no
remote origin.

**Rationale**: FR-017 and Principle V require model-authored content to be
displayed without executing markup or fetching anything. The compiled prompt is
model output that may contain arbitrary text, and the anthropic dialect
legitimately contains `<context>` tags that must appear literally.

Setting `textContent` makes both properties structural rather than careful:
assigned text becomes a text node, so `<context>` renders as the five characters
it is, and no markup can execute because none is ever parsed. There is no escaping
step to get wrong, because there is no HTML parsing to escape for.

The test exists because this is a rule that review enforces poorly — one
`innerHTML` added later for convenience would silently reopen the surface. That is
the same argument `no-credential-access.test.ts` makes for its clause, and it is
the reason this project prefers gates to agreements.

Asserting the CSP references only `'none'`, nonces, and the webview's own source
extends the same treatment to FR-029: a remote font or image origin added later
fails the build rather than passing review.

**Alternatives considered**:
- *Sanitize HTML before insertion* — a sanitizer is a dependency and a class of
  bug; not parsing markup at all has neither.
- *Rely on the CSP alone* — the CSP blocks remote loads and inline script, which
  is most of the risk, but it does not stop injected markup from restructuring the
  panel. Defence in depth is cheaper than reasoning about what the CSP misses.

---

## D6. Expose render parts rather than detecting the notes separator

**Decision**: `render.ts` gains a function returning the prompt body and the
operator notes as separate strings. `renderPrompt` becomes a thin join over it and
its output does not change by a byte.

**Rationale**: FR-018 requires the operator-notes region to stay unmistakably
separated from the prompt body, which the display layer can only honour if it
knows where the boundary is. Finding it by scanning the rendered text for a `---`
line would be inference about our own output, and it would misfire on a model that
wrote a rule inside a field.

Returning the parts makes the boundary structural. It also makes SC-011 true by
construction — the body and notes are the same strings joined the same way — with
the fixture test confirming rather than establishing it.

**Alternatives considered**:
- *Scan for the last `---`* — works today, fragile, and encodes an assumption
  about content the model controls.
- *Have the display layer re-derive notes from the specification* — the notes are
  already in the spec, but their rendered form is the renderer's business and
  duplicating it invites divergence.

---

## D7. Progress covers the host's phases too, not only the engine's

**Decision**: The webview's progress vocabulary is the engine's `CompileStage`
union plus the two phases the host performs before calling `compilePrompt`:
resolving a backend and scanning the workspace. A pure core function maps each to
an operator-facing label, and a test asserts the mapping is exhaustive over the
union.

**Verified**: `panel.ts` calls `resolveProvider` and `collectRepoContext` before
`compilePrompt`, so neither is visible to `onStage`. `compilePrompt` emits
`validating-intent`, `building-request`, `awaiting-model`, `parsing-response`, and
`rendering`.

**Rationale**: US4 scenario 3 requires the workspace scan to be distinguishable
from waiting on the model, and the two differ by roughly three orders of magnitude
— a scan measured at ~25ms for 1,500 files against a 43.3s median model call.
Conflating them is what made a stalled compile undiagnosable before the staged log
existed.

This does not breach FR-021's prohibition on a second source of truth. The host
phases are work the host genuinely does and the engine genuinely cannot see;
inventing sub-stages *inside* the model call would be the violation, and is not
proposed. The engine's stages are consumed as emitted, never re-derived.

The exhaustiveness test is the anti-drift mechanism: adding a `CompileStage` later
without giving it a label fails the build instead of displaying a raw identifier.

**Alternatives considered**:
- *Only surface the engine's stages* — leaves the scan invisible, failing US4
  scenario 3, and attributes scan time to "waiting on the model".
- *Move the scan inside `compilePrompt`* — would unify the vocabulary and would
  drag workspace collection into the core, which needs a host to supply it.

---

## D8. Reorder with buttons, not drag-and-drop

**Decision**: Ordered collections are reordered by move-up and move-down controls.
Drag-and-drop is not implemented.

**Rationale**: FR-024 requires every interactive control to be keyboard reachable.
Drag-and-drop has no keyboard equivalent unless one is built alongside it, so
shipping drag first means shipping the accessible path second — or never. Buttons
are the accessible primitive, are trivially operable by pointer as well, and need
no pointer-event state machine.

**Alternatives considered**:
- *Drag-and-drop with keyboard alternatives* — better at wide widths, roughly
  triples the interaction surface, and the surface it adds is in the untestable
  layer. Available later; not the first version.
- *Edit order in the JSON escape hatch only* — technically sufficient, and makes
  the commonest structural edit the one that requires leaving the UI.

---

## D9. Colour discipline as a build gate, and what it will break

**Decision**: A test scans `media/` for colour literals — hex, `rgb()`, `rgba()`,
`hsl()`, `hsla()`, and common named colours — and fails on any occurrence that is
not the fallback argument of a `var(--vscode-…)` reference. Keywords carrying no
colour of their own (`transparent`, `currentColor`, `inherit`) are permitted.

**Verified**: the current stylesheet uses 27 distinct `--vscode-*` tokens and
contains 5 colour literals, all of them `var()` fallbacks, at
`media/panel.css:118,119,123,124,167`.

**Rationale**: FR-028 and SC-008 exist because presentation is otherwise
ungateable, and Principle VI's "structure is tested, quality is reviewed" leaves
colour discipline on the wrong side of that line. A panel that introduces its own
palette looks broken in themes this project cannot enumerate, and that failure is
invisible to whoever is developing in a single theme.

**This gate is expected to fail on the existing stylesheet, and correcting it is
in scope.** Four of the five literals are a hardcoded red and blue used as
validation-colour fallbacks. Under the spec's edge case — "the fallback is another
host token or a documented neutral, never an introduced brand colour" — those
should chain to another theme token before giving up. The gate flagging existing
code on its first run is the gate working.

**Honest limit**: the named-colour list cannot be exhaustive without enumerating
all 148 CSS colour keywords, which would be noise. It covers the ones a developer
actually reaches for. A test that catches the realistic mistake is worth more than
one deferred until it can catch every conceivable one.

**Alternatives considered**:
- *Review discipline* — the status quo, and the reason the four literals are
  already there.
- *A CSS linter such as stylelint* — a dependency and a second configuration
  language to express one rule that is fifteen lines of `vitest`.

---

## D10. One column by default, two at a breakpoint

**Decision**: The panel is a single column of stacked zones — intent and controls,
then output, then the specification editor as a disclosure. At a wider breakpoint
the editor and the output sit side by side. Sizing uses relative units throughout.

**Rationale**: FR-023 requires full usability at 320 CSS pixels, which forbids
side-by-side as the baseline. But editing is much better when the prompt updates
in view, so the wide case should not be constrained by the narrow one. A media
query gives both from one markup tree.

Relative units also make FR-023 hold under editor zoom, which behaves like reduced
width rather than as a separate case needing its own handling.

**Unverified, to confirm during implementation**: VS Code is understood to set a
theme-kind class on the webview's `body` element, which would give the
high-contrast case a hook beyond the individual colour tokens. This is recalled,
not checked, and the constitution requires external API surfaces to be verified
against current documentation rather than memory. The design does not depend on
it — token-derived colour satisfies FR-022 on its own — so if it does not exist,
nothing needs rework.

**Alternatives considered**:
- *Two columns always* — unusable in the narrow panel the feature must support.
- *One column always* — simplest, and wastes the wide case, where editing with
  the result in view is the whole point.

---

## D11. Warn about colliding edits with a native modal, and only when dirty

**Decision**: Track whether the retained specification has been edited. If it has,
a recompile prompts for confirmation through the editor's own modal dialog before
the specification is replaced. If it has not, recompiling proceeds silently.

**Rationale**: FR-008 requires a warning before edits are replaced. A 43.3s
compile silently discarding hand-made edits is the worst outcome available in this
feature, and it is the sort of loss that makes someone stop trusting a tool.

A host modal rather than an in-panel confirmation because it is unmissable, it is
already accessible, and it needs no new webview state machine. Gating on a dirty
flag matters as much as the dialog: warning on every recompile would train the
operator to dismiss it, which is worse than not warning.

**Alternatives considered**:
- *Always warn* — becomes noise, and noise gets clicked through.
- *Keep both specifications and let the operator choose* — a better feature and a
  larger one; it is closer to feature 004's territory than this one's.
- *Silently discard* — what happens today, and what FR-008 exists to stop.

---

## D12. Debounce keystrokes; apply structural edits immediately

**Decision**: Text-field edits are debounced before being posted to the host.
Structural edits — add, remove, reorder — are posted immediately.

**Rationale**: SC-001's budget is 1 second, and the work behind an edit is a
`postMessage` plus pure string building, so the constraint is not latency but
message volume: one round trip per keystroke would be wasteful for no gain the
operator can perceive. Structural edits are discrete and low-frequency, and
delaying them would make a button press feel unresponsive, which is the opposite
trade.

**Alternatives considered**:
- *Re-render on every keystroke* — simplest, and posts a message per character.
- *Re-render only on blur* — cheapest, and loses the live feedback that makes
  editing worth doing in the panel rather than in a text file.

---

## D13. Hand-write the editor's fields; do not generate them from the schema

**Decision**: The specification editor's markup is written for the nine known
fields rather than generated from `PROMPT_SPEC_JSON_SCHEMA`.

**Rationale**: Generation would be clever and would save nothing. The
specification has nine fields of four distinct shapes, and each shape wants
different affordances — a role is a paragraph, a directive is a line in an ordered
list, a tone is a short phrase. A generator would need per-field configuration to
express that, at which point the configuration is longer than the markup.

Schema-driven generation earns its keep when the schema changes often or is
supplied by someone else. This one is fixed by Principle III and changes when the
constitution does.

**Alternatives considered**:
- *Generate from the JSON Schema* — one code path, uniformly mediocre affordances,
  plus a configuration layer to fix them.

---

## D14. The webview posts a whole candidate specification, not a delta

**Decision**: On any edit, the webview posts the entire candidate specification.
The host validates it with `parsePromptSpec` and re-renders. There is no delta
protocol, no operation vocabulary, and no module that applies edits to a
specification.

**Rationale**: Discovered while designing Phase 1, and it removed a module the
plan originally listed. A delta protocol would need an operation type per shape —
set a scalar, insert into an array, remove at an index, swap two indices, and the
nested cases for directives inside sections — and every one of those would need
its own validation of the path it names. All of that exists to avoid sending a
few kilobytes of JSON that the host is going to revalidate in full anyway.

Whole-candidate replacement collapses it: `parsePromptSpec` already takes an
untrusted `unknown` and checks the whole object, which is exactly the operation
required. Add, remove, and reorder become array manipulation on the webview's own
draft — plain JavaScript on plain arrays — and the host never needs to know which
edit occurred, only whether the result is valid.

It is also more robust in the case that matters. The draft the operator is typing
into passes through invalid intermediate states, and with whole-candidate
replacement an invalid draft is simply a candidate that fails validation, leaving
the last valid rendering on screen. A delta protocol would have to decide what a
partially applied edit means.

**Consequence for the plan**: `src/core/specEdit.ts` and `test/specEdit.test.ts`
were removed from the Project Structure after this decision, dropping the feature
from four new core modules to three. Recorded here rather than silently deleted,
because a reader comparing the plan against the earlier commit should be able to
see why.

**Alternatives considered**:
- *A delta protocol* — smaller messages, an operation vocabulary to design, and
  per-operation path validation. Optimizes the dimension that was never
  constrained.
- *Host holds the draft and the webview posts keystrokes* — makes the host
  responsible for form state, which is the one thing the webview is genuinely
  better at.

---

## D15. Panel state is a pure reducer in the core; the adapter performs effects

**Decision**: The panel's state and protocol logic move into a pure core module: a
function of `(inbound message, current state)` returning `(new state, outbound
messages, effects)`. `src/extension/panel.ts` becomes thin glue that owns the
`vscode` calls — clipboard, modal dialog, document opening — and nothing else.

**Verified**: `vitest.config.mts` includes only `test/**/*.test.ts` and runs in a
node environment. `src/extension/**` imports `vscode`, which does not exist there,
so **no logic placed in `panel.ts` can be unit tested at all** — which is why the
existing 335-line adapter has no test file.

**Rationale**: This feature adds substantially more state to the panel than it has
today: a retained specification, the specification as compiled, the target compiled
against versus rendered for, and a validity history so the last good rendering
survives a bad edit. Left in `panel.ts`, all of it would be permanently untestable,
and Principle VI names schema validation and target resolution as things that must
be unit testable.

Splitting on the effect boundary makes the interesting half testable and leaves the
untestable half trivial. It also gives the protocol contract's "Test doubles"
section something real to stand on: the suite drives the reducer with plain
objects, including hostile `editSpec` payloads a real webview would never send.

Effects are returned as data rather than performed, so "warn before replacing
edited work" (FR-008) is a `confirm-replace` value the test can assert on and the
adapter turns into a modal. A reducer that called `showWarningMessage` directly
would drag `vscode` back into the core and fail Principle I.

**Consequence for the plan**: adds `src/core/panelState.ts` and
`test/panelState.test.ts`, and reduces `src/extension/panel.ts` to an adapter.
Recorded here rather than appearing unexplained in `tasks.md`.

**Alternatives considered**:
- *Leave the logic in `panel.ts`* — the status quo, and it would make the largest
  new body of logic in the feature untestable, against Principle VI.
- *Test `panel.ts` with a mocked `vscode` module* — possible via aliasing, and it
  buys the ability to test glue while leaving the logic entangled with it. The
  split is better value and needs no test infrastructure.
- *Put the reducer in `src/extension/`* — no `vscode` import needed there in
  principle, but it would sit in the directory the suite excludes by convention,
  and a future MCP or CLI adapter could not reuse it.

---

## Resolved unknowns summary

| Field | Resolution | Source |
|---|---|---|
| Where rendering happens | extension host; webview is a view | D1, **verified** |
| Edit validation | `parsePromptSpec` reused; field carried as data | D2, **verified** |
| Staleness | three outcomes from surface/dialect + intent | D3, **verified** |
| Markdown display | parse own output into blocks; no dependency | D4 |
| Injection surface | `textContent` only; gated by test | D5 |
| Notes boundary | render exposes parts; output unchanged | D6 |
| Progress vocabulary | engine stages plus two host phases | D7, **verified** |
| Reordering | move up/down buttons; no drag | D8 |
| Colour discipline | build gate; existing fallbacks corrected | D9, **verified** |
| Layout | one column, two at a breakpoint | D10, one item **unverified** |
| Edit collision | native modal, only when dirty | D11 |
| Edit cadence | debounce text, apply structure immediately | D12 |
| Editor markup | hand-written, not generated | D13 |
| Edit protocol | whole candidate spec, no delta | D14 |
| Panel state | pure reducer in core; adapter does effects | D15, **verified** |
