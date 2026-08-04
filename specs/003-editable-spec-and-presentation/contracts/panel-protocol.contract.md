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

### `chooseBackend`, `chooseModel`, `openSettings`

*Added by feature 004.*

```ts
{ type: 'chooseBackend' }
{ type: 'chooseModel' }
{ type: 'openSettings' }
```

Requests, carrying no payload. The webview asks for a picker; it never says which
value, which setting, or which configuration scope — see obligation 8.

`chooseModel` carries no backend id on purpose. Which backend's model setting is
being edited is state the host owns, and the reducer supplies it (`modelBackendId`),
so a webview that has fallen behind cannot direct a write at the wrong setting.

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

### `backend`

*Added by feature 004.*

```ts
{ type: 'backend'; backend:
  | { kind: 'resolving' }
  | { kind: 'ready'; display: BackendDisplay }
  | { kind: 'unavailable'; message: string; tried: string[] } }
```

What would compile the next prompt. Three states rather than an optional value,
because "not resolved yet" and "nothing can answer" are different facts and a
webview that collapsed them would go blank in the case that matters most.

`BackendDisplay.selectsModel` is separate from `model === undefined`: the first means
the backend chooses no model at all, the second means it chooses one and is currently
deferring to its own default. The webview offers the model control only in the first
case, so a picker whose result would be ignored never appears.

Sent on resolution, on any `promptConstructor` configuration change, and replayed on
`ready` — a reloaded webview must not come back blank about what will compile.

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

### 7. Edits survive hide and reveal; saving is explicit

`retainContextWhenHidden` is already set, so the webview's draft persists across
hiding, and the host object holds the retained specification for the panel's
lifetime (FR-007).

Unsaved work is still discarded when the panel closes. Feature 005 adds an explicit
Save action backed by local extension `globalState`; it does not silently persist
every compilation. Saved specifications are revalidated on read, are not registered
for Settings Sync, and never become authoritative through a webview payload.

### 11. Library requests carry IDs, never specifications

*Added by feature 005.*

The webview may request `savePrompt`, `savePromptAs`, `loadPrompt`, `renamePrompt`,
or `deletePrompt`. Load, rename, and delete carry only an entry ID. The host looks
that ID up in its validated library state; the webview never supplies a stored
specification, target, name, or timestamp as authority.

Loading emits ordinary result data plus intent and target synchronization, and MUST
NOT emit `start-compile`. Naming and destructive confirmation belong to native host
dialogs. See `specs/005-saved-prompt-library/contracts/library.contract.md`.

### 12. Attachment requests carry actions, never source

*Added by feature 006.*

The webview requests `attachSelection`, `attachCurrentFile`, `refreshAttachment`,
`removeAttachment`, or `inspectRequest`. It never supplies source content, URI,
range, language, document version, or counts. The host captures editor text and the
core validates it; only content-free summaries return to the ordinary panel.

Attachments are excluded from `webview.setState` and saved prompts. Compilation
effects carry frozen snapshots so editor changes during a request cannot alter it.
See `specs/006-explicit-context-attachments/contracts/attachments.contract.md`.

### 13. Workflow context remains explicit

*Added by feature 007.*

The webview may request Git or Problems capture and may apply a declarative workflow
by ID. It never supplies patch text, diagnostic records, or recipe intent. Recipes
seed intent only; attachment capture and compilation remain separate operator actions.
See `specs/007-workflow-context/contracts/workflow-context.contract.md`.

### 8. The webview never chooses a configuration scope

*Added by feature 004.*

The webview MUST request a picker and MUST NOT send a value, a setting key, or a
scope. The host decides which setting the request applies to, chooses the scope via
the pure `scopeToWrite`, and writes it.

This is the same rule as obligation 2, applied to configuration: the scope decision
belongs where a test can reach it. It also closes the failure this feature exists
for — a write aimed at a scope that a higher-precedence value overrides reports
success, reads back as changed, and moves no behaviour.

### 9. A configuration change either applies or is reported

*Added by feature 004.*

After writing, the host MUST read the effective value back and MUST warn when it did
not move. Where no writable scope would take effect, the host MUST refuse and say why
rather than write somewhere harmless (004 FR-010).

A silent no-op is the one outcome this protocol may not produce. There is no error to
catch, so the check has to be explicit: choose the scope so nothing shadows the write,
then verify the write was felt.

### 10. The panel reflects configuration it did not change

*Added by feature 004.*

The host MUST re-send `backend` on any `promptConstructor` configuration change,
whatever its origin — the editor's settings UI, another window, or its own pickers
(004 FR-013).

The pickers therefore do not update the panel themselves. One path keeps the display
honest for changes the panel never saw, and a change made in the settings UI cannot
leave a stale row on screen.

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
