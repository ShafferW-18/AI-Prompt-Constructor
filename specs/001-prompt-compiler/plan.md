# Implementation Plan: Prompt Compiler

**Feature**: `001-prompt-compiler` | **Git branch**: `worktree-prompt-constructor-mvp` | **Date**: 2026-07-31 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/001-prompt-compiler/spec.md`

## Summary

Compile a free-form human intent into a validated `PromptSpec` — role, task,
objective, context, sections, output format, constraints, usage notes — and
render it deterministically to markdown in the idiom of a chosen target AI tool.

The technical approach is a **compiler with a real intermediate representation**
rather than a text-to-text rewrite. A model is asked to *populate a schema*, not
to *write a better prompt*; that turns an open-ended generation problem into a
validated one, and makes per-dialect rendering a deterministic pure function.
Two model backends sit behind one narrow interface: the VS Code Language Model
API (the user's existing Copilot entitlement, no credential) is tried first, with
the Anthropic API as fallback. Optional workspace grounding supplies real paths
so generated prompts cite directories that exist instead of plausible guesses.

## Technical Context

**Language/Version**: TypeScript 5.7, targeting Node 20 (the VS Code extension host runtime)

**Primary Dependencies**: `@anthropic-ai/sdk` (fallback backend); VS Code Language Model API (`vscode.lm`, host-provided, no package); `esbuild` (bundling); `vitest` (unit tests)

**Storage**: VS Code `SecretStorage` for the optional API credential only. No database, no on-disk cache, no persistence of intents or compiled prompts (per spec Assumptions).

**Testing**: `vitest` for everything under `src/core/` using a fake provider; the Extension Development Host for manual adapter verification. No network in the automated suite.

**Target Platform**: VS Code `^1.95.0` on Linux, macOS, and Windows desktop.

**Project Type**: Editor extension wrapping a portable library. The library is the product; the extension is its first adapter.

**Performance Goals**: Median compile ≤ 15 s, 90th percentile ≤ 30 s (SC-003). Workspace scan bounded and off the UI thread. Meta-prompt prefix byte-stable so provider-side prompt caching applies from the second compile onward.

**Constraints**: `src/core/**` contains zero `vscode` imports (Constitution I, non-negotiable). No telemetry, no network egress beyond the configured backend (Constitution V). Credential in `SecretStorage` only. Compilation must be cancellable.

**Scale/Scope**: Single user, entirely local. Eight target presets at launch. Workspace scan bounded by a configurable file limit (default 400). One feature; roughly 15 source modules.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| # | Principle | Gate | Pre-Phase-0 | Post-Phase-1 |
|---|-----------|------|:---:|:---:|
| I | Portable Core (NON-NEGOTIABLE) | No file under `src/core/**` imports `vscode` or any host API. Enforced by an automated test that scans core sources, not by convention. | PASS | PASS |
| II | Tool-Agnostic by Construction | No vendor name appears in engine control flow. Branching permitted on `surface` and `dialect` only; presets are data. A new AI tool requires a preset entry and no engine change. | PASS | PASS |
| III | Structured IR | The model populates a `PromptSpec`; prose is never returned directly. Validation runs on both provider paths before any render. Rendering is pure. | PASS | PASS |
| IV | Zero-Config First Run | `vscode.lm` attempted before any credential prompt. No credential requested on activation. Primary command never blocked behind key entry. | PASS | PASS |
| V | Local and Private | Zero telemetry dependencies. Outbound requests only to the configured backend. Collected workspace context user-inspectable before send. | PASS | PASS |
| VI | Testable Core | Compile, render, validate, and target resolution unit-testable with a fake provider, no network, no host. | PASS | PASS |

**Pre-Phase-0 result**: PASS, 6 of 6. No violations, so **Complexity Tracking is empty**.

**Post-Phase-1 re-evaluation**: PASS, 6 of 6. Design decisions checked against the
gates:

- The provider interface is declared in `src/core/providers/types.ts`; the
  `vscode.lm` implementation lives in `src/extension/providers/`. Dependency
  direction is extension → core, never the reverse. Principle I holds.
- Workspace scanning needs host APIs, so it lives in the extension. The core
  consumes a plain `RepoContext` data object that the core itself defines,
  satisfying FR-017 without breaching Principle I.
- Schema-constrained decoding is available on the Anthropic path and not on the
  `vscode.lm` path. Rather than weaken Principle III down to the weaker backend,
  the contract requires *validation* from every provider and *constrained
  decoding* from those capable of it. This is carried as an explicit provider
  capability flag, not an unstated asymmetry.

## Project Structure

### Documentation (this feature)

```text
specs/001-prompt-compiler/
├── plan.md              # This file
├── research.md          # Phase 0 output
├── data-model.md        # Phase 1 output
├── quickstart.md        # Phase 1 output
├── contracts/           # Phase 1 output
│   ├── prompt-spec.schema.json
│   └── provider.contract.md
├── checklists/
│   └── requirements.md
└── tasks.md             # Phase 2 output (/speckit-tasks — not created here)
```

### Source Code (repository root)

```text
src/
├── core/                        # Portable engine — NO vscode imports (Constitution I)
│   ├── target.ts                # Surface × Dialect, presets, capability profiles
│   ├── schema.ts                # PromptSpec types, JSON Schema, validator
│   ├── recipes.ts               # Meta-prompt construction (stable prefix + volatile suffix)
│   ├── render.ts                # PromptSpec → markdown, per dialect. Pure.
│   ├── repo.ts                  # RepoContext type + formatter (host-agnostic)
│   ├── json.ts                  # Fence-tolerant JSON extraction for unconstrained backends
│   ├── compile.ts               # Orchestration: intent → PromptSpec → markdown
│   └── providers/
│       ├── types.ts             # LlmProvider interface + capability flags
│       └── anthropic.ts         # Anthropic backend (constrained decoding, cached prefix)
│
└── extension/                   # VS Code adapter — the only layer importing vscode
    ├── extension.ts             # Activation, command registration
    ├── panel.ts                 # Webview panel host
    ├── repoContext.ts           # Workspace scan → core's RepoContext
    ├── secrets.ts               # SecretStorage credential handling
    ├── config.ts                # Settings access
    └── providers/
        ├── vscodeLm.ts          # Copilot backend via vscode.lm
        └── resolve.ts           # auto | copilot | anthropic selection with fallback

media/                           # Webview assets (loaded by URI, never bundled)
├── panel.css
└── panel.js

test/
├── render.test.ts               # Deterministic rendering, per dialect
├── schema.test.ts               # Validation accepts good / rejects malformed
├── compile.test.ts              # Orchestration against a fake provider
├── target.test.ts               # Preset resolution, surface/dialect behaviour
├── json.test.ts                 # Fence and brace-balance extraction
└── core-purity.test.ts          # Constitution I gate: no vscode import under src/core
```

**Structure Decision**: Two layers with a one-way dependency, `src/extension/`
→ `src/core/`. This is the direct expression of Constitution I and the reason the
planned MCP-server and CLI adapters will not require reimplementation — each
becomes a sibling of `src/extension/` consuming the same core.

`test/core-purity.test.ts` is the executable form of the Principle I gate: it
fails the build if a `vscode` import ever appears under `src/core/`, so the
non-negotiable principle is enforced mechanically rather than by review
discipline.

`media/` sits outside the bundle deliberately — webview assets are loaded by URI
at runtime and must not pass through esbuild.

## Complexity Tracking

> **Fill ONLY if Constitution Check has violations that must be justified**

No violations. The Constitution Check passes 6 of 6 both before Phase 0 and after
Phase 1 design, so no complexity justifications are required.
