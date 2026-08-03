# Feature Specification: Settings Surface

**Feature**: `004-settings-surface` | **Git branch**: `worktree-004-settings-surface`

**Created**: 2026-08-03

**Status**: Draft

**Path**: **Light** (Constitution v1.2.0). No `plan.md`, `research.md`, `data-model.md`,
or `quickstart.md`. Decisions that would have gone in `research.md` are recorded in
Assumptions below.

**Input**: User description: "Surface the settings that are decisions. Twelve settings exist and the panel exposes two, so the two most consequential — which backend compiles the prompt, and which model it uses — are invisible until after a compile has already run."

## Context

Twelve settings exist. The panel exposes two: the target picker and the
workspace-context checkbox. The other ten are reachable only through the editor's
settings, and the two most consequential are among them — **which backend compiles
the prompt**, and **which model that backend uses**.

The cost of that is concrete, not theoretical. During feature 003's validation the
project owner did not know the compiling backend was selectable at all, read the
target picker as a model picker, and had to ask how to change a timeout. All three
are the same underlying problem: the panel shows where a prompt is *going* and says
nothing about what *makes* it.

**Reading is as broken as writing.** There is currently no way to tell which of
three backends will answer until a compile has finished — a median of 43.3 seconds
on the local CLI path. A `provider` of `auto` compounds this: it means "try the CLI,
then the editor's models, then a key", so even reading the setting does not tell you
what will happen.

### A settings form is the wrong shape, for a correctness reason

VS Code configuration resolves across **User**, **Workspace**, and **Remote**
scopes, and this extension is pinned to run on the remote (`extensionKind:
["workspace"]`) in a Remote-SSH setup. A bespoke form that writes one scope while
another overrides it would change on screen and have **no effect** — with nothing to
explain why. The editor's own settings UI avoids this by showing which scope a value
resolves from; a custom form would have to reimplement that or quietly mislead.

So this feature deliberately does not build a settings panel. The editor's own
picker is used instead, which also inherits keyboard navigation, assistive-technology
support, fuzzy filtering, and command-palette discoverability rather than
re-implementing each one — all of which feature 003 had to build by hand for the
specification editor and verify by eye.

### A setting that already does nothing

`promptConstructor.defaultTarget` is inert. The webview restores its remembered
target ahead of the configured one (`saved.targetId || msg.selectedTargetId`), so
once the panel has been opened once, changing the setting has no observable effect.
Two mechanisms exist for one decision and the documented one loses. It is removed
rather than repaired, because the remembered state is the better behaviour — it
survives per-window and needs no configuration.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - See what will compile the prompt, before spending 43 seconds (Priority: P1)

An operator opens the panel and can tell, before pressing Compile, which backend
will answer and which model it will use. If nothing can answer, they learn that
immediately instead of after a wait.

**Why this priority**: It is the whole problem. Everything else in this feature is
acting on information this story makes available, and reading is what is broken
today — a 43-second wait to discover which of three backends answered is the
current state.

**Independent Test**: Open the panel with no compile run and read the backend and
model off it; cross-check against the diagnostic command's report.

**Acceptance Scenarios**:

1. **Given** a panel with nothing compiled, **When** the operator looks at it,
   **Then** the backend that would compile is named, along with the model it would
   use where that backend selects one.
2. **Given** the backend preference is automatic, **When** the panel displays it,
   **Then** the **resolved** backend is named — not the word "auto", which describes
   an ordering rather than an outcome.
3. **Given** no backend can currently answer, **When** the panel displays it,
   **Then** it says so and names what was tried, rather than showing an empty or
   stale value.
4. **Given** a compile completes, **When** the status line is read, **Then** the
   backend it names is the one shown before the compile started.

---

### User Story 2 - Change the backend or model without leaving the panel (Priority: P2)

An operator switches from a slow local CLI to the editor's models, or drops from a
capable model to a cheap one, from the panel — and the change actually takes effect.

**Why this priority**: Acting on US1's information. Second because a wrong value you
can *see* is a smaller problem than a wrong value you cannot.

**Independent Test**: Change the backend from the panel and confirm the next compile
uses it; repeat with a Workspace-scope override in place.

**Acceptance Scenarios**:

1. **Given** the panel, **When** the operator chooses to change the backend, **Then**
   the editor's own picker opens listing the available backends.
2. **Given** the picker, **When** it opens, **Then** it shows which value is
   currently in effect and which configuration scope that value comes from.
3. **Given** a choice is made, **When** it is applied, **Then** the panel reflects it
   without a compile, and the next compile uses it.
4. **Given** a value is overridden in a scope the write would not reach, **When** the
   operator makes a choice, **Then** either the overriding scope is written or the
   operator is told plainly why their choice will not take effect. **A change that
   silently does nothing is a defect, not a limitation.**
5. **Given** the model picker, **When** it opens, **Then** it offers the tiers that
   apply to the active backend plus an option to defer to the tool's own default.
6. **Given** either picker, **When** the operator dismisses it, **Then** nothing
   changes.

---

### User Story 3 - Reach the remaining settings without hunting (Priority: P3)

An operator who needs a timeout, a CLI path, or a scan bound gets to it in one step
from the panel, rather than knowing the setting's name in advance.

**Why this priority**: These are set once, if ever. Discoverability is the whole
requirement — they do not belong in the panel, they belong one click from it.

**Independent Test**: From the panel, reach the extension's settings filtered to
this extension, and change the timeout.

**Acceptance Scenarios**:

1. **Given** the panel, **When** the operator asks for the remaining settings,
   **Then** the editor's settings open filtered to this extension.
2. **Given** the settings open that way, **When** the operator reads them, **Then**
   the plumbing settings are present and the decision settings surfaced in the panel
   are not duplicated as a second, competing route.

---

### User Story 4 - One mechanism decides the starting target (Priority: P4)

The target the operator last used is the target they get. There is no second,
documented-but-inert setting that appears to control it.

**Why this priority**: A silent no-op is worse than a missing feature, because it
consumes trust — but it is small, and nobody has hit it in a way that cost them
work.

**Independent Test**: Confirm the setting no longer exists, and that the last-used
target is restored across a panel close and reopen.

**Acceptance Scenarios**:

1. **Given** the extension, **When** its settings are listed, **Then** no target
   default is contributed.
2. **Given** a target was chosen, **When** the panel is closed and reopened, **Then**
   that target is still selected.
3. **Given** a fresh install with no remembered state, **When** the panel opens,
   **Then** the built-in fallback target is selected without configuration — the same
   one the removed setting defaulted to, so no behaviour changes for a new user.

---

### Edge Cases

- **A forced backend is unavailable** — the panel must say so before a compile,
  which is exactly the case that currently costs 43 seconds to discover.
- **The backend changes while a compile is in flight** — the running compile is
  attributed to the backend that actually served it, never the new selection.
- **A value is set in more than one scope** — the picker names the scope in effect;
  the write goes somewhere that takes effect, or the operator is told why not.
- **The chosen backend selects no model** — the model control is absent or inert
  rather than offering a choice that would be ignored.
- **A model is configured that the backend rejects** — surfaced as the existing
  actionable failure, not as a silent fallback to a different model.
- **A configured model is not in the offered tier list** — kept and displayed, not
  overwritten. The list is a convenience, not an allow-list.
- **Resolution is slow or fails on panel open** — the panel still opens; the backend
  display resolves late or reports failure rather than blocking.
- **Settings change outside the panel** — the panel reflects the new value without
  needing a reload.
- **No workspace folder is open** — the picker does not offer a Workspace scope that
  cannot be written.

## Requirements *(mandatory)*

### Functional Requirements

**Seeing what will happen**

- **FR-001**: The panel MUST show which backend would compile, before any compile
  runs.
- **FR-002**: The panel MUST show which model that backend would use, whenever the
  backend selects one. The value is read from whichever setting governs the *active*
  backend, since each backend has its own; where the setting is unset and the tool
  chooses for itself, that MUST be shown as deferring to the tool rather than as
  blank.
- **FR-003**: The backend shown MUST be the **resolved** one. An automatic
  preference MUST NOT be displayed as "auto".
- **FR-004**: When no backend can answer, the panel MUST say so and name what was
  tried.
- **FR-005**: The pre-compile display and the post-compile status MUST agree about
  which backend served a prompt.

**Changing it**

- **FR-006**: Users MUST be able to change the compiling backend from the panel.
- **FR-007**: Users MUST be able to change the model from the panel, where the
  active backend selects one.
- **FR-008**: Changes MUST be made through the editor's own picker. The extension
  MUST NOT implement a settings form of its own.
- **FR-009**: A picker MUST show the value currently in effect and the configuration
  scope it resolves from.
- **FR-010**: A change MUST either take effect or report why it cannot. Writing a
  scope that an existing override supersedes, with no explanation, is prohibited.
- **FR-011**: Every picker MUST also be invocable from the command palette.
- **FR-012**: Dismissing a picker MUST change nothing.
- **FR-013**: The panel MUST reflect a configuration change made outside it, without
  a reload.

**The rest of the settings**

- **FR-014**: The panel MUST provide a one-step route to the extension's remaining
  settings, filtered to this extension.
- **FR-015**: A setting surfaced in the panel MUST NOT also be duplicated by a
  second competing mechanism.

**Removal**

- **FR-016**: The contributed target default MUST be removed. The panel's remembered
  target becomes the single mechanism, with a built-in fallback when nothing is
  remembered.

**Gating**

- **FR-017**: An automated check MUST assert that every setting classified as a
  decision has a corresponding command, and that no target default is contributed.
  *(Principle VII: the classification is the thing that will drift, so it is the
  thing to gate.)*

### Key Entities

- **Decision setting** — one an operator changes while working: the backend, and the
  model. Surfaced in the panel.
- **Plumbing setting** — one set once, if ever: timeout, CLI path, custom command
  and arguments, preset, scan bound, model family. Left in the editor's settings.
- **Resolved backend** — the backend that would actually answer right now, as
  distinct from the configured preference.
- **Configuration scope** — where a value's current effect comes from, and therefore
  where a change has to be written to be felt.

## Constitution Check

Evaluated against **constitution v1.2.0**. Required on the light path, since there
is no `plan.md` to carry it (Governance → Compliance review).

| # | Principle | Gate | Verdict |
|---|-----------|------|:---:|
| I | Portable Core (NON-NEGOTIABLE) | Scope-selection and classification logic is pure and lives in `src/core/`; only the picker and configuration writes touch `vscode`. | PASS |
| II | Tool-Agnostic by Construction | Backend and model labels come from preset data. No branch keyed on a preset id or vendor name; a tool with no model option is data, not a special case. | PASS |
| III | Structured IR | Untouched. No new path reaches the specification, and none bypasses validation. | PASS |
| IV | Zero-Config First Run | **Strengthened.** The credential-free backend becomes visible instead of implicit, and no new setting is required before first value. | PASS |
| V | Local and Private | No new egress. Backend resolution is a filesystem check reusing the existing session cache; the model list is static rather than fetched. | PASS |
| VI | Testable Core | Scope selection and the decision/plumbing classification are pure and unit-testable with no editor host. | PASS |
| VII | Executable Governance | FR-017 gates the classification. Accessibility and keyboard operation are inherited from the editor's picker rather than asserted — which is the reason for choosing it. | PASS |

**Result**: PASS, 7 of 7.

**Justifications**: none required.

Worth recording rather than justifying: the largest risk here is a change that
silently does not apply (FR-010), and it is a **correctness** risk rather than a
principle violation. It is why this feature uses the editor's picker instead of a
form, and why FR-009 requires the scope to be named rather than assumed.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: The backend that would compile is visible before any compile runs,
  in 100% of panel opens where one can be resolved — replacing a 43.3s median wait
  to find out.
- **SC-002**: Changing the backend or the model takes at most two interactions from
  the panel, and neither requires knowing a setting's name.
- **SC-003**: Zero configuration changes silently fail to take effect. Every change
  either applies or reports why it cannot, verified with an override present in a
  competing scope.
- **SC-004**: Both pickers are fully operable by keyboard and announced to assistive
  technology — inherited from the editor's own picker rather than implemented, and
  therefore true without per-control verification.
- **SC-005**: Exactly one mechanism determines the starting target.
- **SC-006**: The extension contributes eleven settings, down from twelve, with no
  capability lost.
- **SC-007**: Displaying the resolved backend adds no more than 100ms to opening the
  panel on a warm resolution cache, and never blocks it opening at all — a slow or
  failed resolution arrives late rather than delaying the panel.
- **SC-008**: No settings form is added: the count of extension-authored input
  controls for configuration remains zero.

## Assumptions

Recorded here rather than in a `research.md`, per the light path — omitting the
document does not license omitting the reasoning.

- **The editor's picker, not a form.** Decided on correctness, not effort: a form
  writing one configuration scope while another overrides it appears to work and
  does nothing, and this extension runs remote where a third scope exists. The
  picker also inherits keyboard operation, assistive-technology support, fuzzy
  filtering, and palette discoverability — each of which feature 003 had to build
  and verify by hand.
- **Resolution for display is cheap because it is already cached.** Tool resolution
  is memoised per session (`cliResolve`), so showing the resolved backend is a cache
  hit after the first, not a fresh filesystem sweep. It must still never block the
  panel opening.
- **Which scope to write**: the scope a value currently resolves from, falling back
  to the one that will actually take effect where nothing is set. Where no writable
  scope can take effect, the operator is told — FR-010 forbids the silent case.
- **The model list is static and curated**, not fetched. A live catalogue would mean
  a network request to open a panel, which Principle V forbids, and the useful
  choice is a tier rather than an exact identifier.
- **A configured model outside the list is preserved**, because the list is a
  convenience. Overwriting a deliberate choice would be worse than an incomplete
  menu.
- **No `contracts/` document is added** — this introduces no boundary. But feature
  003's `panel-protocol.contract.md` describes a boundary this feature extends, and
  keeping an existing contract accurate is not something the light path excuses: its
  message list and obligations are updated in place.
- **Removing a contributed setting is a breaking configuration change**, acceptable
  at 0.3.0 before any marketplace listing. Anyone who set the target default loses
  nothing, since it has been inert since the panel first remembered a target.
- **Grounding stays a checkbox.** It is already surfaced and already works; folding
  it into a picker would be churn.
- **Scope reporting depends on an editor API for configuration inspection.** Assumed
  available; if it is not, FR-009 degrades to naming the value without its scope, and
  FR-010 still holds because a write that does not apply must be detectable by
  reading the value back.
