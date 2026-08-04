# Research: Workflow Context

## D1 - Git integration

**Decision**: Activate the built-in `vscode.git` extension and consume a narrow local v1 API contract. Do not spawn Git.

**Rationale**: Correct remote/container behavior, no PATH or shell surface, and alignment with VS Code SCM state.

## D2 - Git scope

**Decision**: Staged and unstaged patches are distinct attachments; Both captures them atomically. Untracked files are excluded.

## D3 - Diagnostics

**Decision**: Capture current-file or workspace errors/warnings from `vscode.languages.getDiagnostics`, no source excerpts, sorted deterministically, capped at 200 records with explicit omission count.

## D4 - Recipes

**Decision**: Static recipe table seeds intent and suggests attachments. It never captures or compiles automatically and recipe identity is not persisted.

## D5 - Bounds

**Decision**: Reuse existing per-item and aggregate content limits. Reject Git patches whole; diagnostics filter by record count before enforcing content bounds.
