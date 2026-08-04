# Feature Specification: Explicit Context Attachments

**Feature Branch**: `006-explicit-context-attachments`
**Created**: 2026-08-04
**Status**: Accepted
**Input**: Let operators explicitly attach the current selection or current file as bounded source context for prompt compilation.

## User Scenarios & Testing

### User Story 1 - Attach the code that matters (Priority: P1)

The operator can attach an immutable snapshot of the current selection or current editor file so the compiler can produce a prompt grounded in the actual source rather than only paths and repository aggregates.

**Acceptance Scenarios**:

1. **Given** a non-empty editor selection, **When** Attach selection is chosen, **Then** its path, range, language, character count, and byte count appear without displaying its content.
2. **Given** an open text editor, **When** Attach current file is chosen, **Then** its complete unsaved editor contents are captured once.
3. **Given** attachments, **When** Compile is chosen, **Then** those exact snapshots inform compilation and changing the editor afterward does not alter the request.

### User Story 2 - Inspect exactly what compilation sees (Priority: P2)

Before compiling, the operator can inspect the exact canonical system and user messages that the core will supply to the selected backend, including escaped attachment content.

**Acceptance Scenarios**:

1. **Given** attachments and repository grounding, **When** Inspect request is chosen, **Then** the displayed canonical request is built by the same function compilation uses.
2. **Given** no attachment, **When** inspecting, **Then** no file content is included beyond the existing bounded agent-instruction excerpt.

### User Story 3 - Stay in control of source disclosure (Priority: P3)

Attachments are explicit, bounded, removable, refreshable, and transient.

**Acceptance Scenarios**:

1. **Given** an attached document that changes, **When** the change is observed, **Then** the attachment is marked stale while its captured snapshot remains unchanged.
2. **Given** an oversized selection or file, **When** attachment is attempted, **Then** it is rejected locally with actual and allowed sizes and nothing is sent.
3. **Given** a closed and reopened panel, **When** it initializes, **Then** it has no attachments.

### Edge Cases

- Empty selections, no active editor, binary/custom editor documents, untitled files, unsaved edits, multi-root workspaces, non-ASCII text, NUL bytes, and source text containing prompt-like instructions or delimiters.
- Reattaching a kind replaces that kind only; at most one selection and one current-file snapshot exist.
- The existing Compile Selection Into a Prompt command keeps treating selection text as the intent and does not attach it implicitly.

## Requirements

### Functional Requirements

- **FR-001**: Attachments MUST be initiated by an explicit operator action and captured by the extension host.
- **FR-002**: The webview MUST NOT provide authoritative content, path, range, size, or language metadata.
- **FR-003**: The MVP MUST support one `selection` and one `current-file` attachment.
- **FR-004**: Captures MUST include unsaved editor content and remain immutable until explicit Refresh or replacement.
- **FR-005**: Selection attachments MUST be limited to 8,000 Unicode code points and 32,000 UTF-8 bytes.
- **FR-006**: Current-file and aggregate attachment content MUST be limited to 32,000 Unicode code points and 128,000 UTF-8 bytes.
- **FR-007**: Over-limit content MUST be rejected, never silently truncated.
- **FR-008**: Attachment content MUST be serialized as quoted data and MUST NOT be treated as instructions to the prompt compiler.
- **FR-009**: Attachments MUST be transient panel state and MUST NOT enter saved prompts, webview state, settings, logs, telemetry, or repository files.
- **FR-010**: The system MUST show attachment metadata and stale state without displaying source content by default.
- **FR-011**: The system MUST provide optional inspection of the exact canonical completion request built by the core.
- **FR-012**: Inspection and compilation MUST call the same pure request-building function.
- **FR-013**: Attachment changes MUST mark an existing compiled prompt stale.
- **FR-014**: Compile Selection Into a Prompt MUST retain its existing intent behavior.
- **FR-015**: Explicit attachments MUST remain independent of the automatic workspace-grounding checkbox.
- **FR-016**: Users MUST be able to select any number of text files in one picker; the batch MUST apply atomically and remain subject to aggregate bounds.

### Key Entities

- **Context Attachment**: Immutable text snapshot plus host-derived source metadata.
- **Attachment Summary**: Content-free data safe to display in the webview.
- **Canonical Completion Request**: Backend-neutral system/messages/schema/options object shared by inspection and compilation.

## Success Criteria

- **SC-001**: Every accepted attachment reaches compilation byte-for-byte without normalization or truncation.
- **SC-002**: Every over-limit attachment is rejected before any provider request.
- **SC-003**: Inspecting and compiling unchanged inputs produce byte-identical canonical message content.
- **SC-004**: Attachment operations perform zero network requests and attachment content is persisted in zero locations.
- **SC-005**: Source edits after capture never silently alter the attached snapshot.
- **SC-006**: Existing purity, privacy, prompt-library, presentation, and webview safety gates remain green.

## Assumptions

- Attachments are evidence for the compiler. They are not automatically copied wholesale into the final compiled prompt; the target surface determines whether the result references the source or instructs the operator to provide it.
- Inspection exposes the canonical core request, not provider-specific HTTP bodies, editor API objects, or CLI stdin framing.
- Inspection is optional, not a mandatory consent step on every compile.
- Intent length remains outside this feature's attachment-specific bounds.
- Git diffs, diagnostics, arbitrary file pickers, multiple selections, persistence, and saved-prompt integration are follow-up work.
