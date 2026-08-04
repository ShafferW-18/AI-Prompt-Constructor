# Feature Specification: Saved Prompt Library

**Feature Branch**: `005-saved-prompt-library`
**Created**: 2026-08-04
**Status**: Accepted
**Input**: Save, reuse, rename, duplicate, and delete compiled prompt specifications.

## User Scenarios & Testing

### User Story 1 - Save and reuse a prompt (Priority: P1)

After compiling and editing a useful prompt, the operator can save it and load it in a later panel or workspace without another model request.

**Acceptance Scenarios**:

1. **Given** a valid displayed prompt, **When** it is saved and the panel is reopened, **Then** it appears in the library.
2. **Given** a saved prompt, **When** it is loaded, **Then** its specification, intent, and target are restored and rendered locally.
3. **Given** edited unsaved work, **When** another prompt is loaded, **Then** replacement requires confirmation.

### User Story 2 - Maintain saved prompts (Priority: P2)

The operator can rename and delete entries, update the loaded entry, or save it as a new entry.

**Acceptance Scenarios**:

1. **Given** a loaded entry, **When** Save is used after editing, **Then** that entry is updated.
2. **Given** a loaded entry, **When** Save as new is used, **Then** a distinct entry is created.
3. **Given** an entry, **When** Rename or Delete is chosen, **Then** the library changes only after explicit host UI confirmation/input.

### Edge Cases

- A malformed stored entry is skipped while valid entries remain available.
- A future library schema version is reported and never overwritten.
- Unknown, stale, or hostile entry IDs change nothing.
- A removed target preset falls back safely while retaining the stored target axes.
- Library mutations are unavailable during compilation.

## Requirements

### Functional Requirements

- **FR-001**: The system MUST persist saved prompts locally across panel and workspace lifetimes.
- **FR-002**: Each saved prompt MUST contain a stable ID, name, validated `PromptSpec`, original intent and target, and creation/update timestamps.
- **FR-003**: The persisted library MUST have an explicit schema version.
- **FR-004**: Every stored specification MUST be validated before rendering or editing.
- **FR-005**: Loading MUST restore intent and target and MUST issue zero model requests.
- **FR-006**: Save MUST update the loaded entry; Save as new MUST create a distinct entry.
- **FR-007**: Users MUST be able to rename and delete entries.
- **FR-008**: Loading MUST warn before discarding edits to the current prompt.
- **FR-009**: The webview MUST request library operations by ID and MUST NOT supply authoritative stored specifications.
- **FR-010**: Library writes MUST be serialized so concurrent operations cannot lose an update.
- **FR-011**: One malformed entry MUST NOT make valid entries unavailable.
- **FR-012**: A storage version newer than the extension understands MUST NOT be modified.
- **FR-013**: The library MUST remain local; it MUST NOT use Settings Sync, repository files, telemetry, or network access.

### Key Entities

- **Saved Prompt**: A named, reusable validated specification plus the intent and target that shaped it.
- **Prompt Library**: A versioned collection of saved prompts.
- **Loaded Entry**: The library entry currently represented by the retained panel prompt, if any.

## Success Criteria

- **SC-001**: Save, load, rename, and delete complete without a model or network request.
- **SC-002**: A loaded prompt renders byte-identically to rendering its saved specification for its saved target.
- **SC-003**: Valid entries remain usable when another stored entry is malformed.
- **SC-004**: Reopening the panel or changing workspaces retains the same local library.
- **SC-005**: Existing architecture, privacy, presentation, and webview gates remain green.

## Assumptions

- Storage is VS Code `globalState`, local to the extension host. Remote hosts therefore have their own library.
- Sync, import/export, repository sharing, tags, search, and version history are follow-up features.
- Names need not be unique; stable IDs define identity.
- Provider/model metadata is retained only to explain provenance and has no effect on loading.
