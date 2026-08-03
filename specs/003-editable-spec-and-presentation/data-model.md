# Phase 1 Data Model: Editable Spec and Presentation

**Feature**: `003-editable-spec-and-presentation` | **Date**: 2026-08-03

Types introduced or changed by this feature. `PromptSpec` itself is **unchanged** —
this feature makes it editable and re-renderable, it does not alter its shape.
That is deliberate: a change to the intermediate representation would ripple into
the meta-prompt, the JSON schema sent to backends, and every fixture.

## Flow

```text
                         ┌──────────────── extension host ────────────────┐
compile ──▶ provider ──▶ parsePromptSpec ──▶ RetainedPrompt
                                                  │
                         ┌────────────────────────┼────────────────────────┐
                         ▼                        ▼                        ▼
                  renderPromptParts        freshness()              stageLabel()
                         │
                    markdown (copy)
                         │
                         ▼
                  parseDisplay()  ──▶ DisplayDocument ──▶ postMessage ──▶ DOM
                         └──────────────────────────────────────────────────┘
                                                  ▲
   webview draft edit ──▶ whole candidate spec ────┘  (revalidated every time)
```

The loop that matters: a candidate specification arriving from the webview
re-enters at `parsePromptSpec`, the same door model output came through. There is
no second validator and no path that reaches `renderPromptParts` unvalidated.

## `Freshness`

Whether the displayed prompt still corresponds to the current selection.

```ts
export type StaleReason = 'intent-changed' | 'surface-changed';

export type Freshness =
  | { kind: 'current' }
  | { kind: 'rerender' }
  | { kind: 'stale'; reason: StaleReason };
```

| Outcome | Condition | Panel behaviour |
|---|---|---|
| `current` | same intent, same surface, same dialect | nothing changes |
| `rerender` | same intent, same surface, different dialect | re-render, no model request |
| `stale` | intent differs, **or** surface differs | mark, offer recompile, do not re-render |

Computed by a pure function over `(compiledIntent, compiledTarget, currentIntent,
currentTarget)`. It receives `Surface` and `Dialect` values and **never a preset
id**, which is what makes FR-014 mechanically true rather than a convention.

`intent-changed` is checked before `surface-changed` because it dominates: if the
request changed, the prompt is wrong regardless of which tool it was aimed at.

A companion pure function composes the operator-facing explanation for a surface
change from the two `SurfaceProfile` capability flags — "the previous target could
read repository files and run commands; this one sees only the message you paste".
It lives in the core because `SURFACE_PROFILES` does, and because FR-011 requires
the reason to be stated in terms of capability rather than product name.

## `InlineSpan` and `DisplayBlock`

The display model. Deliberately narrower than markdown: it covers what
`render.ts` emits and nothing else.

```ts
export type InlineSpan =
  | { kind: 'text'; text: string }
  | { kind: 'strong'; text: string }
  | { kind: 'code'; text: string };

export type DisplayBlock =
  | { kind: 'heading'; level: 1 | 2 | 3; spans: InlineSpan[] }
  | { kind: 'paragraph'; spans: InlineSpan[] }
  | { kind: 'bullets'; items: InlineSpan[][] }
  | { kind: 'numbered'; items: InlineSpan[][] }
  | { kind: 'rule' };
```

Every `text` field holds **literal text destined for `textContent`**. Nothing in
this model can express markup, which is what makes FR-017 structural: a
`<context>` delimiter emitted by the anthropic dialect arrives as the nine
characters it is and is displayed as such, because there is no representation
available for "treat this as HTML".

Heading levels stop at 3 because `render.ts` emits no deeper. A test asserts that,
so a future renderer change that emits `####` fails the build rather than
degrading silently.

## `DisplayDocument`

```ts
export interface DisplayDocument {
  body: DisplayBlock[];
  /** Empty when the specification has no notes. */
  notes: DisplayBlock[];
}
```

Body and notes are separate arrays rather than one array containing a boundary
marker, because FR-018 requires the notes region to be unmistakably separated and
a marker in a flat list makes that the webview's job to honour. Two arrays make it
impossible to render them as one region by accident.

## `PanelStage`

```ts
export type PanelStage =
  /** Host phases, invisible to the engine — see research D7. */
  | 'resolving-backend'
  | 'scanning-workspace'
  /** The engine's own stages, consumed as emitted. */
  | CompileStage;
```

A pure `stageLabel(stage: PanelStage): string` maps each to an operator-facing
label. The mapping is a total `Record<PanelStage, string>`, so adding a
`CompileStage` without labelling it is a **type error**, not a display bug. A test
asserts totality at runtime as well, because a `Record` can be satisfied by a
placeholder.

`scanning-workspace` exists because the scan runs in the host before
`compilePrompt` is called and would otherwise be attributed to waiting on the
model — a ~25ms phase hidden inside a 43.3s one (US4 scenario 3).

## `RetainedPrompt`

Host-side state, held for the panel's lifetime. Not persisted (Principle V).

```ts
interface RetainedPrompt {
  /** Current specification: as compiled, or as edited since. */
  spec: PromptSpec;
  /** As the model produced it. Kept only to answer "has this been edited?". */
  compiledSpec: PromptSpec;
  /** What the model was asked, and for which target. */
  compiledIntent: string;
  compiledTarget: Target;
  /** Which target `markdown` currently reflects; moves on a free re-render. */
  renderedTarget: Target;
  /** The exact renderer output. What Copy places on the clipboard. */
  markdown: string;
  /** For the status line. */
  providerLabel: string;
  modelId: string;
}
```

`compiledTarget` and `renderedTarget` are separate fields, and the distinction is
load-bearing. A free re-render advances `renderedTarget` while leaving
`compiledTarget` alone, because staleness must keep being judged against the
target whose *guidance shaped the content* — not against the dialect the text
happens to be formatted in. Collapsing them would make a same-surface re-render
look like a fresh compile, and a subsequent surface change would then be measured
from the wrong baseline.

"Edited" is derived by comparing `spec` with `compiledSpec` rather than stored as a
flag, so an edit that is typed and then undone correctly stops counting as an
edit — and does not trigger FR-008's warning.

## `PanelEffect` and the reducer

Panel state transitions are a pure function; anything requiring the editor is
returned as data for the adapter to perform (research D15).

```ts
export type PanelEffect =
  /** Ask the operator before edited work is replaced (FR-008). */
  | { kind: 'confirm-replace' }
  /** Place text on the clipboard. Always the retained markdown. */
  | { kind: 'copy'; text: string }
  | { kind: 'show-log' }
  | { kind: 'prompt-for-key' }
  | { kind: 'show-collected-context' };

export interface PanelTransition {
  state: PanelState;
  outbound: OutboundMessage[];
  effects: PanelEffect[];
}

export function reduce(state: PanelState, message: InboundMessage): PanelTransition;
```

`PanelState` holds the `RetainedPrompt` above (undefined before the first
compile), the current intent, the current target id, and the current view.

Effects are **returned, not performed**. A reducer that called
`vscode.window.showWarningMessage` directly would import `vscode` into
`src/core/` and fail Principle I unconditionally. Returning
`{ kind: 'confirm-replace' }` keeps the decision testable and leaves the dialog to
the adapter.

The confirmation flow is therefore two transitions rather than an `await`: the
reducer emits `confirm-replace`, the adapter asks, and the answer arrives back as
an inbound message. More ceremony than an inline dialog, and the reason the
warning can be tested at all.

## Changes to existing types

### `CompileError` — one optional field

```ts
readonly field: string | undefined;   // e.g. "sections[2].directives[0]"
```

Set when a validation failure is attributable to a specific path. Feature 002
added `remedy` the same way, so this follows precedent. Absent for every failure
that is not field-attributable, which is all of them today.

The purpose is FR-006: naming the field in prose satisfies the requirement, but
carrying it as data lets the panel highlight the input the operator just broke.
Recovering it by parsing our own English error message would be string surgery.

### `parsePromptSpec` — one optional parameter

```ts
export function parsePromptSpec(
  value: unknown,
  options?: { subject?: string },
): PromptSpec;
```

`subject` replaces the leading "The model returned output that is not a usable
prompt specification" framing, which is wrong when the operator is the author. It
defaults to the current wording, so **no existing call site changes and no
existing test moves.**

The validation rules themselves are untouched. That is the point of D2: model
output and operator edits are checked by the same code, so they cannot drift.

### `render.ts` — parts exposed, output unchanged

```ts
export interface RenderedParts {
  body: string;
  /** Undefined when the specification has no notes. */
  notes: string | undefined;
}

export function renderPromptParts(spec: PromptSpec, target: Target): RenderedParts;
export function renderPrompt(spec: PromptSpec, target: Target): string;  // joins the above
```

`renderPrompt` keeps its exact current output — it becomes a join over the parts
rather than a separate code path, so SC-011 holds **by construction** and the
fixture test confirms rather than establishes it.

This exists so the display layer learns the notes boundary structurally instead of
scanning rendered text for a `---` line, which would be inference about our own
output and would misfire on a model that wrote a rule inside a field value.

## No settings added

This feature contributes no configuration. Every behaviour it introduces is either
unconditional or driven by state already present in the panel.

Considered and rejected: a setting for the default output view (rendered or raw)
and one for the editor's default disclosure state. Both are preferences the panel
can simply remember through the webview state it already persists, and neither is
worth a permanent entry in `package.json` that has to be documented, defaulted,
and honoured forever.
