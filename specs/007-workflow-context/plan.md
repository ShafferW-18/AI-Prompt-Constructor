# Implementation Plan: Workflow Context

**Branch**: `007-workflow-context` | **Date**: 2026-08-04 | **Spec**: [spec.md](./spec.md)

## Summary

Extend explicit context with discriminated Git and diagnostics snapshots, captured through thin VS Code adapters and validated/formatted by the portable core. Add declarative workflow recipes that seed intent without hidden capture or compilation.

## Technical Context

**Language/Version**: TypeScript 5.7, Node 20+, VS Code 1.95+
**Dependencies**: Existing extension APIs; optional built-in `vscode.git` API
**Storage**: None added
**Testing**: Vitest, TypeScript, static governance tests
**Performance**: Local capture/formatting under 100ms excluding Git extension activation
**Constraints**: Existing 32k character / 128k aggregate bound; 200 diagnostics maximum

## Constitution Check

| # | Principle | Design response | Verdict |
|---|---|---|:---:|
| I | Portable Core | Formatting, validation, recipes, and state decisions remain free of `vscode`. | PASS |
| II | Tool-Agnostic | Recipes and attachment kinds are data; compiler control flow remains target-axis based. | PASS |
| III | Structured IR | Output still crosses the single PromptSpec validator. | PASS |
| IV | Zero-Config | Git/Problems are optional local capabilities. | PASS |
| V | Local and Private | Capture is explicit, bounded, inspectable, transient, and backend-only. | PASS |
| VI | Testable Core | Git/diagnostics formatting and recipe decisions are Node-testable. | PASS |
| VII | Executable Governance | Add gates for host-only payloads and no persistence/logging. | PASS |

**Post-design result**: PASS, 7 of 7.

## Project Structure

```text
src/core/workflowRecipes.ts
src/core/gitDiffAttachments.ts
src/core/diagnosticAttachments.ts
src/core/contextAttachments.ts
src/extension/gitAttachments.ts
src/extension/problemAttachments.ts
src/core/panelState.ts
src/extension/panel.ts
src/extension/extension.ts
media/panel.js
media/panel.css
test/*Attachments.test.ts
test/workflowRecipes.test.ts
```
