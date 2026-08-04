# Research: Saved Prompt Library

## D1 - Storage location

**Decision**: Use `ExtensionContext.globalState` without `setKeysForSync`.

**Rationale**: Prompts are reusable across workspaces, work without an open folder, and do not modify repositories. Avoiding sync prevents proprietary context from leaving the host unexpectedly.

**Alternatives considered**: `workspaceState` prevents cross-project reuse; repository files introduce writes, conflicts, trust, and sharing semantics; `SecretStorage` is inappropriate for non-secret structured data.

## D2 - Persisted artifact

**Decision**: Persist `PromptSpec`, intent, target axes and preset hint, timestamps, name, ID, and optional provenance. Do not persist rendered markdown or DOM blocks.

**Rationale**: The specification is the source of truth and deterministic rendering avoids stale derived data.

## D3 - Corruption and versions

**Decision**: Parse unknown storage entry-by-entry. Keep valid entries, report skipped entries, and reject a future envelope version without writing it.

**Rationale**: One bad record must not destroy a personal library; overwriting an unknown future version would be data loss.

## D4 - Webview boundary

**Decision**: The webview sends operation names and IDs only. Naming and destructive confirmation use native host dialogs.

**Rationale**: The host owns authoritative state and accessible modal/input behavior already exists in VS Code.

## D5 - Save semantics

**Decision**: Save updates the loaded entry. Save as new always allocates a new stable ID. Names may duplicate.

**Rationale**: This matches document-style behavior while retaining an explicit duplication path.
