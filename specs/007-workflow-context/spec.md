# Feature Specification: Workflow Context

**Feature Branch**: `007-workflow-context`
**Created**: 2026-08-04
**Status**: Accepted
**Input**: Add explicit Git diff and Problems attachments plus workflow intent starters.

## User Scenarios & Testing

### User Story 1 - Review actual changes (Priority: P1)

The operator explicitly attaches staged, unstaged, or both Git patches and compiles a review prompt grounded in those exact changes.

### User Story 2 - Debug editor problems (Priority: P2)

The operator explicitly attaches current-file or workspace errors and warnings as a deterministic snapshot without reading source files implicitly.

### User Story 3 - Start common workflows (Priority: P3)

The operator seeds the intent with Review changes, Debug problems, Write tests, Explain code, or Plan implementation. Recipes never attach or compile automatically.

## Requirements

- **FR-001**: Git capture MUST offer staged, unstaged, and both.
- **FR-002**: Git capture MUST use the built-in VS Code Git extension API and degrade gracefully when unavailable.
- **FR-003**: Empty and oversized patches MUST be rejected without changing attachments.
- **FR-004**: Untracked files MUST be explicitly documented as excluded.
- **FR-005**: Diagnostics capture MUST offer current-file and workspace scopes.
- **FR-006**: Diagnostics MUST include errors and warnings only, sorted deterministically.
- **FR-007**: Diagnostics MUST include at most 200 records and state omission counts.
- **FR-008**: Diagnostics capture MUST NOT read source excerpts.
- **FR-009**: Git and diagnostics snapshots MUST obey existing aggregate content limits and remain transient.
- **FR-010**: Source changes MUST mark matching snapshots stale without recapture.
- **FR-011**: Five workflow recipes MUST be declarative core data.
- **FR-012**: Applying a recipe MUST seed intent only, preserve attachments, and never compile.
- **FR-013**: Replacing non-empty work with a recipe MUST require confirmation.
- **FR-014**: The webview MUST send only recipe IDs and capture actions, never patch or diagnostic data.
- **FR-015**: A Start Workflow command MUST expose recipes in the command palette.

## Success Criteria

- **SC-001**: Accepted Git patches reach canonical inspection byte-for-byte.
- **SC-002**: Diagnostics formatting is deterministic for identical inputs.
- **SC-003**: Git/Problems capture and recipe selection issue zero model requests.
- **SC-004**: No patch or diagnostic content enters saved prompts, settings, logs, or webview state.
- **SC-005**: Existing architecture, privacy, presentation, and packaging gates remain green.

## Assumptions

- Untracked files are excluded; attach them as files or stage them.
- Branch/ref comparison, source excerpts, hints/information, related diagnostics, recipe customization, and automatic capture are follow-up work.
- The built-in Git API receives live-host verification because it is not part of `@types/vscode`.
