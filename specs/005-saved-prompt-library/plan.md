# Implementation Plan: Saved Prompt Library

**Branch**: `005-saved-prompt-library` | **Date**: 2026-08-04 | **Spec**: [spec.md](./spec.md)

## Summary

Persist validated prompt specifications in a versioned local library. Pure parsing and operations live in the core; a thin VS Code adapter serializes writes to `globalState`; the existing reducer owns load/replacement decisions and the webview remains an ID-only request surface.

## Technical Context

**Language/Version**: TypeScript 5.7, Node 20+, VS Code 1.95+
**Primary Dependencies**: VS Code Extension API, existing core renderer and validator
**Storage**: `ExtensionContext.globalState`, versioned JSON-serializable envelope
**Testing**: Vitest and `tsc --noEmit`
**Target Platform**: VS Code desktop and remote extension hosts
**Project Type**: VS Code extension with portable core
**Performance Goals**: Local operations appear immediate and issue zero model/network requests
**Constraints**: no `vscode` in core; no sync, repository writes, unsafe DOM APIs, or unvalidated specifications
**Scale/Scope**: Personal prompt library; no imposed entry cap in v1

## Constitution Check

| # | Principle | Design response | Verdict |
|---|---|---|:---:|
| I | Portable Core | Envelope and operations are pure; only the store imports `vscode`. | PASS |
| II | Tool-Agnostic | Stored targets use surface/dialect; no provider control flow. | PASS |
| III | Structured IR | Stored specs pass `parsePromptSpec` before use. | PASS |
| IV | Zero-Config | Local persistence needs no credential. | PASS |
| V | Local and Private | `globalState` only; no sync or egress. | PASS |
| VI | Testable Core | Parsing, mutations, and reducer decisions are Node-testable. | PASS |
| VII | Executable Governance | Version/corruption/protocol rules receive tests before integration. | PASS |

**Post-design result**: PASS, 7 of 7.

## Project Structure

```text
src/core/promptLibrary.ts
src/extension/promptLibraryStore.ts
src/core/panelState.ts
src/extension/panel.ts
media/panel.js
media/panel.css
test/promptLibrary.test.ts
test/panelState.test.ts
specs/005-saved-prompt-library/
```

**Structure Decision**: Preserve the core-to-adapter dependency direction. The store transports unknown data; the core decides what is valid and what each operation means.
