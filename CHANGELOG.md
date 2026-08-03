# Changelog

All notable changes to this project are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.3.0] — 2026-08-03

Makes a compiled prompt editable. Adjusting one field now re-renders instantly
instead of costing another compile — a measured 43.3s median on the local CLI
backend. Switching target is free where it can be, and honest where it cannot.

### Added

- **Editable specification.** Every field of a compiled prompt — role, task,
  objective, context, sections and their directives, output format, constraints,
  and the operator notes — is editable in the panel, with add, remove, and
  reorder on every list. The prompt re-renders with **no model call**, because
  rendering was always a pure function of the specification; the panel simply
  used to throw the specification away.
- **Free re-targeting, and honest staleness.** Switching between targets that
  share a *surface* — Claude Code to Codex, ChatGPT to Gemini — re-renders with
  no model call. Switching across a surface marks the prompt as no longer
  matching and offers a recompile, because the surface shapes what the prompt
  *says*, not just how it is formatted. Re-rendering there would hand a browser
  chat a prompt telling it to read files from disk.
- **The prompt reads as a document**, with a Source view for inspecting exactly
  what will be pasted. Copy yields byte-identical markdown from either view.
  Operator notes get their own region rather than a rule in the same flow.
- **Compiles report their phase** — finding a model, reading the workspace,
  waiting on the model, and so on — alongside elapsed seconds. The last phase
  survives a failure, so a stall is attributable without opening the log. The
  workspace scan is now visible as itself rather than hidden inside the wait.
- **A first-run state** naming what the panel does, with an example that
  compiles unmodified.

### Changed

- **Panel state moved into the portable core** as a pure reducer. The VS Code
  adapter had grown to 335 lines with no test file, because it imports `vscode`
  and therefore cannot run in the test environment. The state logic is now
  testable — including inbound payloads no real webview would send — and the
  adapter performs effects and nothing else.
- **A recompile that would discard hand-made edits asks first**, and only when
  there is something to lose.
- **Corrects a claim in the 0.1.0 documentation.** A target change was described
  as always re-renderable without a model call. That is true of the dialect axis
  only; of the 28 pairs of shipped targets, 6 share a surface and 22 do not.

### Fixed

- A target change after a compile used to leave the previous prompt on screen
  captioned with the previous target, with nothing indicating the mismatch.
- Validation colours no longer fall back to a hardcoded red and blue, so the
  panel introduces no colour of its own in any theme. Enforced by a test.

### Changed — model defaults and cost

- **The Anthropic backend now defaults to a mid-tier model** (`claude-sonnet-5`)
  rather than the most capable one. Compiling a prompt fills a fixed nine-field
  schema — structured extraction, not deep reasoning — so the top tier was hard to
  justify as a default at several times the per-token cost. Raise it if compiled
  prompts feel shallow; drop to `claude-haiku-4-5` for the cheapest compiles.
- **The local CLI can be told which model to use**, via
  `promptConstructor.localCli.model`. Previously the CLI backend had no cost
  control at all: `claude -p` with no model flag uses whatever the tool would pick,
  which is generally its most capable option. Empty keeps the old behaviour.
- **Removed `promptConstructor.anthropic.effort`.** It was an Anthropic-only knob
  presented as a general setting, in a tool whose premise is that any backend
  works — the editor's models have no equivalent and a CLI takes none. Removing it
  also fixed a latent failure: reasoning effort is rejected outright by Haiku 4.5
  and Sonnet 4.5, so a request carrying it returned HTTP 400 on exactly the models
  someone picks to spend less. Not sending it needs no per-model compatibility
  table and cannot drift as models come and go.

### Fixed — the status line said two things at once

- **The target picker is relabelled "Paste into"**, and the status line now reads
  `For Copilot Chat · via Claude Code CLI · 5,000 files scanned`. Four unlike facts
  were previously joined by identical separators with no labels, which made a
  destination read as a backend and invited the reasonable conclusion that the
  picker chose which AI compiled the prompt. The full model identifier and both
  target axes moved to a tooltip.
- **A truncated workspace scan says what to do about it.** It previously read
  `(truncated)` in grey; a truncated scan can skew the language mix in the prompt,
  which is worth more than one word.

### Internal

- Two build gates in the spirit of the existing constitution tests: one fails on
  any colour literal in the panel's stylesheet, one fails on any
  markup-inserting API in the webview or any remote origin in its
  Content-Security-Policy. Tests grew from 199 to 434.

## [0.2.0] — 2026-07-31

Adds a third backend that uses an AI command-line tool you have already signed
in to, and makes it the first thing tried. The practical effect: on a machine
with Claude Code, Codex, or opencode installed, the extension works with no API
key and no Copilot.

### Added

- **Local CLI backend.** Invokes a tool you already authenticated — `claude`,
  `codex`, `opencode`, or any command you configure. The tool supplies its own
  credentials; **the extension never reads them**. Composing with a vendor's
  client is permitted, lifting its stored tokens is not, and that prohibition is
  enforced by a test rather than by convention.
- **Three-tier tool resolution**: configured absolute path, then the inherited
  `PATH`, then common install directories. The third tier exists because a
  desktop-launched editor does not read your shell profile, so a tool that works
  in your terminal can be invisible to the editor.
- **Detect AI CLIs** command. Reports every preset with found/not-found, the
  path invoked, the symlink target where it differs, which tier located it, and
  the `PATH` the extension actually inherited — plus editor models and key
  status, so one command answers "why is there no backend" for all three routes.
- **Actionable remedies** on failures. An unauthenticated CLI surfaces the
  sign-in command as copyable text. Displayed, never executed.

### Changed

- **Backend order is now local CLI → editor models → API key.** Previously the
  editor's models were tried first. Required amending the project constitution
  to v1.1.0, since v1.0.0 mandated that specific order.
- **Editor models are no longer filtered to Copilot.** Any provider your editor
  exposes is eligible; the family pin applies across vendors. The old filter was
  self-imposed — the underlying selector was always optional.
- **A forced backend that is unavailable now errors** instead of silently
  substituting another.
- **Latency expectations are per-backend.** Hosted: median ≤15s. Local CLI:
  median ≤45s, measured at 43.3s across seven compiles. A CLI compile starts a
  whole agent process, so it costs roughly twice a hosted one.

### Fixed

- Tool resolution followed symlinks and cached the *target*. Since `claude` is a
  symlink into a version-pinned directory, a self-update would have invalidated
  the cached path mid-session. Now invokes the stable path and reports the
  target for diagnostics only.
- **Workspace scan bound raised from 400 to 5,000 files.** The old cap was
  protecting a latency budget that does not exist — scanning 1,460 files takes
  about 25ms, the same as scanning 400 — while badly damaging accuracy. On a
  real 1,460-file repository it undercounted the primary language by 75% and
  reported C and Shell as roughly equal when C was 2.4× more prevalent. Prompt
  size is unaffected either way: only aggregates are sent, never the file list,
  which is now asserted by a test.
- Autodetection across CLI presets: with automatic preference, a missing
  configured tool falls back to any other installed one rather than reporting
  no backend while a usable tool sits on the machine.

## [0.1.0] — 2026-07-31

First release. Compiles a rough human intent into a structured, role-framed,
output-specified prompt for any AI tool.

### Added

- **Prompt compiler.** Intent in, validated `PromptSpec` out — role, task,
  objective, context, decomposed sections, output format, constraints, and
  operator notes — rendered deterministically to markdown. The model populates
  a schema rather than writing prose, which is what makes the result checkable
  instead of vibes-dependent.
- **Eight target presets** across two composable axes: surface
  (`agentic-cli`, `ide-chat`, `web-chat`, `api`) determines what the consuming
  tool can do; dialect (`anthropic`, `openai`, `google`, `generic`) determines
  idiom. Supporting a new AI tool is a preset entry, not an engine change.
- **Two backends behind one interface.** Copilot via the VS Code Language Model
  API needs no credential and is preferred by default; the Anthropic API is the
  fallback, with credentials in `SecretStorage` only. The Anthropic path
  constrains decoding to the schema; the Copilot path cannot, so it falls back
  to fence-tolerant extraction. Both validate before rendering.
- **Workspace grounding.** Reads languages, top-level directories, notable
  files, and probable entry points so compiled prompts cite paths that exist
  rather than plausible guesses. Names and paths only — never file contents,
  aside from a short excerpt of an agent-instruction file. A **View** action
  shows exactly what will be sent, before it is sent.
- **Compile from selection.** Select rough text anywhere, invoke one command.
- **Webview panel** with target picker, grounding toggle, cancellation,
  clipboard copy, elapsed-time indicator, and a status line naming the target,
  provider, and model that served the compile.
- **Failure reporting that names a cause.** Empty intent, no backend, consent
  denied, unauthorized, malformed output, refusal, cancellation, timeout, and
  network failures are distinguished rather than collapsed into one error. A
  timestamped output channel records each compile stage so a stall is
  attributable.
- **Configurable timeout** (`promptConstructor.timeoutSeconds`, default 120),
  enforced by racing the request rather than merely signalling an abort — a
  provider that ignores the signal is still bounded.

### Notes

- No telemetry, no analytics, and no network requests beyond the model backend
  you configure.
- Nothing is persisted: compiled prompts are transient until copied.
- Built spec-first with [Spec Kit](https://github.com/github/spec-kit).
  Specification artifacts live in `specs/001-prompt-compiler/`.
- Not yet implemented: automated hand-off into the target tool, a
  self-critique refinement pass, and a saved prompt library. All three were
  deliberate scope exclusions rather than oversights — see the Assumptions
  section of `specs/001-prompt-compiler/spec.md`.

[0.1.0]: https://github.com/will-shaffer/ai-prompt-constructor/releases/tag/v0.1.0
