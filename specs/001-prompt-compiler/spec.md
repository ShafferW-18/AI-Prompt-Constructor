# Feature Specification: Prompt Compiler

**Feature Branch**: `worktree-prompt-constructor-mvp`

**Created**: 2026-07-31

**Status**: Draft

**Input**: User description: "A tool that takes in a human-written prompt and outputs a fully optimized prompt for AI. Human intent in, a fully-structured, role-framed, output-specified prompt out. Active in VS Code. General use for any AI tool (Codex, Claude, Copilot, etc.). Shareable with other people."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Compile rough intent into a structured prompt (Priority: P1)

A developer has a task in mind but only a rough sentence describing it. They open
the Prompt Constructor inside their editor, type that sentence, choose which AI
tool the prompt is destined for, and receive a fully structured prompt: an
assigned role, a clear task statement, the underlying objective, a decomposed set
of sections that force coverage, an explicit output format, and a set of usage
notes describing knobs they can turn afterward. They copy it and paste it into
whichever AI tool they are using.

**Why this priority**: This is the entire product. Every other story is an
enhancement to this loop. Shipped alone, it already replaces the user's current
workflow of pasting requests into a second AI tool and asking it to rewrite them.

**Independent Test**: Type a one-sentence intent, select a target tool, invoke
compile, and confirm the returned prompt contains every structural element and is
usable verbatim in the selected tool.

**Acceptance Scenarios**:

1. **Given** the panel is open and a target tool is selected, **When** the user
   enters a one-sentence intent and invokes compile, **Then** a structured prompt
   is displayed containing a role, task, objective, at least two decomposed
   sections, an explicit output format, and usage notes.
2. **Given** a compiled prompt is displayed, **When** the user invokes copy,
   **Then** the full prompt text is placed on the clipboard as plain markdown.
3. **Given** a compiled prompt is displayed, **When** the user selects a
   different target tool and recompiles, **Then** a new prompt is produced in the
   idiom of the newly selected tool without the user re-entering their intent.
4. **Given** the user submits an empty intent, **When** they invoke compile,
   **Then** the system declines and explains that an intent is required, without
   contacting any AI model.

---

### User Story 2 - Work immediately without any setup (Priority: P2)

A colleague installs the extension. Without creating an account, obtaining an API
key, or entering billing details, they compile their first prompt using the AI
subscription already active in their editor. A different user who has no such
subscription is instead offered a one-time credential entry, after which the tool
works identically.

**Why this priority**: Shareability is an explicit goal. A tool that demands
account setup before first value is a tool colleagues abandon at install. This
story is what makes the product distributable rather than personal.

**Independent Test**: On a machine with an active editor AI subscription and no
stored credential, install and compile a prompt end to end without being prompted
for a credential at any point.

**Acceptance Scenarios**:

1. **Given** the user's editor has an active AI subscription and no credential is
   stored, **When** they compile for the first time, **Then** compilation succeeds
   using that subscription and no credential prompt appears.
2. **Given** the editor has no available AI subscription and no credential is
   stored, **When** the user compiles, **Then** the system explains both options
   and offers to store a credential, rather than failing with a raw error.
3. **Given** the user stores a credential, **When** they later invoke the clear
   command, **Then** the credential is removed from secure storage and subsequent
   compiles revert to the subscription path or the guidance in scenario 2.
4. **Given** a credential is stored, **When** the user inspects settings, logs, or
   workspace files, **Then** the credential value does not appear in any of them.

---

### User Story 3 - Ground the prompt in the real workspace (Priority: P3)

A developer wants a prompt that instructs an AI coding tool to audit their
repository. Rather than producing a prompt full of plausible-sounding guesses
about directory names, the tool reads the open workspace and produces a prompt
that names directories, entry points, and configuration files that actually
exist. Before anything is sent, the developer can see exactly what workspace
information was collected.

**Why this priority**: This is the capability a browser-based AI chat cannot
offer, and therefore the reason to use a tool running inside the editor at all.
It is P3 only because the core loop must exist first.

**Independent Test**: Open a workspace with a distinctive directory layout,
compile an intent that refers to "the codebase", and confirm that paths cited in
the output exist on disk and that no invented paths appear.

**Acceptance Scenarios**:

1. **Given** grounding is enabled and a workspace is open, **When** the user
   compiles an intent referring to their codebase, **Then** paths named in the
   compiled prompt correspond to paths that exist in that workspace.
2. **Given** grounding is enabled, **When** the user requests to see the collected
   context, **Then** the system displays the full set of workspace facts it will
   send, before sending them.
3. **Given** no workspace is open, **When** the user compiles, **Then**
   compilation still succeeds and the prompt omits workspace-specific claims
   instead of inventing them.
4. **Given** grounding is disabled in settings, **When** the user compiles,
   **Then** no workspace files are read and the prompt contains no repository
   specifics.

---

### User Story 4 - Compile from an editor selection (Priority: P4)

A developer has already written a rough request as a comment, a note, or a draft
in a file. They select that text, invoke a single command, and the selection is
treated as the intent — no retyping, no copy-paste into a panel.

**Why this priority**: Pure convenience over Story 1. Valuable for adoption
because it removes friction from the most common real-world starting point, but
the product is complete without it.

**Independent Test**: Select several lines of rough text in any file, invoke the
compile-selection command, and confirm the panel opens pre-populated with that
text as the intent and produces a compiled prompt.

**Acceptance Scenarios**:

1. **Given** text is selected in an editor, **When** the user invokes the
   compile-selection command, **Then** the panel opens with that text as the
   intent and compilation begins.
2. **Given** no text is selected, **When** the user looks for the
   compile-selection command in the editor context menu, **Then** it is not
   offered.

---

### Edge Cases

- **Empty or whitespace-only intent**: rejected locally with an explanatory
  message; no model request is made.
- **No AI backend available at all** (no subscription, no stored credential):
  the user is told which two paths exist and how to enable either, rather than
  seeing a raw failure.
- **Model returns output that does not match the required structure**: the system
  reports that compilation produced unusable output and offers retry; it never
  displays a partially-formed or raw error payload as if it were a prompt.
- **Model declines the request**: surfaced as a clear refusal message
  distinguishable from a network or configuration failure.
- **Compilation is slow or the user changes their mind**: the operation can be
  cancelled, and cancelling leaves no partial result displayed.
- **Network unavailable**: reported as a connectivity problem, distinct from a
  credential problem.
- **Very large workspace**: workspace scanning is bounded by a configurable file
  limit and never blocks the editor; if the limit is reached, the collected
  context is marked as truncated.
- **Workspace contains no recognizable project structure**: grounding contributes
  nothing rather than fabricating structure.
- **Extremely long selection or intent**: accepted up to a documented bound;
  beyond it, the user is told the intent is too long rather than silently
  truncated.
- **Target tool selected does not match where the prompt is eventually pasted**:
  out of the system's control; mitigated by making the selected target visible
  alongside the output at all times.

## Requirements *(mandatory)*

### Functional Requirements

**Compilation**

- **FR-001**: System MUST accept a free-form natural-language intent from the
  user and return a structured prompt derived from it.
- **FR-002**: System MUST produce output containing, at minimum: an assigned
  role, a task statement, an objective, one or more decomposed sections, and an
  explicit output-format specification.
- **FR-003**: System MUST include usage notes with each compiled prompt
  describing adjustments the user can make afterward.
- **FR-004**: System MUST reject an empty or whitespace-only intent without
  contacting any AI backend.
- **FR-005**: System MUST validate that returned output conforms to the required
  structure before displaying it, and MUST surface an actionable error when it
  does not.
- **FR-006**: System MUST allow the user to cancel an in-progress compilation.

**Target selection**

- **FR-007**: System MUST let the user choose which AI tool the prompt is
  destined for, from a list of named presets covering at minimum agentic
  command-line coding tools, in-editor chat assistants, and browser-based chat
  assistants.
- **FR-008**: System MUST vary the produced prompt according to what the selected
  tool can do — specifically whether it can read repository files, execute
  commands, see editor context, or requires all context to be supplied inline.
- **FR-009**: System MUST vary the produced prompt's structural idiom according
  to the model family the selected tool is built on.
- **FR-010**: Adding support for a newly released AI tool MUST be achievable by
  adding a preset entry, without altering compilation logic.
- **FR-011**: System MUST display which target is currently selected alongside
  any compiled output.

**Backends and credentials**

- **FR-012**: System MUST attempt to use an AI capability already available in
  the user's editor before requiring any credential.
- **FR-013**: System MUST support an alternative backend authenticated by a
  user-supplied credential.
- **FR-014**: System MUST let the user override backend selection explicitly.
- **FR-015**: System MUST store any user-supplied credential only in the editor's
  secure credential store, and MUST provide commands to set and clear it.
- **FR-016**: System MUST NOT write credential values to settings, workspace
  state, logs, or any file.

**Workspace grounding**

- **FR-017**: System MUST be able to collect factual context about the open
  workspace — languages present, top-level structure, notable configuration and
  documentation files, and probable entry points — and use it so that generated
  prompts reference real paths.
- **FR-018**: System MUST allow the user to disable grounding, and MUST bound the
  number of files scanned by a configurable limit.
- **FR-019**: System MUST allow the user to view the collected workspace context
  before it is sent.
- **FR-020**: System MUST function with no workspace open, omitting
  workspace-specific content rather than inventing it.

**Output handling**

- **FR-021**: Users MUST be able to copy the compiled prompt as plain markdown in
  a single action.
- **FR-022**: System MUST allow recompilation with a changed target without
  requiring the user to re-enter their intent.

**Privacy**

- **FR-023**: System MUST NOT transmit data to any destination other than the AI
  backend the user has configured.
- **FR-024**: System MUST NOT collect telemetry or analytics of any kind.

### Key Entities

- **Intent**: The user's raw, unstructured request. Free text supplied by typing
  or by selecting text in an editor.
- **Target**: Where the compiled prompt is destined. Composed of two independent
  attributes — the *surface* (what the consuming tool is capable of: reading
  files, running commands, seeing editor context, or nothing but the message
  itself) and the *dialect* (the structural idiom the consuming model responds to
  best).
- **Target Preset**: A named, user-facing pairing of a surface and a dialect —
  for example "Claude Code", "Codex", "Copilot Chat", "ChatGPT". Data, not logic.
- **Prompt Specification**: The structured representation of a compiled prompt —
  role, task, objective, supporting context, decomposed sections, output format,
  constraints, and usage notes. The unit that is validated and rendered.
- **Workspace Context**: Factual observations about the open project — languages,
  top-level directories, notable files, probable entry points — plus whether
  collection was truncated.
- **Backend**: A source of AI completions. Interchangeable; distinguished by
  whether it requires a user-supplied credential and whether it can guarantee
  structurally-conforming output.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A user with no prior configuration and an active editor AI
  subscription can go from installing the tool to holding a compiled prompt on
  their clipboard in under 2 minutes, without entering a credential.
- **SC-002**: 100% of displayed prompts contain all five mandatory structural
  elements (role, task, objective, at least one section, output format). Output
  missing any element is never displayed.
- **SC-003**: At least 90% of compilations complete within 30 seconds, and the
  median completes within 15 seconds.
- **SC-004**: With grounding enabled in a workspace, at least 90% of file and
  directory paths named in a compiled prompt exist in that workspace. Fewer than
  1 in 10 cited paths may be invented.
- **SC-005**: Switching the target tool and recompiling requires zero re-entry of
  the intent, measured as zero additional keystrokes in the intent field.
- **SC-006**: 100% of malformed, refused, or failed compilations produce a
  human-readable explanation naming the likely cause; none surface a raw error
  payload or an unusable partial prompt.
- **SC-007**: The tool contacts zero network destinations other than the AI
  backend the user configured, verifiable by inspection of outbound requests.
- **SC-008**: Adding a new target preset for a newly released AI tool requires
  changes to preset data only, verifiable by the absence of any accompanying
  change to compilation logic.

## Assumptions

The feature description left several details unspecified. The following
reasonable defaults were chosen; each is a candidate for revision.

- **Delivery to the target tool is manual for this release.** The tool produces a
  prompt and places it on the clipboard; it does not inject the prompt into
  Copilot Chat, a terminal, or any other tool's input. Automated hand-off is a
  plausible follow-on but multiplies per-tool integration work and is excluded
  here.
- **Compilation is single-pass.** The system does not run a self-critique and
  revision loop. A refinement pass measurably improves output but multiplies cost
  and latency, which conflicts with the interactive-latency target in SC-003.
- **Compiled prompts are not persisted.** There is no saved library, history, or
  versioning of past prompts in this release. Each compilation is transient until
  the user copies it.
- **Single-user, local operation.** No sharing of prompts between users, no
  server component, no synchronization.
- **The user already has access to at least one AI backend** — either an editor
  AI subscription or a credential for a model provider. The tool cannot function
  without one and does not attempt to bundle model access.
- **Distribution format is deferred.** The tool must be packageable for sharing,
  but whether it is published to a public marketplace or handed over as a file is
  not decided and must not be baked into the implementation.
- **Target presets ship covering the tools named by the project owner** — agentic
  CLI coding tools, in-editor chat, and browser chat across the major model
  families — and are extended by configuration thereafter.
- **English-language prompts.** Multilingual intent handling is not a stated
  requirement and is not specifically supported or prevented.
