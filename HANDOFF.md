# Handoff

Written 2026-07-31. Everything below was true at commit `a2caa3e`.

## What this is

A VS Code extension that compiles a rough sentence into a fully structured
prompt — role, task, objective, decomposed sections, explicit output format,
constraints, operator notes — targeted at whichever AI tool you'll paste it
into.

The insight worth preserving: **the model fills a schema, it does not write
prose.** A `PromptSpec` object comes back, gets validated, and is rendered to
markdown by a pure function. That is what makes the output checkable instead of
vibes-dependent, and it is why a dialect change can re-render with no model call.

## State

| | |
|---|---|
| Version | 0.2.0, packaged and installed by the owner |
| Features complete | 001 (prompt compiler), 002 (provider breadth) |
| Tests | 199 across 13 files, all passing |
| Branch | `main` |
| Remote | **none** — deliberately local, see Distribution below |

Both features work end to end. The owner compiles daily through the local CLI
backend.

## Run it

```bash
npm install
npm run check      # tsc --noEmit && vitest run  ← the gate
npm run build      # esbuild -> dist/extension.js
npm run vsix       # package an installable .vsix
```

**Node must be on PATH.** It lives under nvm here, which means non-interactive
shells do not see it:

```bash
export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"
```

Debug with **F5**. To actually use it, install the `.vsix` — from the VS Code
integrated terminal, because this is a Mac → Linux Remote-SSH setup and the
extension must land on the remote:

```bash
code --install-extension /path/to/ai-prompt-constructor-0.2.0.vsix
```

## Architecture

```
src/core/        portable engine — NO vscode imports, ever
src/extension/   the VS Code adapter, the only layer importing vscode
media/           webview assets, loaded by URI, never bundled
test/            vitest; helpers/fakeCli holds fake executables
```

`src/extension/` → `src/core/`, one direction only. Node runtime APIs
(`child_process`, `fs`) are fine in core; the rule is about editor coupling, not
I/O purity. Planned MCP and CLI adapters become siblings of `src/extension/`.

Three backends behind one `LlmProvider` interface, tried in this order:

1. **Local CLI** — spawns `claude` / `codex` / `opencode`. No credential enters
   this process; the tool authenticates itself.
2. **Editor models** — `vscode.lm`, any vendor.
3. **Anthropic API** — a key in `SecretStorage`.

## Working agreements

**Spec-driven, via [Spec Kit](https://github.com/github/spec-kit).** Specs are
the source of truth and live in `specs/NNN-name/`. The workflow is
`/speckit-specify` → `/speckit-plan` → `/speckit-tasks` → `/speckit-analyze` →
`/speckit-implement`. Skills are installed in `.claude/skills/` and tracked on
purpose — read them, they are the instructions.

**The constitution is binding.** `.specify/memory/constitution.md`, currently
v1.1.0. Two principles are enforced by tests rather than review:

- `test/core-purity.test.ts` — no `vscode` import under `src/core/`
- `test/no-credential-access.test.ts` — never read another tool's stored
  credentials

If a principle blocks something worth doing, **amend the constitution
explicitly** (that is what v1.1.0 was) rather than working around it.

**Commit messages describe the change, not the people.** No third-person
references to the owner, no personal circumstances. The owner asked for this
directly.

**Identity is repo-local**: `Will Shaffer <will0119.knox@icloud.com>`. Do not
let the global Cisco config leak in.

**Report honestly.** Several success criteria were widened mid-flight because
measurement contradicted an estimate. That is the expected behaviour — say so
and amend the spec, do not quietly miss a number.

## Roadmap

Owner-agreed order. Treat 003+ as provisional; real usage should reorder it.

| # | Feature | Why |
|---|---|---|
| **003** | Editable spec + live re-render | Edit role/sections/format and re-render with **zero model calls** — rendering is already pure. Highest value per unit of work, especially since a CLI compile costs ~43s |
| 004 | Prompt library | Persist **specs**, not rendered strings, so a saved prompt can be re-targeted |
| 005 | CLI + MCP adapters | The honest test of the portable-core bet; MCP means using this from inside Claude Code |
| 006 | Eval harness | Nothing currently measures whether a prompt is *good* — only that it is structurally complete |

Permanently out of scope: subscription OAuth. There is no sanctioned
third-party mechanism, and the alternative — reusing a first-party client's
stored tokens — is prohibited by the constitution.

## Open items in 002

Four tasks in `specs/002-provider-breadth/tasks.md`, all requiring a GUI
session, none blocking: **T020** (detection report, minimal-env launch),
**T026** (backend forcing), **T028** (failure messages), **T029** (privacy
gates via `strace`).

## Known gaps

- **Auth-failure patterns are unverified.** Telling "not signed in" from
  "failed" means matching stderr, and the owner's CLI is signed in, so that path
  was never observed. Patterns **fail open** — an unmatched auth error degrades
  to `backend-failed`, vaguer but never wrong. Keep that direction.
- **Only `claude-code` is a verified preset.** `codex` and `opencode` were
  written from documentation. `CliPreset.verified` records this and a test
  enforces it; do not flip a flag without measuring.
- **Latency margin is thin.** CLI median measured 43.3s against a ≤45s budget
  (n=7). Left tight on purpose so a regression is visible. A larger repo or
  slower machine will breach it.
- **Windows is untested.** Process-group termination uses `kill(-pid)` with a
  `taskkill` fallback that has never run.

## Traps this project already fell into

Each of these cost real time. They are fixed; do not reintroduce them.

1. **PATH is not what you think.** A desktop-launched editor inherits a minimal
   environment. `npm: command not found` in a task, nvm invisible to
   non-interactive shells, and a `#!/usr/bin/env node` shebang in test fixtures
   all had the same root cause. `src/core/cliResolve.ts` exists because of it.
2. **Never cache a resolved symlink target.** `claude` points into a
   version-pinned directory; caching the target breaks on self-update. Invoke
   the link, report the target.
3. **Kill the process group, not the pid.** Agentic CLIs are launchers. A
   surviving grandchild holds a model request open after cancellation. The
   `spawner` fake proves this — it was mutation-tested, and a naive kill makes
   it fail.
4. **Bound the right thing.** The workspace scan was capped at 400 files to
   protect latency. Scanning 1,460 files costs the same 24ms, and the cap
   undercounted a repo's primary language by 75%. Only aggregates reach the
   prompt, never the file list — a test asserts that.
5. **Verify APIs against installed types, not memory.** The declared
   `@anthropic-ai/sdk ^0.68.0` predated `output_config`, which the whole design
   depends on. Current is `0.115.0`. Read `node_modules` before writing.

## Distribution

No remote configured. The owner's `gh` is authenticated to a Cisco
enterprise-managed account that cannot push to personal namespaces; publishing
personally needs a second account. Commits are already authored to the personal
address, so attribution is correct whichever way it goes.

To move the repository elsewhere:

```bash
git bundle create ../prompt-constructor.bundle --all
```

One file, full history and branches, cloneable on the other side. A zip would
lose it.
