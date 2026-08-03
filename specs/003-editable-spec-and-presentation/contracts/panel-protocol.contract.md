# Contract: Panel Protocol

**Feature**: `003-editable-spec-and-presentation`

The message protocol between the extension host and the webview, and the
obligations each side carries.

This is a **trust boundary**, not merely a transport. The webview runs script that
renders model-authored content; the host holds the validated specification and the
only path to the clipboard, the filesystem, and the model. Messages crossing
inward are untrusted input and are treated as such.

## Direction and ownership

| Concern | Owner | Why |
|---|---|---|
| Validated specification | host | Principle III — one validator, in the layer the suite can execute |
| Rendering to markdown | host | `renderPrompt` cannot be imported by an unbundled webview |
| Draft form state | webview | invalid intermediate states are a form's natural business |
| Display DOM | webview | the only thing it is better placed to do |
| Freshness decision | host | pure core function; the webview reports selection, never verdict |

## Inbound messages (webview → host)

Existing messages — `ready`, `compile`, `cancel`, `copy`, `viewContext`,
`showLog`, `addKey` — are unchanged. Added:

### `editSpec`

```ts
{ type: 'editSpec'; spec: unknown }
```

A whole candidate specification. **Not a delta** (research D14).

### `retarget`

```ts
{ type: 'retarget'; targetId: string }
```

Reports that the operator changed the target selection. Reports the selection
only; the host decides whether that means re-render, mark stale, or nothing.

### `setView`

```ts
{ type: 'setView'; view: 'rendered' | 'source' }
```

Which output view is showing. The host needs this only so `copy` behaves
identically in both (see obligation 3).

## Outbound messages (host → webview)

Existing — `init`, `setIntent`, `compiling`, `result`, `cancelled`, `error` — are
retained. `result` is extended and three are added.

### `result` (extended)

```ts
{
  type: 'result';
  markdown: string;          // exact renderer output; what Copy yields
  display: DisplayDocument;  // parsed blocks, body and notes separate
  spec: PromptSpec;          // to populate the editor fields
  status: string;
  freshness: 'current';      // a fresh compile is always current
}
```

### `rerendered`

```ts
{
  type: 'rerendered';
  markdown: string;
  display: DisplayDocument;
  status: string;
  /** Present when a target change caused this; absent for an edit. */
  targetId?: string;
}
```

Sent after a free re-render or a valid edit. Carries no `spec`: the webview's
draft is already the source of that, and echoing it back would fight the operator's
cursor.

### `stale`

```ts
{
  type: 'stale';
  reason: 'intent-changed' | 'surface-changed';
  detail: string;   // stated in capability terms, not product names
}
```

### `editRejected`

```ts
{
  type: 'editRejected';
  message: string;
  field: string | undefined;   // e.g. "sections[2].directives[0]"
}
```

### `stage`

```ts
{ type: 'stage'; stage: PanelStage; label: string }
```

Sent as each phase begins. The host sends both the identifier and the label so the
webview holds no mapping of its own (FR-021).

## Obligations

### 1. Every inbound specification is revalidated

The host MUST pass `editSpec.spec` through `parsePromptSpec` before it reaches
`renderPromptParts`, on every message, with no fast path for "probably fine".

The webview is script running in an iframe rendering model-authored content. Its
messages are untrusted regardless of who wrote the code that sends them, and
Principle III requires validation at every boundary a specification crosses. This
is now one of those boundaries.

On failure the host MUST send `editRejected` and MUST leave the retained
specification and the displayed prompt untouched (FR-006).

### 2. The webview never decides freshness

The webview MUST report the operator's target selection and MUST NOT infer what it
means. The host calls the core freshness function and sends `rerendered` or
`stale`.

Duplicating the surface/dialect comparison in `panel.js` would put a Principle II
rule in the untestable layer, where the test enumerating all 28 preset pairs
cannot reach it.

### 3. Copy yields renderer output in both views

`copy` MUST place the exact `markdown` string on the clipboard whether the
rendered or the source view is showing (FR-016), and MUST be a no-op when nothing
has been compiled.

The rendered view is a lossy projection for reading. The artifact is the markdown.
An operator who copies while reading the formatted view must not get something
subtly different from what they inspected in the source view.

### 4. Display content is inert

The webview MUST construct DOM with `createElement` and assign all text via
`textContent`. `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`,
`eval`, and `new Function` MUST NOT appear in `media/`.

`DisplayBlock` cannot express markup, so honouring this obligation makes injection
structurally impossible rather than merely unlikely. Enforced by
`test/webview-safety.test.ts`.

### 5. The CSP admits no remote origin

Every CSP source MUST be `'none'`, a nonce, or `webview.cspSource`. No `http:`,
`https:`, or protocol-relative origin, in any directive.

This is FR-029 and Principle V. The rule is stated as a property of the whole
policy rather than a list of banned directives, so a future `font-src` or `img-src`
addition is caught by the same assertion. Enforced by
`test/webview-safety.test.ts`.

### 6. Stage reporting has one source

The host MUST send `stage` messages derived from the engine's `onStage` callback
plus the two host phases the engine cannot observe. It MUST NOT synthesize
progress inside a phase — no interpolated percentages, no invented sub-steps
within the model call.

A fabricated progress bar is worse than an honest "waiting on the model, 31s": it
claims knowledge the host does not have, and it makes a genuine stall look like
progress.

### 7. Edits survive hide and reveal; nothing survives disposal

`retainContextWhenHidden` is already set, so the webview's draft persists across
hiding, and the host object holds the retained specification for the panel's
lifetime (FR-007).

Nothing is written to workspace state, secret storage, or disk. Closing the panel
discards the specification, which is correct for this feature — reuse across
sessions is feature 004, and Principle V's "nothing is persisted" holds until then.

## Test doubles

The protocol is exercised without a webview. Message handlers are pure functions of
`(inbound message, retained state)` returning `(new state, outbound messages)`,
so the suite drives them directly with plain objects — including malformed and
hostile `editSpec` payloads, which is the case a real webview would never produce
but the boundary must survive.

What this cannot cover is the webview half: DOM construction and CSS. Those are
gated statically by `webview-safety.test.ts` and `presentation.test.ts`, and their
appearance is verified by a human per
[quickstart.md](../quickstart.md). Stated plainly rather than implied to be
covered.
