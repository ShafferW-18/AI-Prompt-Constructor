# Research: Standalone CLI

## D1 - Backend

**Decision**: Local AI CLIs only. No direct API credentials in v1.

## D2 - Packaging

**Decision**: Keep one repository/package and add `dist/cli.js` exposed primarily as `promptc`, with `apc` as a short alias. Delay workspaces until independent release cycles exist.

## D3 - Repository scan

**Decision**: Deterministic Node traversal under a canonical root, skip symlinks, apply existing exclusions, and share pure summarization policy with VS Code.

## D4 - Output

**Decision**: Markdown by default; `json` returns a versioned result with spec, markdown, target, compiler provenance, and content-free context summaries; `spec` returns PromptSpec only.

## D5 - Errors

**Decision**: Stable exit codes: 0 success, 2 usage/input, 3 no backend, 4 unauthorized, 5 backend/network, 6 malformed output, 7 timeout, 8 filesystem/output, 130 cancellation.
