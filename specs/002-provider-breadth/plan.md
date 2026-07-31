# Implementation Plan: Provider Breadth

**Feature**: `002-provider-breadth` | **Git branch**: `002-provider-breadth` | **Date**: 2026-07-31 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/002-provider-breadth/spec.md`

## Summary

Add a third backend that invokes an already-authenticated AI command-line tool
as a child process, make it the first attempt under automatic preference, and
stop filtering editor-provided models to a single hardcoded vendor.

The architectural bet is that this needs **no new abstraction**. `LlmProvider`
already has exactly the right shape: give it a prompt, get back raw text, declare
whether you can constrain decoding. A local process satisfies that contract as
readily as an HTTP call. If this feature required widening the interface, that
would be evidence the interface was wrong — it does not.

The genuinely hard parts are not the model call. They are locating an executable
from a process that may have inherited a minimal environment, and guaranteeing
no orphaned child survives a cancellation.

## Technical Context

**Language/Version**: TypeScript 5.9, Node 20 (extension host runtime)

**Primary Dependencies**: none added. Child processes use `node:child_process`, path resolution uses `node:fs` / `node:os`. Both are available in every host that can run the core, so neither breaches Constitution I.

**Storage**: unchanged. `SecretStorage` for the optional API key only. The CLI backend stores nothing — the invoked tool owns its own session.

**Testing**: `vitest`. The CLI provider is tested against a **fake executable** (a small script that echoes fixtures, hangs, exits non-zero, or prints prose) rather than against a real AI tool, so the suite stays hermetic and fast.

**Target Platform**: VS Code ^1.95.0. Process handling must work on Linux, macOS, and Windows; the kill strategy differs by platform and is the main portability risk.

**Performance Goals**: CLI backend median ≤25s, p90 ≤45s (SC-003, superseding feature 001's single budget). Tool resolution must add ≤100ms and is cached per session. Cancellation must terminate the child within 2s (SC-004).

**Constraints**: no credential reading (Constitution IV, v1.1.0). No orphan processes. Prompt delivery must not depend on argv length. Standard input closed after writing so an interactive tool cannot block.

**Scale/Scope**: three shipped presets plus a user-specified command; roughly 6 new modules and 5 modified.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

Evaluated against **constitution v1.1.0**, whose Principle IV this feature
prompted. Note the gate text for IV differs from feature 001's plan, which cites
the superseded 1.0.0 wording.

| # | Principle | Gate | Pre-Phase-0 | Post-Phase-1 |
|---|-----------|------|:---:|:---:|
| I | Portable Core (NON-NEGOTIABLE) | No `src/core/**` file imports `vscode`. `node:child_process` and `node:fs` are permitted — they are runtime, not editor host. Enforced by `core-purity.test.ts`. | PASS | PASS |
| II | Tool-Agnostic by Construction | No CLI name in control flow. Presets are data; a new tool is a preset row. Branching is on capability, never on preset id. | PASS | PASS |
| III | Structured IR | Unchanged. The CLI backend returns raw text; extraction and validation are the core's existing responsibility, identical across backends. | PASS | PASS |
| IV | Zero-Config First Run **(v1.1.0)** | A credential-free backend is attempted before any credential is requested — now the CLI, then editor models, then a key. **And**: the extension must not read, copy, or replay another tool's credentials. | PASS | PASS |
| V | Local and Private | No telemetry. The child process inherits a controlled environment; its stdout/stderr are logged but never transmitted. | PASS | PASS |
| VI | Testable Core | The CLI provider is exercised against a fake executable — no network, no editor host, no real AI tool. | PASS | PASS |

**Pre-Phase-0 result**: PASS, 6 of 6. **Complexity Tracking is empty.**

**Post-Phase-1 re-evaluation**: PASS, 6 of 6. Decisions checked against the gates:

- **Principle I under scrutiny.** Putting process spawning in `src/core/` is the
  judgement call of this feature. It passes because `node:child_process` is
  available to every planned host — extension, CLI, MCP server — whereas
  `vscode` is not. The test that enforces I checks for `vscode` specifically,
  which is the correct boundary: the principle is about editor coupling, not
  about purity from all I/O. The existing Anthropic provider already performs
  network I/O from core on the same reasoning.
- **Principle IV, credential clause.** Satisfied structurally rather than by
  discipline: the design never reads a path under another tool's configuration
  directory, and a test asserts no source file references known credential file
  locations.
- **Principle II.** Preset selection resolves to a `{command, args, input mode}`
  record before any execution logic runs, so the spawn path cannot branch on
  which tool it is.

## Project Structure

### Documentation (this feature)

```text
specs/002-provider-breadth/
├── plan.md              # This file
├── research.md          # Phase 0 output
├── data-model.md        # Phase 1 output
├── quickstart.md        # Phase 1 output
├── contracts/
│   └── local-cli.contract.md
├── checklists/
│   └── requirements.md
└── tasks.md             # Phase 2 output (/speckit-tasks — not created here)
```

### Source Code (repository root)

```text
src/
├── core/
│   ├── providers/
│   │   ├── localCli.ts        # NEW  spawn, write stdin, close, collect, kill
│   │   └── cliPresets.ts      # NEW  preset data — adding a tool stops here
│   ├── cliResolve.ts          # NEW  locate an executable; host-agnostic
│   └── providers/types.ts     # MOD  add CLI-specific CompileError kinds
│
└── extension/
    ├── providers/
    │   ├── vscodeLm.ts        # MOD  drop the hardcoded vendor filter
    │   └── resolve.ts         # MOD  CLI-first ordering; forced-backend errors
    ├── config.ts              # MOD  preset, path, args, order settings
    ├── extension.ts           # MOD  register "Detect AI CLIs" command
    └── diagnostics.ts         # NEW  render the tool-detection report

test/
├── helpers/fakeCli/           # NEW  scripts: ok, prose, hang, fail, unauth
├── localCli.test.ts           # NEW  spawn, stdin, exit codes, kill, timeout
├── cliResolve.test.ts         # NEW  explicit path, PATH search, known dirs
├── cliPresets.test.ts         # NEW  preset data integrity
└── no-credential-access.test.ts # NEW  Principle IV clause as a build gate
```

**Structure Decision**: The provider and its resolution logic live in
`src/core/` alongside the Anthropic provider, because both are host-agnostic and
both will be needed by the planned CLI and MCP adapters. Only settings plumbing
and the diagnostic command — which need editor APIs — live in
`src/extension/`.

`test/helpers/fakeCli/` is the load-bearing test decision. Testing against a
real AI CLI would make the suite slow, non-hermetic, network-dependent, and
dependent on the developer's authentication state. A handful of tiny scripts
that reproduce each failure mode deterministically gives better coverage in
milliseconds.

`no-credential-access.test.ts` makes the constitution's new credential clause a
build gate, in the same spirit as `core-purity.test.ts` for Principle I. A
governance rule nobody can violate accidentally is worth more than one everybody
agrees with.

## Complexity Tracking

> **Fill ONLY if Constitution Check has violations that must be justified**

No violations. The Constitution Check passes 6 of 6 at both gates against
v1.1.0, so no complexity justifications are required.
