# Phase 1 Data Model: Provider Breadth

**Feature**: `002-provider-breadth` | **Date**: 2026-07-31

Additions and changes to the model established in
[feature 001](../001-prompt-compiler/data-model.md). Nothing here replaces an
existing entity; `PromptSpec`, `Target`, and `RepoContext` are untouched.

---

## Flow

```text
preference ──→ resolveProvider
                    │
                    ├─ 1. LocalCliProvider   ← resolveTool(preset) → ResolvedTool
                    ├─ 2. VsCodeLmProvider   ← any vendor, optional family pin
                    └─ 3. AnthropicProvider  ← SecretStorage key
                                  │
                                  ▼
                        LlmProvider (unchanged interface)
```

The `LlmProvider` interface does **not** change. That is the point: a local
process satisfies the existing contract as readily as an HTTP call. Had this
feature required widening the interface, that would have been evidence the
interface was wrong.

---

## `PromptDelivery`

How a tool receives its prompt. Data, because tools differ and the spawn path
must not branch on which tool it is.

| Value | Meaning |
|---|---|
| `stdin` | Write the prompt to standard input, then close it. Default. |
| `argv` | Append the prompt as the final command-line argument. |

`stdin` is the default and the only one verified (`claude -p`, measured).
`argv` exists so a tool that only accepts arguments is supportable without a
code change, but carries the argv-length limitation FR-005 warns about.

## `CliPreset`

Pure data. Adding support for a new AI command-line tool is a row here and
nothing else — the property SC-007 measures.

| Field | Type | Notes |
|---|---|---|
| `id` | `string` | Stable identifier, e.g. `claude-code` |
| `label` | `string` | Shown in settings and the status line |
| `command` | `string` | Executable name, resolved to a path at runtime |
| `args` | `string[]` | Fixed arguments, e.g. `['-p']` |
| `promptDelivery` | `PromptDelivery` | How the prompt reaches the tool |
| `authFailurePatterns` | `RegExp[]` | Match stderr to distinguish "not signed in" from a generic failure. **Unverified** — see research D7 |
| `signInHint` | `string` | Command to suggest when auth fails, e.g. `claude` |

**Launch set**: `claude-code`, `codex`, `opencode`, plus the pseudo-preset
`custom`, which draws `command` and `args` from user settings.

**Validation**: ids unique; `command` non-empty; a configured preset id that does
not resolve falls back to `custom` if a command is set, otherwise reports
not-configured rather than throwing.

## `ResolvedTool`

The outcome of locating an executable. Carries *how* it was found so the
diagnostic can explain itself.

| Field | Type | Notes |
|---|---|---|
| `preset` | `CliPreset` | What we were looking for |
| `path` | `string \| undefined` | Absolute path, or undefined if not found |
| `foundBy` | `'configured' \| 'path' \| 'known-dir' \| 'not-found'` | Which tier succeeded |
| `searched` | `string[]` | Every location examined, in order |

`searched` is populated even on success. A user asking "why did it pick *that*
one" deserves an answer, not just a yes/no.

## `ToolDetectionReport`

What the **Detect AI CLIs** command renders: one `ResolvedTool` per known preset,
plus the effective `PATH` the extension inherited. The inherited `PATH` is the
single most useful diagnostic datum, because the whole class of bug this feature
guards against is the editor having a different one than the user's shell.

---

## Changes to existing types

### `CompileErrorKind` — one addition

| Kind | Status | Meaning for a CLI backend |
|---|---|---|
| `no-backend` | reused | Tool not installed, or resolved to nothing |
| `unauthorized` | reused | Tool ran and reported an authentication failure |
| `backend-failed` | **NEW** | Tool ran, exited non-zero, cause not identifiable |
| `timeout` | reused | Exceeded the budget; child was killed |
| `cancelled` | reused | User aborted; child was killed |
| `malformed-output` | reused | Tool succeeded but output was not a usable spec |

Deliberately **not** adding CLI-specific kinds. The taxonomy describes *cause
classes*, and "the backend isn't there" is the same class whether it is a
missing executable or an absent model. Adding `cli-not-found` alongside
`no-backend` would make the UI branch on backend type, which is what
Principle II exists to prevent.

### `CompileError` — one optional field

| Field | Type | Notes |
|---|---|---|
| `remedy` | `{ label, command } \| undefined` | **NEW.** A concrete action the user can take |

Lets the panel offer *"Run `claude` to sign in"* as a button rather than burying
the instruction in prose. Optional, so existing errors are unaffected.

---

## Settings added

| Setting | Default | Purpose |
|---|---|---|
| `promptConstructor.provider` | `auto` | Extended: `auto \| local-cli \| copilot \| anthropic` |
| `promptConstructor.localCli.preset` | `claude-code` | Which tool to invoke |
| `promptConstructor.localCli.path` | *(empty)* | Absolute path override; skips all searching |
| `promptConstructor.localCli.command` | *(empty)* | Used when preset is `custom` |
| `promptConstructor.localCli.args` | `[]` | Used when preset is `custom` |
| `promptConstructor.copilot.family` | *(empty)* | Unchanged, but now a filter over all vendors rather than Copilot only |

---

## Child process lifecycle

The part most likely to be subtly wrong, so it is specified rather than left to
implementation.

```text
spawn (detached: own process group)
   │
   ├─ write prompt to stdin ──→ end stdin      (D1: enables input, forbids prompting)
   ├─ collect stdout                            (the result)
   ├─ collect stderr                            (logged; classifies auth failure)
   │
   ├─ exit 0        ──→ stdout → extract → validate
   ├─ exit non-zero ──→ match stderr → unauthorized | backend-failed
   └─ abort/timeout ──→ SIGTERM to GROUP → wait ≤2s → SIGKILL to GROUP
```

**Invariants**:
- Standard input is always closed after writing, on every path.
- Signals target the process **group**, never the bare pid — an agentic CLI is
  often a launcher, and killing only the direct child leaves grandchildren
  holding a live model request after the user pressed Cancel.
- Exit code alone never decides success: a tool may write to stderr and still
  exit 0, and that is success.
- No temporary files. The prompt exists only in memory and the pipe.
