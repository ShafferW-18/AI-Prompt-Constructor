# Implementation Plan: Editable Spec and Presentation

**Feature**: `003-editable-spec-and-presentation` | **Git branch**: `worktree-003-editable-spec-and-presentation` | **Date**: 2026-08-03 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/003-editable-spec-and-presentation/spec.md`

## Summary

Retain the validated specification in the panel, let the operator edit every
field of it, and re-render to markdown with no model request. Derive staleness
from the surface and dialect axes so a target change is either free or honestly
marked. Present the result as a document rather than as source, report which
stage a running compile has reached, and hold the panel to a visual standard that
a test can fail.

The architectural bet is that this needs **no new engine concepts**. `renderPrompt`
is already pure, `parsePromptSpec` already validates an untrusted object and names
the offending field, and `compilePrompt` already returns the specification and
emits stage events. Every capability this feature needs exists; what is missing is
that the adapter throws three of them away. If this feature required a new
abstraction in the compiler, that would be evidence the compiler was wrong — it
does not.

Two decisions carry the real risk, and neither is about editing. The first is
**where the rendering boundary sits**: the webview cannot import from `src/core/`
because it is loaded by URI and never bundled, so the host must remain the only
thing that renders and validates. The second is **displaying model-authored text
inertly**, which is a Principle V obligation rather than a formatting nicety.

## Technical Context

**Language/Version**: TypeScript 5.9.3, Node 20 target (extension host runtime).
`media/panel.js` remains plain browser JavaScript outside `tsc`'s coverage — a
pre-existing weakness this feature deliberately works around rather than fixes,
by keeping logic out of it.

**Primary Dependencies**: **none added.** No markdown library, no icon font, no
UI framework. The markdown subset to display is closed and small — it is
whatever `render.ts` emits — so a pure block parser in the core costs less than a
dependency and is unit-testable, whereas a library would need configuring for
inert output and would still not be testable in a node environment.

**Storage**: none. The specification is held in memory for the panel's lifetime.
Nothing new is persisted, so Principle V's "nothing is persisted" holds unchanged.
Reuse across sessions is feature 004.

**Testing**: `vitest`, `environment: 'node'`. Consequential: **there is no DOM in
the test environment**, so any DOM-producing code is unverifiable by the suite.
That single fact drives the layering below — all logic moves into pure core
functions, and what remains in the webview is mechanical enough that a static
scan is adequate coverage.

**Target Platform**: VS Code ^1.95.0 webview, under the existing strict CSP
(`default-src 'none'`, nonce-gated script, no remote origin permitted).

**Performance Goals**: an edit-to-rendered-prompt round trip under 1s (SC-001);
in practice a `postMessage` plus pure string building, so tens of milliseconds.
Keystroke edits are debounced; structural edits apply immediately. No compile
latency changes — this feature removes compiles rather than accelerating them.

**Constraints**: no network request to display anything (Principle V, FR-029). No
`innerHTML` or equivalent anywhere in `media/` (FR-017). Every specification
crossing the webview boundary is revalidated (Principle III, FR-005). Staleness
derives from surface and dialect, never from a preset id (Principle II, FR-014).
Rendered dialect output must stay byte-identical (SC-011).

**Scale/Scope**: 4 new core modules, 3 modified core modules, 1 extension module
reduced to an adapter, `media/` substantially rewritten, 6 new test files of which
2 are build gates.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

Evaluated against **constitution v1.1.0**. This feature proposes no amendment;
see the spec's Assumptions for why, and FR-028 for how presentation is made
gateable without one.

| # | Principle | Gate | Pre-Phase-0 | Post-Phase-1 |
|---|-----------|------|:---:|:---:|
| I | Portable Core (NON-NEGOTIABLE) | Staleness, display blocks, render parts, and stage labels are pure and host-free. No `src/core/**` file imports `vscode`. Enforced by `core-purity.test.ts`. | PASS | PASS |
| II | Tool-Agnostic by Construction | Staleness is computed from `Surface` and `Dialect`. No preset id appears in any branch. A test enumerates all 28 preset pairs and asserts the partition. | PASS | PASS |
| III | Structured IR | **Extended, not weakened.** The webview becomes a new boundary that untrusted specifications cross, and `parsePromptSpec` is reused verbatim to guard it. Rendering stays a separate pure step. | PASS | PASS |
| IV | Zero-Config First Run | Untouched. No credential surface changes; no new setting is required to use the feature. | PASS | PASS |
| V | Local and Private | Display is inert: no remote resource is requested, no markup is executed, no CSP origin is added. Gated by `webview-safety.test.ts`. Nothing is persisted. | PASS | PASS |
| VI | Testable Core | All new logic is pure and unit-tested. The untestable remainder — DOM construction — is minimized and covered by a static scan rather than pretended to be tested. | PASS | PASS |

**Pre-Phase-0 result**: PASS, 6 of 6. **Complexity Tracking is empty.**

**Post-Phase-1 re-evaluation**: PASS, 6 of 6. Three decisions were checked
against the gates rather than assumed to clear them:

- **Principle I, and whether a markdown parser belongs in the core.** It does. It
  is pure data transformation with no host dependency, it is needed by any
  adapter that wants to display a prompt rather than dump it, and — decisively —
  the test environment has no DOM, so the core is the *only* place this logic can
  be verified at all. Putting it in `media/panel.js` would make it permanently
  untested.
- **Principle VI, honestly applied.** This feature adds code that the suite
  cannot execute: DOM construction and CSS. Rather than claim coverage, the
  design pushes every decision out of that layer and gates what remains
  statically — `webview-safety.test.ts` for the injection surface,
  `presentation.test.ts` for colour discipline. The residue that neither covers
  is appearance, which the spec's Assumptions state requires a human.
- **Principle V, and the temptation of an icon font.** Codicons would improve the
  callouts and would require adding `font-src` to the CSP plus shipping a font
  file. Rejected for this feature: it trades a Principle V surface for
  decoration, and text labels with theme-derived styling meet the requirement.
  Declining it keeps FR-029 true by construction rather than by review.

## Project Structure

### Documentation (this feature)

```text
specs/003-editable-spec-and-presentation/
├── plan.md              # This file
├── research.md          # Phase 0 output
├── data-model.md        # Phase 1 output
├── quickstart.md        # Phase 1 output
├── contracts/
│   ├── panel-protocol.contract.md   # host ↔ webview messages
│   └── presentation.contract.md     # the visual standard, as obligations
├── checklists/
│   └── requirements.md
└── tasks.md             # Phase 2 output (/speckit-tasks — not created here)
```

### Source Code (repository root)

```text
src/
├── core/
│   ├── panelState.ts          # NEW  pure reducer: (msg, state) -> state, out, fx
│   ├── staleness.ts           # NEW  freshness from surface/dialect + intent
│   ├── display.ts             # NEW  rendered markdown -> display blocks
│   ├── stageLabel.ts          # NEW  panel stage -> operator-facing label
│   ├── render.ts              # MOD  expose body/notes parts; output unchanged
│   ├── schema.ts              # MOD  carry the offending field structurally
│   └── providers/types.ts     # MOD  CompileError gains an optional `field`
│
├── extension/
│   ├── panel.ts               # MOD  reduced to an adapter: vscode effects only
│   └── log.ts                 # unchanged
│
media/
├── panel.css                  # MOD  layout zones, 320px, focus, motion
└── panel.js                   # MOD  spec editor, block rendering, progress

test/
├── panelState.test.ts         # NEW  protocol, incl. hostile editSpec payloads
├── staleness.test.ts          # NEW  all 28 preset pairs; SC-003 directly
├── display.test.ts            # NEW  block parsing, inert text, round trip
├── stageLabel.test.ts         # NEW  exhaustive over the panel stage union
├── webview-safety.test.ts     # NEW  build gate: no innerHTML, no remote CSP
├── presentation.test.ts       # NEW  build gate: FR-028 colour discipline
├── render.test.ts             # MOD  parts compose to identical output (SC-011)
├── schema.test.ts             # MOD  field path carried; subject override
└── helpers/fixtures.ts        # MOD  a spec exercising every display construct
```

**Structure Decision**: The rendering boundary stays in the extension host, and
the webview is a view with no logic worth testing.

This is forced rather than chosen. `esbuild` has a single entry point,
`src/extension/extension.ts`; `media/` is loaded by URI and never bundled, so
`panel.js` cannot import `renderPrompt` or `parsePromptSpec`. Reimplementing
either in the webview would create a second source of truth for validation —
precisely what Principle III forbids — and would place it in the one layer the
test suite cannot execute. So the webview posts edits, the host validates and
renders, and the host posts back both the exact markdown and its parsed display
blocks. Copy uses the markdown string, which is why it stays byte-identical to
the renderer's output (FR-016).

`render.ts` gains a parts-returning function and `renderPrompt` becomes a thin
join over it. This replaces the alternative — detecting the operator-notes
boundary by scanning the rendered text for a `---` line — with a structural
answer, and it keeps SC-011 true by construction rather than by test alone.

The two gate tests follow the precedent set by `core-purity.test.ts` and
`no-credential-access.test.ts`: where a rule matters and review is the only thing
enforcing it, make it a build failure. `presentation.test.ts` is the one that
makes FR-028 real, and it is expected to **fail on the existing stylesheet**,
which currently falls back to literal reds and blues for validation colours. That
is the gate working, and correcting those fallbacks is in scope.

## Complexity Tracking

> **Fill ONLY if Constitution Check has violations that must be justified**

No violations. The Constitution Check passes 6 of 6 at both gates against
v1.1.0, so no complexity justifications are required.

The nearest thing to a violation is what this feature *declines* to do: it adds
code to `media/` that the test suite cannot execute. That is not a new
compromise — the layer already existed and was already untested — but this
feature makes it larger, so the mitigation is explicit rather than assumed. See
the Principle VI note above.
