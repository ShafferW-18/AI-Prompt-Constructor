# Implementation Plan: Explicit Context Attachments

**Branch**: `006-explicit-context-attachments` | **Date**: 2026-08-04 | **Spec**: [spec.md](./spec.md)

## Summary

Add host-captured, immutable selection and current-file snapshots as a separate context channel. Pure core code validates/counts/serializes attachments and builds the canonical completion request; the VS Code adapter captures editor content and observes source changes; the reducer owns lifecycle and staleness; the webview requests actions and receives content-free summaries.

## Technical Context

**Language/Version**: TypeScript 5.7, Node 20+, VS Code 1.95+
**Primary Dependencies**: Existing core compiler, VS Code text editor API
**Storage**: None; panel-lifetime memory only
**Testing**: Vitest, TypeScript, static governance gates
**Target Platform**: VS Code desktop and remote extension hosts
**Performance Goals**: Attachment validation and request inspection under 100ms for accepted bounds
**Constraints**: explicit opt-in; 8k/32k selection and 32k/128k file/aggregate limits; no persistence or logging of content
**Scale/Scope**: Two attachment slots, one current selection and one current file

## Constitution Check

| # | Principle | Design response | Verdict |
|---|---|---|:---:|
| I | Portable Core | Model, validation, serialization, request building, and state decisions remain free of `vscode`. | PASS |
| II | Tool-Agnostic | Attachment meaning is shaped by target surface capabilities, never preset/vendor IDs. | PASS |
| III | Structured IR | Attachments inform generation; output still crosses the single `PromptSpec` validator. | PASS |
| IV | Zero-Config | No credential or setup is introduced. | PASS |
| V | Local and Private | Capture is explicit, bounded, inspectable, transient, and sent only to the configured backend. | PASS |
| VI | Testable Core | Limits, serialization, request equality, and lifecycle decisions receive Node-only tests. | PASS |
| VII | Executable Governance | Add gates proving content is absent from persistence/logging and requests carry no webview-authored source. | PASS |

**Post-design result**: PASS, 7 of 7.

## Project Structure

```text
src/core/contextAttachments.ts
src/core/compile.ts
src/core/recipes.ts
src/core/panelState.ts
src/core/staleness.ts
src/extension/panel.ts
media/panel.js
media/panel.css
test/contextAttachments.test.ts
test/compile.test.ts
test/recipes.test.ts
test/panelState.test.ts
test/context-privacy.test.ts
specs/006-explicit-context-attachments/
```

**Structure Decision**: Attachments remain distinct from `RepoContext` because source content has different consent, provenance, bounds, lifecycle, and privacy obligations than automatic names-and-paths grounding.
