# Implementation Plan: Standalone CLI

**Branch**: `008-standalone-cli` | **Date**: 2026-08-04 | **Spec**: [spec.md](./spec.md)

## Summary

Expose the portable compiler through a bundled Node CLI using local authenticated AI tools. Extract repository summarization policy into core, add a deterministic Node scanner, and define stable CLI output/exit contracts without changing VS Code behavior.

## Technical Context

**Language**: TypeScript 5.7 / Node 20
**Dependencies**: Existing runtime dependencies only
**Storage**: None in v1
**Testing**: Vitest plus packaged child-process smoke tests
**Build**: CJS extension bundle and executable CJS CLI bundle

## Constitution Check

| # | Principle | Design response | Verdict |
|---|---|---|:---:|
| I | Portable Core | CLI is a host adapter over existing core; no VS Code dependency. | PASS |
| II | Tool-Agnostic | Targets and local CLI presets remain declarative tables. | PASS |
| III | Structured IR | Compile/render/validate use the existing PromptSpec validator. | PASS |
| IV | Zero-Config | Uses already-authenticated local clients and reads no credentials. | PASS |
| V | Local and Private | Explicit roots/attachments, no telemetry, canonical inspection. | PASS |
| VI | Testable Core | Parser, scanner, output, and exit mapping are Node-testable. | PASS |
| VII | Executable Governance | Add packaged CLI, root-containment, and no-secret-argument gates. | PASS |

## Structure

```text
src/core/index.ts
src/core/repoSummary.ts
src/cli/main.ts
src/cli/args.ts
src/cli/repoContext.ts
src/cli/providerResolver.ts
src/cli/git.ts
test/cli*.test.ts
```
