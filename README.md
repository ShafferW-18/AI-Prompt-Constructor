# AI Prompt Constructor

Turn a rough sentence into a fully structured prompt — role-framed, decomposed,
output-specified — for whichever AI tool you're about to paste it into.

You type:

> explain this codebase to a new team member

You get a prompt with an assigned role, a task, the underlying objective, a
numbered decomposition that forces coverage, an explicit output format, scope
constraints, and a set of notes describing knobs you can turn afterward.

## Why this exists

Pasting a request into a second AI and asking it to "improve my prompt" works,
but it guesses. It has never seen your repository, so it hedges:

> Read the manifest files (package.json, pyproject.toml, Cargo.toml, go.mod, etc.)
> … run the test suite **if one exists**

This runs inside your editor, so it doesn't have to guess. With workspace
context enabled, the same request produces:

> The workspace contains C (193 files), Shell (81 files), Python (38 files),
> Java (32 files). Top-level directories: CESIC, build-tools, devops, docs,
> example, java, m4, safe_c_stub, src, test. Build files include a top-level
> Makefile and build.gradle.

Those paths are real because they were read off disk. That's the whole point.

## Install

No marketplace listing yet. Build it yourself:

```bash
npm install
npm run build
```

Then press **F5** in VS Code to launch an Extension Development Host with the
extension loaded, or `npm run vsix` to produce an installable `.vsix`.

Requires VS Code 1.95 or later and Node 20+ to build.

## Standalone CLI

The compiler also runs without VS Code. Build it, then invoke `promptc` through the
generated bundle:

```bash
npm run build
node dist/cli.js compile "review this repository" --root .
```

An npm installation exposes the same bundle as `promptc` (`apc` is retained as a
short alias). The first release uses an
AI CLI you have already authenticated: Claude Code, Codex, or opencode. It never
reads those tools' credentials and has no API-key option.

```bash
promptc compile "review these changes" --root . --git-diff staged
promptc inspect "explain this module" --root . --attach src/core/compile.ts
promptc request "explain this module" --root . --attach src/core/compile.ts
promptc finalize response.json --format markdown
promptc render prompt-spec.json --target chatgpt
promptc validate prompt-spec.json
promptc targets
promptc providers
```

Compile accepts `--stdin` or `--intent-file`, repeatable `--attach`,
`--git-diff staged|unstaged|both`, model/CLI selection, timeout, output file, and
`--format markdown|json|spec`. Markdown is written to stdout by default; progress
and errors go to stderr, so piping remains predictable.

Grounding uses the current directory unless `--root` is supplied. It scans names
and paths under that root, skips dependency/build/VCS and symlinked directories,
and reads ordinary file contents only through explicit attachments. Use
`--no-ground` to disable repository scanning or `inspect` to see the canonical
request without contacting a model.

### Native agent protocol

`promptc request` and `promptc finalize` let an already-running agent compile a
prompt without launching a second Claude, Codex, or OpenCode process:

```bash
promptc request "review these changes" --root . --git-diff staged > request.json
# The current host follows request.json completion instructions and writes one PromptSpec.
promptc finalize response.json --format markdown
```

`request` emits a versioned canonical completion request, deterministic request ID,
and finalize state. It supports the same target, grounding, file, and Git context as
`compile`, but never resolves a model provider. `finalize` accepts one strict host
response from stdin or a root-contained file, rejects unknown fields and oversized
input, validates PromptSpec, and renders for the original target. It also never
invokes a model.

Published protocol schemas live under `protocol/`. The request ID correlates state;
it is not an authentication token. Host and model provenance are adapter-reported.

### Native agent integrations

Install explicit-only Prompt Constructor integrations for your current project:

```bash
promptc integrations list
promptc integrations install claude --scope project
promptc integrations install opencode --scope project
promptc integrations install codex --scope project
```

Invocation:

- Claude Code: `/promptc <rough intent>`
- OpenCode: `/promptc <rough intent>`
- Codex: `$promptc <rough intent>`

Each integration uses the current host model between `promptc request` and
`promptc finalize`; it never calls `promptc compile` or launches a nested model.
Invocation is explicit-only.

Use `--scope user` for global installation. Install refuses existing different
files unless `--force` is supplied. Uninstall removes only files still matching
the ownership manifest:

```bash
promptc integrations uninstall opencode --scope project
```

OpenCode loads commands at startup, so quit and restart it after install or uninstall.
Codex runtime discovery remains unverified where Codex is unavailable.

## Getting a model

**You almost certainly do not need an API key.** Three backends are tried in
order, and the first two need no credential from you at all:

| Order | Backend | What it needs |
|---|---|---|
| 1 | **A local AI CLI** | A tool you have already signed in to — `claude`, `codex`, `opencode` |
| 2 | **Your editor's models** | GitHub Copilot or any other model provider extension |
| 3 | **Anthropic API** | A key you supply |

### Local CLI (preferred)

If you already use Claude Code, Codex, or opencode from a terminal, you are
done — the extension invokes that tool and it authenticates itself. **Your
credentials never enter this extension.** That means a work machine on
enterprise SSO, or a personal subscription, works with no setup and no key.

Set `promptConstructor.localCli.preset` to pick the tool. If it is installed but
not found, run **Prompt Constructor: Detect AI CLIs** — the report shows every
location searched and the `PATH` the extension inherited, which is usually the
answer.

> This is composition, not credential reuse. The extension starts the vendor's
> own client; it does not read `~/.claude/.credentials.json`, `~/.codex/auth.json`,
> or any equivalent. That prohibition is a project principle and is enforced by
> a test, not by convention.

**Which model does the compiling?** Left alone, an agentic CLI reaches for its
most capable model. Compiling a prompt fills a fixed nine-field schema, so that is
usually more than the job needs — set `promptConstructor.localCli.model` to
`sonnet` or `haiku` to spend less. The hosted backend defaults to a mid-tier model
for the same reason.

**Trade-off**: a CLI compile takes roughly twice as long as a hosted one —
median ~43s versus ~15–20s — because it starts a whole agent process per
compile. The panel shows an elapsed counter and names the active backend, so
the wait is legible. Prefer speed? Set `promptConstructor.provider` to `copilot`.

### Editor models

Any model your editor exposes is eligible, not just Copilot. The first compile
shows a one-time permission dialog — choose Allow.

> On a remote or SSH window, Copilot must be available on the **remote host**,
> not just locally. Some organizations allow Copilot Chat while blocking
> Language Model API access for third-party extensions; if that applies to you,
> the extension says so rather than failing obscurely.

### Anthropic API key

Run **Prompt Constructor: Set Anthropic API Key**. Stored in `SecretStorage`,
never written to settings, workspace state, logs, or any file.

### Forcing one

`promptConstructor.provider`: `auto` (default), `local-cli`, `copilot`, or
`anthropic`. A forced backend that is unavailable reports an error rather than
silently substituting another — otherwise you could not tell which one answered.

## Use

> **The target picker is a destination, not a model picker.** It says where the
> prompt is going, which changes what the prompt says and how it reads. Which
> model *compiles* it is `promptConstructor.provider` — see [Getting a
> model](#getting-a-model). The status line spells both out: "For Copilot Chat ·
> via Claude Code CLI" means compiled by Claude Code, for pasting into Copilot.

| Action | How |
|---|---|
| Open the panel | `Ctrl+Alt+P` / `Cmd+Alt+P`, or **Prompt Constructor: Open Prompt Constructor** |
| Compile selected text | Select it, right-click → **Compile Selection Into a Prompt** |
| Compile | **Compile** button, or `Ctrl+Enter` in the intent box |
| Adjust the result | **Edit specification**, below the prompt |
| See the raw markdown | **Source**, next to Copy |
| Inspect what gets sent | **Inspect request**, next to workspace context or attachments |
| Save for later | **Save**, above the compiled prompt |
| Attach source context | **Attach selection**, **Attach current file**, or **Attach files…** |
| Attach local changes | **Attach Git diff…** |
| Attach editor problems | **Attach diagnostics…** |
| Start a common task | **Start workflow…** in the panel or command palette |

While a compile runs, the button reports which phase it is in — finding a model,
reading the workspace, waiting on the model — alongside elapsed seconds. A CLI
compile takes ~43s, and the difference between "slow" and "wedged" should not
require opening a log.

## Editing what came back

The model does not write your prompt as prose. It fills in a structured
specification — role, task, objective, context, sections, output format,
constraints, notes — which is then rendered to markdown by a pure function.

That means **the prompt is derived, not authored**, and you can change any part of
it without asking a model again. Open **Edit specification** and adjust a role,
add a section, reorder directives, drop a constraint. The prompt re-renders
instantly. No request, no wait, no quota.

If an edit leaves the specification unusable — an empty role, a section with no
directives — the offending field is marked and **the last valid prompt stays on
screen**. You are never shown a half-built prompt.

Recompiling replaces your edits, so it asks first if you have made any.

## Saved prompts

Useful prompts do not have to be compiled again. Choose **Save** above a compiled
prompt, give it a name, and it appears under **Saved prompts**. Loading restores the
validated specification, its original intent, and its target immediately, with no
model request.

After loading, **Save** updates that entry. **Save as new** creates a separate copy;
entries can also be renamed or deleted. Loading over unsaved edits asks first.

The library is stored locally in VS Code's extension state and is available across
workspaces on the same extension host. It is not synced, written into repositories,
or sent anywhere. A Remote-SSH host therefore has its own library.

## Explicit source context

Repository grounding knows names and paths, not ordinary file contents. When the
actual source matters, use **Attach selection** or **Attach current file**. The
extension captures an immutable snapshot from the editor, including unsaved changes,
and shows its path, range, language, and size before compilation.

Use **Attach files…** to choose any number of text files at once. File count is not
limited, but all attachments together must remain within the combined content bound.
The whole selection is validated before anything changes, so an oversized batch does
not leave half of its files attached.

Attachments never update silently. If the source changes, the snapshot is marked
stale and **Refresh** is explicit. They disappear when the panel closes and are not
stored with saved prompts. **Inspect request** opens the canonical system and message
text so you can see the exact escaped source supplied to the configured model.

Selection attachments are limited to 8,000 characters and 32,000 UTF-8 bytes.
Current-file and combined attachments are limited to 32,000 characters and 128,000
bytes. Oversized source is rejected rather than silently truncated.

### Git changes and Problems

**Attach Git diff…** captures staged changes, unstaged changes, or both as separate
snapshots. Untracked files are not part of Git's patch; stage them or attach them as
files. Empty or oversized patches are rejected without changing existing context.

**Attach diagnostics…** captures errors and warnings for the current file or every
open workspace folder. It includes paths, ranges, sources, codes, and messages, but
does not read surrounding source. At most 200 records are included and any omission
count is stated explicitly.

Both kinds remain immutable and transient like file attachments. Repository or
Problems changes mark the captured snapshot stale until you refresh it.

## Workflow starters

Choose **Start workflow…** for Review changes, Debug problems, Write tests, Explain
code, or Plan implementation. A workflow fills the intent with a focused request and
suggests useful context. It never attaches anything or compiles automatically.
Existing attachments stay in place, and replacing an existing request asks first.

### Changing target without recompiling

Since rendering is pure, switching target is sometimes free — but only sometimes,
and the distinction is worth understanding.

- **Same surface, different dialect** — Claude Code → Codex, ChatGPT → Gemini.
  Re-renders instantly, no model call. Only the *form* changes.
- **Different surface** — Claude Code → Claude (web). The prompt is marked as no
  longer matching your selection, and you are offered a recompile.

The second case is not a limitation. The surface determines what the prompt
*says*: a prompt for an agentic CLI tells the model to read `src/core/` and run
the tests, while one for a browser chat names the files you must paste. Silently
re-rendering across that boundary would hand a browser chat instructions it cannot
follow — so the extension declines to, and says why.

Of the eight shipped targets, six pairs share a surface and twenty-two do not.

## Targets

Pick where the prompt is going. This changes both what the prompt says and how
it's structured.

| Preset | Surface | Dialect |
|---|---|---|
| Claude Code | agentic CLI | Anthropic |
| Codex | agentic CLI | OpenAI |
| Cursor (Agent) | agentic CLI | Anthropic |
| Copilot Chat | in-editor chat | OpenAI |
| Claude (web) | browser chat | Anthropic |
| ChatGPT | browser chat | OpenAI |
| Gemini | browser chat | Google |
| Generic API | programmatic | Generic |

Targets are two independent axes rather than a list of product names.
**Surface** is what the tool can do — an agentic CLI gets told to read
`src/core/` and run the tests; a browser chat gets told which files you need to
attach, because it cannot read anything. **Dialect** is idiom — XML-delimited
context for Claude models, numbered markdown steps for GPT-family.

Supporting a newly released AI tool is a new row in `TARGET_PRESETS`, not new
logic.

## Privacy

- **No telemetry. No analytics. No crash reporting.** None.
- The only network requests go to the model backend you configured — Copilot or
  Anthropic — and nowhere else.
- Automatic workspace grounding collects **names and paths only**. Its one content
  exception is a short excerpt of `AGENTS.md`, `CLAUDE.md`, or
  `.github/copilot-instructions.md`. Ordinary source is read only when you explicitly
  attach a selection, current file, or selected files.
- Press **Inspect request** to see the canonical request content before sending it.
- Explicit attachments are transient and never enter the saved-prompt library.
- Compiled prompts remain transient unless you explicitly choose **Save**. Saved
  specifications live only in local extension state; they are not synced or sent.
- Displaying a prompt makes **no network request of any kind**, and no part of it
  is ever treated as markup — a model that emits an image tag or a script into a
  field gets shown the text, not asked to run it. Both are enforced by tests, not
  convention.

## Settings

Two of these are decisions you make while working — **which backend compiles** and
**which model it uses** — and the panel shows both before you compile, with a
**Change** button beside them. You do not need this table for either. The rest are
plumbing: set once, if ever, reachable from **All settings** in the panel.

| Setting | Default | Purpose |
|---|---|---|
| `promptConstructor.provider` | `auto` | `auto` \| `local-cli` \| `copilot` \| `anthropic`. Shown in the panel; change it there |
| `promptConstructor.localCli.preset` | `claude-code` | Which CLI to invoke: `claude-code`, `codex`, `opencode`, `custom` |
| `promptConstructor.localCli.path` | *(empty)* | Absolute path override, if detection fails |
| `promptConstructor.localCli.command` | *(empty)* | Executable when preset is `custom` |
| `promptConstructor.localCli.args` | `[]` | Arguments when preset is `custom` |
| `promptConstructor.anthropic.model` | `claude-sonnet-5` | Model for the Anthropic backend. Drop to `claude-haiku-4-5` for cheaper compiles. Shown in the panel when this backend is active |
| `promptConstructor.localCli.model` | *(empty)* | Model to ask the local CLI for, e.g. `sonnet`. Empty lets the tool pick. Shown in the panel when a CLI is active |
| `promptConstructor.copilot.family` | *(empty)* | Pin a Copilot model family. Empty auto-selects |
| `promptConstructor.timeoutSeconds` | `120` | Give up after this long. `0` disables |
| `promptConstructor.grounding.enabled` | `true` | Read the workspace so prompts cite real paths |
| `promptConstructor.grounding.maxFiles` | `5000` | Scan bound. Limits accuracy, not prompt size — only aggregates are sent |

There is no setting for the target preset. The panel remembers the one you last used
and restores it, which is one mechanism rather than two.

### Commands

Every one is available from the command palette under **Prompt Constructor**.

| Command | Does |
|---|---|
| Open Prompt Constructor | Opens the panel (`ctrl+alt+p` / `cmd+alt+p`) |
| Compile Selection Into a Prompt | Compiles the editor selection |
| Change Compiling Backend | Picks the backend, showing which value is in effect and where it comes from |
| Change Compiling Model | Picks the model for whichever backend is active |
| Detect AI CLIs | Reports every path searched for a local CLI |
| Set / Clear Anthropic API Key | Stores or removes the key in SecretStorage |

The two pickers write to whichever configuration scope the value currently resolves
from, so a change made with a Workspace override in place still takes effect. Where no
scope can be written that would be felt, they say so instead of writing somewhere
harmless and appearing to succeed.

## Troubleshooting

**"Compiling…" never finishes.** Check the notification bell — a pending Copilot
permission dialog blocks the request. The compile times out after
`timeoutSeconds` and offers a **Show log**; the `Prompt Constructor` output
channel timestamps each stage so you can see whether the workspace scan or the
model call stalled.

**"Copilot is installed, but it offered no language models."** Either you're not
signed in, or your organization has disabled Language Model API access for
third-party extensions — which they can do while still allowing Copilot Chat.

**A CLI you can run in a terminal isn't found.** Run **Prompt Constructor:
Detect AI CLIs**. A desktop-launched editor does not read your shell profile, so
its `PATH` is often much shorter than the one your terminal has — the report
prints both what it searched and the `PATH` it inherited. Setting
`promptConstructor.localCli.path` to an absolute path always works.

**"Output that is not a usable prompt specification."** The model returned
something that isn't a valid prompt spec. The Anthropic backend constrains
output to a schema so this is rare; Copilot has no such mechanism, so it can
happen there. Retry, or switch backends.

## Development

```bash
npm run check    # type check + tests
npm run watch    # rebuild on change
npm test         # tests only
node dist/cli.js targets  # smoke-test the standalone CLI after npm run build
```

Built with [Spec Kit](https://github.com/github/spec-kit). The specification is
the source of truth and lives in the repository under
`specs/001-prompt-compiler/` — `spec.md` (requirements and success criteria),
`plan.md` (technical design), `research.md` (decisions and rejected
alternatives), and `quickstart.md` (validation scenarios). These are source-only
and are not part of the packaged extension.

Project principles are in `.specify/memory/constitution.md`. The load-bearing
one is **Portable Core**: nothing under `src/core/` may import `vscode`, which
is enforced by `test/core-purity.test.ts` rather than by review. That's what
keeps MCP-server and CLI adapters possible without a rewrite — the VS Code
extension is the first adapter, not the product.

## License

MIT. See `LICENSE`.
