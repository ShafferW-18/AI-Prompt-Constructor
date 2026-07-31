# Contract: Local CLI Backend

**Feature**: `002-provider-breadth` | **Date**: 2026-07-31

Implements the existing [`LlmProvider`](../../001-prompt-compiler/contracts/provider.contract.md)
interface without extending it. Lives in `src/core/providers/localCli.ts`
because it needs only Node runtime APIs, so the planned CLI and MCP adapters
inherit it.

```ts
capabilities = { supportsConstrainedDecoding: false }
```

False because a subprocess cannot be constrained to a JSON schema. The core's
fence-tolerant extraction and validation therefore apply, exactly as they do for
the editor-model backend. Validation runs regardless of backend — that obligation
is unchanged.

---

## Obligations

### 1. Never touch another tool's credentials

The extension MUST NOT read, copy, or replay credentials belonging to the
invoked tool. Authentication is entirely the child process's responsibility.

This is Constitution v1.1.0 Principle IV, and it is the reason this feature
exists in this shape rather than as a subscription-login integration. The
permitted relationship is composition: we start the vendor's own client, it
authenticates itself, and no credential enters this process. Reading
`~/.claude/.credentials.json`, `~/.codex/auth.json`, or any equivalent is
prohibited regardless of how convenient it would be.

Enforced by `test/no-credential-access.test.ts`, not by review.

### 2. Deliver the prompt on stdin, then close it

Write the prompt to the child's standard input and end the stream immediately.

Two requirements collapse into this one mechanism. FR-005 forbids depending on
argv length limits. FR-004 requires that a tool attempting to prompt
interactively fail fast — and after EOF it cannot prompt, because there is
nothing left to read.

Standard input MUST be closed on every path, including error paths. A preset
declaring `promptDelivery: 'argv'` is the documented exception and inherits the
argv limitation.

### 3. Kill the process group

On cancellation or timeout, signal the child's **process group** — `kill(-pid)`
on POSIX, `taskkill /T /F` on Windows — escalating `SIGTERM`, then `SIGKILL`
after a grace period bounded by the 2-second SC-004 budget.

Signalling the bare pid is insufficient and is the failure this obligation
exists to prevent. Agentic CLIs are frequently launchers; a grandchild that
survives cancellation keeps a model request open and consumes quota invisibly.
Spawn detached so the child leads its own group.

### 4. Classify the exit honestly

| Condition | Reported kind | Notes |
|---|---|---|
| Executable not found | `no-backend` | Determined at resolution, before spawning |
| Exit 0, non-empty stdout | success | stderr output is **not** failure |
| Exit non-zero, stderr matches an auth pattern | `unauthorized` | Carries a `remedy` naming the sign-in command |
| Exit non-zero, otherwise | `backend-failed` | Includes truncated stderr |
| Exit 0, empty or unparseable stdout | `malformed-output` | Core's extraction decides this, not the provider |
| Killed by our own signal | `cancelled` or `timeout` | Distinguished by which fired |

A tool writing to stderr while exiting 0 is success. Treating stderr as failure
would break every tool that logs progress there.

**Known gap**: auth-failure patterns are unverified — the owner's CLI is signed
in, so that path could not be observed. A pattern that fails to match degrades
an auth error into `backend-failed`, which is vaguer but never wrong. Patterns
must fail open in that direction, never the other.

### 5. Return raw text

As with every provider: no parsing, no repair, no validation. Return stdout
verbatim so behaviour is identical across backends and testable without one.

---

## Resolution contract

`resolveTool(preset)` → `ResolvedTool`, searching in order:

1. **Configured absolute path** — used directly, no search. Reported as
   `foundBy: 'configured'`.
2. **Inherited `PATH`** — reported as `foundBy: 'path'`.
3. **Known install directories** — `~/.local/bin`, `/usr/local/bin`,
   `/opt/homebrew/bin`, `/snap/bin`, `~/.bun/bin`, `~/.deno/bin`, and active
   Node version-manager bin directories. Reported as `foundBy: 'known-dir'`.

Tier 3 exists because a desktop-launched editor inherits a minimal environment
while the developer's shell has a `PATH` assembled by their profile. This
project has shipped that exact bug twice. On the owner's machine `claude` lives
in `~/.local/bin`, which is added by `~/.bashrc` and is therefore invisible to a
desktop-launched editor.

Symlinks and wrapper scripts MUST be followed. Every location examined is
recorded in `searched`, on success as well as failure — "why did it pick that
one" deserves an answer.

Results are cached per session; the diagnostic command bypasses the cache.

---

## Test doubles

`test/helpers/fakeCli/` provides executables reproducing each contract branch
deterministically, with no network, no authentication, and no real AI tool:

| Fake | Behaviour | Proves |
|---|---|---|
| `ok` | Valid JSON on stdout, exit 0 | Happy path |
| `fenced` | JSON in a code fence | Extraction tolerance |
| `prose` | JSON wrapped in commentary | Extraction tolerance |
| `noisy` | Writes stderr, valid JSON, exit 0 | stderr is not failure |
| `unauth` | Auth message on stderr, exit 1 | Auth classification |
| `fail` | Generic error, exit 2 | `backend-failed` |
| `hang` | Sleeps forever | Timeout kills it |
| `spawner` | Starts a child, both hang | **Process-group kill; no orphans** |
| `needs-input` | Reads stdin until EOF then errors if empty | stdin is closed |

`spawner` is the important one. Process-group termination is the single most
likely thing in this feature to be subtly wrong, and it is the only way to prove
SC-004 automatically rather than by manual inspection.
