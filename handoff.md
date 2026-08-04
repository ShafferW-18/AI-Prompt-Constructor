# Handoff — AI Prompt Constructor

**State at handoff**: `main` @ `f2f6146`, version **0.4.3**, `npm run check` green
(521 tests, 21 files). Working tree clean. **No git remote** — everything is local.

A `HANDOFF.md` existed once and was deliberately removed (`f559a3d`). This one is
recreated on request; delete it again rather than letting it rot, because a stale
handoff is worse than none.

---

## What this is

A VS Code extension that turns a rough sentence of intent into a structured,
role-framed prompt aimed at a specific AI tool. TypeScript, bundled with esbuild,
packaged as a `.vsix`. **Not on the Marketplace** — install is sideload only, which
is why breaking configuration changes have been acceptable so far.

It compiles via one of three backends, tried in order: a local AI CLI you have
already signed in to, your editor's own language models, or the Anthropic API. The
first two need no credential. `opencode` is itself one of the supported local-CLI
presets, so you can point the extension at the same tool you are working with.

## Orient yourself in this order

1. **`.specify/memory/constitution.md`** — seven principles, currently v1.2.0. Not
   aspirational: four of them are enforced by tests that fail the build. Read this
   first or you will fight it later.
2. **`README.md`** — user-facing behaviour, settings, troubleshooting.
3. **`specs/00N-*/spec.md`** — one directory per feature, 001 through 004. The
   reasoning behind every decision is in these, not in commit messages alone.
4. **`CHANGELOG.md`** — what shipped and why, newest first.

## Running it

```bash
npm install                 # required; see the worktree trap below
npm run check               # tsc --noEmit && vitest run  ← the one to run
npm run build               # esbuild bundle to dist/
npm run vsix                # check + production bundle + package a .vsix
```

`npm run check` is the gate. Run it before and after every change. It is fast
(~3 s), so there is no excuse for a broken intermediate commit.

There is no lint step and no formatter config — match the surrounding style by
reading it.

## The architecture rule that matters most

**Principle I, non-negotiable and unrecoverable.** `src/core/` must never import
`vscode`:

- **`src/core/`** — the engine. Pure. Compilation, the prompt schema, rendering,
  target presets, panel state as a reducer, configuration *policy*. Must run in a
  plain Node process with no editor present.
- **`src/extension/`** — the adapter. Owns the webview, commands, secret storage,
  workspace scanning, and every configuration read and write. Depends on the core;
  never the reverse.

`test/core-purity.test.ts` walks `src/core/` and fails on any `vscode` import,
including dynamic ones. The stated rationale is that MCP and CLI adapters are
planned, and one stray import forces a rewrite for every future surface.

The practical corollary, and the lesson of the last two bug fixes: **anything that
can be pure should be, because the adapter has no unit tests.** Both bugs fixed in
0.4.1–0.4.3 survived for two features apiece purely because they sat in
`src/extension/`. When you fix something there, ask what part of it is a decision
and move that part into the core with a test.

## The seven principles, briefly

| # | Principle | What it means in practice |
|---|---|---|
| I | **Portable Core** (non-negotiable) | No `vscode` in `src/core/`. Gated. |
| II | **Tool-Agnostic by Construction** | No vendor name in engine control flow. A new tool is a row in a table, never a branch. Targets are two orthogonal axes — *surface* and *dialect* — not a list of products. |
| III | **Structured IR** | Everything goes through the validated `PromptSpec`. One validator, and no path bypasses it. |
| IV | **Zero-Config First Run** | Nothing prompts for a credential. The extension works on install. |
| V | **Local and Private** | No telemetry, ever. The only egress is the model backend the user already configured. Names and paths only from the workspace, never file contents (one exception: a short excerpt of `AGENTS.md`/`CLAUDE.md`). |
| VI | **Testable Core** | Logic lives where a test without an editor host can reach it. |
| VII | **Executable Governance** | A rule worth having is a rule worth failing the build over. |

## Gates that will bite you

These are ordinary-looking tests that encode rules. Read the failure message — they
are written to tell you what to do.

- **`core-purity.test.ts`** — no `vscode` import under `src/core/`.
- **`no-credential-access.test.ts`** — the extension must never read another tool's
  credential files. Composition, not credential reuse.
- **`webview-safety.test.ts`** — no `innerHTML`, `outerHTML`,
  `insertAdjacentHTML`, `document.write`, `eval`, or `new Function` anywhere in
  `media/`. Build DOM with `createElement` and assign text via `textContent`. Also
  asserts every CSP source is `'none'`, a nonce, or `webview.cspSource`.
- **`presentation.test.ts`** — no new colour literals in `media/panel.css`. Use the
  existing theme-derived tokens.
- **`settings-classification.test.ts`** — every contributed setting must be
  classified in `src/core/settingsSurface.ts` as a *decision* (changed while
  working; surfaced in the panel) or *plumbing* (set once, if ever). **It also
  asserts the count is exactly 11.** Adding a setting means: contribute it, classify
  it, bump that number, and add a command if you classify it as a
  command-surfaced decision.

## How work is specified

Spec-driven, via [Spec Kit](https://github.com/github/spec-kit). Two paths, chosen
by the change:

- **Heavy** — `spec.md` plus `plan.md`, `research.md`, `data-model.md`,
  `quickstart.md`. For boundary-introducing changes. Features 001–003 used it.
- **Light** — `spec.md` + `tasks.md` only. Sufficient for everything else. Feature
  004 used it.

`tasks.md` is never omitted: its *ordering* carries the load-bearing decisions —
gates before the code they guard. A light-path task list is about a dozen items.

Two obligations survive the light path: decisions must still be recorded (in the
spec's **Assumptions** section, or as a comment where the decision lives), and the
**Constitution Check** table is still required.

`.claude/skills/speckit-*` are Claude Code slash commands and will not be available
to you in opencode — but `.specify/templates/*.md` are plain templates you can
follow by hand, and the four existing `specs/` directories are worked examples.

## Conventions worth matching

**Comments explain *why*, not *what*.** This codebase is unusually heavily
commented and the comments carry reasoning, trade-offs, and rejected alternatives.
Read a neighbouring file before writing one. Where a decision was made against an
obvious alternative, say so and say why.

**Commit messages** are a lowercase conventional prefix and a plain-language
summary, then a body explaining the reasoning — often several paragraphs, including
what was *not* done. Examples in `git log`:

```
fix: workspace scanning excluded nothing, and reported the toolchain as the project
feat(004): say what will compile, before spending 43 seconds finding out
```

**Releases**: bump `version` in `package.json`, add a `CHANGELOG.md` entry under the
new version, update `README.md` if user-facing behaviour moved, then `npm run vsix`.

**Worktrees** live in `.claude/worktrees/` and are gitignored. `main` is advanced by
fast-forward from a feature branch — never a merge commit.

## Where things stand

Features 001–004 are implemented. **Seven tasks remain open across all four, and
every one of them is a manual verification task requiring a live editor or a
specific environment.** None is code:

| Feature | Open | Needs |
|---|---|---|
| 001 | T049 | Induce network loss, invalid credential, declined consent, mid-compile cancellation |
| 002 | T020, T026, T028, T029 | Minimal-environment launch; four forced/auto backend combinations; a genuinely signed-out CLI; both constitution gates plus an `strace` check |
| 003 | — | Complete |
| 004 | T009, T012 | Cold-open backend display; **the conflicting-scope case** |

**Do not tick these boxes from a CLI session.** They are unchecked because they
cannot be done without a GUI or a deliberately broken environment, not because they
were forgotten. 004's **T012** is the one that matters most: set
`promptConstructor.provider` in *Workspace* settings, change the backend from the
panel, and confirm the change either applies or explains why it cannot. That silent
no-op is the failure feature 004 was shaped around preventing.

## Known open engineering items

Real, deliberately unfixed, and each a reasonable place to start:

- **`maxTokens` is silently dropped on the editor-models path.** `src/core/compile.ts`
  passes `maxTokens: 16_000`; `src/extension/providers/vscodeLm.ts` ignores it,
  because `LanguageModelChatRequestOptions` has no such field — it would go in
  `modelOptions`. Harmless today, but the core asks for something it does not get.
- **Model selection is still "whichever the editor listed first."** 0.4.2 added a
  fallback that tries each offered model until one answers, which fixed the
  reported bug, but nothing *ranks* them. A better heuristic needs a design
  decision, and Principle II rules out a vendor blocklist.
- **The 0.4.3 grounding fix is unverified against a live editor host.** The
  before/after numbers were reproduced with `find` over the same tree, not from a
  scan inside VS Code. Confirming it is one **View** click in the panel: expect
  ~138 files, TypeScript ahead of JavaScript, and no truncation notice.
- **FR-015 of feature 004 is not satisfiable as written**, and is documented as such
  in `specs/004-settings-surface/tasks.md`. `workbench.action.openSettings` takes a
  search query, not an exclusion list, so the settings UI necessarily shows the
  decision settings alongside the plumbing.
- **`package.json` has no `repository` field**, which `vsce package` warns about on
  every build.

## Traps

- **Fresh worktrees have an empty `node_modules`.** `tsc` and `vitest` still appear
  to work, because Node resolution walks *up* to the parent checkout's modules —
  but `vsce package` fails. Run `npm install` in the worktree.
- **A glob takes one pattern.** Alternatives are `{a,b}`. A comma-joined list is a
  single literal pattern containing commas, matches nothing, and fails silently.
  That was the 0.4.3 bug; `scanExcludeGlob` in `src/core/repo.ts` now guards it.
- **`LanguageModelChatResponse.text` is the part stream with every non-text part
  filtered out.** A model answering in reasoning or tool-call parts reads as an
  empty string through it. Read `.stream` and keep `LanguageModelTextPart`. That was
  the 0.4.1 bug.
- **`test/panelState.test.ts` contains a deliberate NUL byte**, used as a
  "no template" sentinel. It predates this work; leave it.
- **No remote.** Do not attempt to push or open a PR.
