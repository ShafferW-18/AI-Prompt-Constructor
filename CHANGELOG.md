# Changelog

All notable changes to this project are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.10.0] — 2026-08-04

### Added

- **Explicit native Prompt Constructor skills.** Install `/promptc` for Claude
  Code and OpenCode or `$promptc` for Codex. Each uses the current host model with
  the request/finalize protocol instead of launching a nested model process.
- **Safe integration management.** `promptc integrations list|install|uninstall`
  supports project and user scopes for Claude, OpenCode, and Codex. Install refuses
  overwrites unless forced; uninstall removes only unchanged installer-owned files.
- **An explicit OpenCode command template**, plus portable, Claude, and Codex Agent
  Skills packaged in npm but excluded from the VSIX.

### Security

- Integration destinations and ownership manifests reject symlink escapes. All
  owned files are verified before uninstall removes any of them.

## [0.9.0] — 2026-08-04

### Added

- **Model-free host protocol.** `promptc request` builds the canonical compiler
  request for an already-running agent; `promptc finalize` strictly validates and
  renders that agent's PromptSpec. Neither command resolves or invokes a provider,
  avoiding nested model processes in future Claude, OpenCode, and Codex skills.
- **Versioned request and response contracts.** Requests carry deterministic SHA-256
  correlation IDs, target data, canonical completion content, content-free context
  summaries, and finalize state. Protocol JSON Schemas ship in the npm package.
- **Strict finalization boundary.** Unknown top-level and nested fields, unsupported
  versions, unknown targets, malformed/trailing JSON, oversized stdin, strings, and
  collections are rejected before rendering.
- **Node 20 runtime metadata** for CLI and core consumers.

### Changed

- Existing provider and editor validation remains compatible; strict unknown-field
  rejection applies specifically to the new host protocol boundary.

## [0.8.0] — 2026-08-04

### Added

- **Standalone `promptc` CLI.** Compile rough intent, inspect canonical requests,
  render or validate PromptSpec JSON, list targets, and detect authenticated local
  AI command-line tools without starting VS Code. `apc` remains a short alias.
- **Terminal repository grounding.** A deterministic Node scanner shares the same
  language, notable-file, and entry-point policy as the extension while staying
  inside an explicit root, skipping symlinked and generated directories, and
  preserving the existing bounded agent-instruction excerpt.
- **Explicit terminal context.** Repeatable file attachments and staged/unstaged
  Git patches use the same immutable size and privacy limits as the extension.
- **Machine-readable output.** Versioned JSON includes the validated PromptSpec,
  rendered markdown, target and compiler provenance, and content-free context
  summaries. Markdown remains the default stdout format.
- **A supported portable-core barrel** for future skills and MCP adapters.

### Privacy

- CLI v1 uses already-authenticated local AI tools only. It offers no API-key
  argument, reads no vendor credential store, invokes no shell, and sends nothing
  beyond the configured model process.

## [0.7.0] — 2026-08-04

### Added

- **Git diff attachments.** Capture staged, unstaged, or both local patches through
  VS Code's built-in Git integration. Patches remain separate, exact, inspectable,
  refreshable snapshots. Untracked files are explicitly excluded rather than
  silently presented as reviewed.
- **Problems attachments.** Capture current-file or workspace errors and warnings
  without reading source excerpts. Records are deterministically sorted, capped at
  200, and state how many were omitted.
- **Five workflow starters.** Review changes, Debug problems, Write tests, Explain
  code, and Plan implementation seed focused intent and suggest context without
  attaching or compiling automatically. Also available through **Start Workflow…**
  in the command palette.

### Privacy

- Git patches and diagnostic messages use the same explicit, transient, bounded,
  inspectable channel as source attachments and never enter saved prompts.

## [0.6.0] — 2026-08-04

### Added

- **Explicit source attachments.** Capture the active editor selection or current
  file, including unsaved changes, as source evidence for compilation. Captures are
  immutable snapshots: later editor changes mark them stale instead of silently
  changing what the model will receive.
- **Multi-file attachment.** Choose any number of text files in one picker. Each can
  be refreshed or removed independently; the batch is accepted atomically and remains
  subject to the combined disclosure limit.
- **Canonical request inspection.** Inspect the exact system and message strings
  built by the same pure function compilation uses, including JSON-escaped attached
  source, target guidance, repository grounding, schema, and output limit.
- **Hard disclosure bounds.** Selections are limited to 8,000 characters / 32,000
  UTF-8 bytes; current-file and combined attachments to 32,000 / 128,000. Oversized
  source is rejected locally and never truncated.
- **Executable attachment privacy rules.** Tests fail if source content is added to
  webview persistence, saved prompts, logs, or webview-authored attachment messages.

### Privacy

- Attachments are explicit, transient panel state. They are sent only to the model
  backend chosen for compilation and are never persisted with saved prompts.

## [0.5.0] — 2026-08-04

### Added

- **A local saved-prompt library.** Save any compiled or edited specification,
  reopen it in another panel or workspace, and render it immediately without a
  model request. Loading restores the original intent and target so the artifact
  remains coherent rather than silently inheriting unrelated current selections.
- **Document-style library operations.** Save updates the loaded entry, Save as new
  duplicates it, and entries can be renamed or deleted through native editor
  dialogs. Loading over unsaved edits asks before replacing them.
- **Versioned, defensive persistence.** Stored specifications are revalidated on
  every read, one malformed entry cannot hide the valid ones, writes are serialized,
  and a future schema version is never overwritten by an older extension.

### Privacy

- Saved prompts use local VS Code extension state only. They are not registered for
  Settings Sync, written into repositories, transmitted, or treated as credentials.

## [0.4.3] — 2026-08-03

### Fixed

- **Workspace scanning excluded nothing, and had not since the feature shipped.**
  The exclusion list was joined with commas and handed to the editor's file search
  as a single glob. A glob writes alternatives as `{a,b}`, so a bare comma-joined
  string is one literal pattern containing commas — it matches no path, and every
  exclusion silently did nothing.

  The result was a confidently wrong answer from the feature whose whole purpose
  is to stop the model guessing. On this repository the scan walked
  `node_modules`, spent its 5,000-file budget on dependencies, reported itself
  truncated, and named the languages of the toolchain as the project's:
  **2,043 JavaScript files and 1,072 TypeScript, against the 2 and 52 actually
  present.** `node_modules` and `dist` were listed as project structure, while
  `RepoContext.topLevelDirs` documented that it excluded exactly those.

  With the glob corrected, the same repository scans 138 files rather than 75,942,
  reports TypeScript ahead of JavaScript in the right proportion, and is no longer
  truncated.

- **Agent worktrees are excluded**, being checkouts of the same repository. They
  were 506 of the 644 files remaining after the fix above, inflating the
  TypeScript count from 52 to 236 — a subtler wrong answer than counting
  dependencies, and the same kind.

### Changed

- **The exclusion list and its glob moved into the portable core.** The bug
  survived two features because it lived in the editor adapter, which imports
  `vscode` and therefore has no unit tests. The list is pure data and the glob a
  pure function of it, so neither had any business being there (Principle VI).
  Seven assertions now cover it, including the exact shape of the original defect:
  a comma-joined list that is not brace-wrapped.

## [0.4.2] — 2026-08-03

### Fixed

- **A model provider that never answers no longer blocks the compile.** 0.4.1's
  logging identified the real cause of the reported empty response: the editor
  offered `copilotcli/claude-sonnet-4.5` first, and that provider accepted the
  request and returned **zero parts in zero seconds** — no text, no error, no
  delay. The backend sent to whichever model the editor happened to list first
  and treated a silent non-answer as the end of the road, while a working Copilot
  model sat behind it in the list, unused.

  The backend now tries each offered model until one actually answers. The
  fallback names no vendor and ranks none: Principle II forbids branching on a
  tool's identity, and a blocklist would be wrong on the merits too — it would
  need updating for every provider that ships, whereas "does it answer?" is
  observable at request time. It is also cheap, because a provider that cannot
  serve the request fails immediately rather than after a wait.

  Cancellation and a declined consent dialog stop the loop instead of being
  retried against every remaining model — re-prompting for permission once per
  model would be its own defect.

- **The reported backend now names the vendor that actually served the prompt**,
  not the first one offered. The status line shows a model family without its
  vendor, so after a fallback the two together would have read as a model
  belonging to the wrong provider.

- **Corrected a diagnosis the previous message asserted and could not observe.**
  0.4.1 claimed a part-less response had been "filtered or dropped before the
  model answered it". The field report showed that was wrong — the provider
  simply did not answer. The message now describes what happened and stops short
  of explaining why, and no longer suggests retrying a provider that will fail
  identically every time.

## [0.4.1] — 2026-08-03

### Fixed

- **"Copilot returned an empty response" was often not true, and never
  actionable.** The editor's Language Model API offers a response two ways: a
  stream of parts, and a `text` view documented as that stream with every
  non-text part filtered out. This backend read `text`, so a model answering in
  reasoning or tool-call parts produced an empty string from a response that was
  never empty — and the resulting message named a symptom with no next step.

  The backend now reads the part stream. Where no text arrives, the failure says
  how many parts came back and of what kinds, distinguishes "nothing arrived at
  all" from "nothing readable arrived", and advises retrying only in the first
  case — a model that answers without text will do so again, so retrying it is
  waiting twice. Unrecognised part kinds are named rather than dropped, since the
  API's own type ends in `unknown` as a placeholder for kinds that do not exist
  yet.

  Text is also recovered from parts whose type is not recognised, but **only**
  where the compile had already failed. That path cannot do worse than the empty
  string it replaces, and confining it to the failed case keeps a reasoning part
  from being folded into an otherwise working compile.

- **The Copilot backend logged nothing.** It now records which model was selected
  — with no pinned family that is whichever the editor listed first, which
  explains most of what can go wrong downstream — how many were offered, and the
  part sequence of each response. "Which model answered?" was previously
  unanswerable after the fact.

## [0.4.0] — 2026-08-03

Makes the two settings that are actually decisions visible. Twelve settings existed
and the panel showed two of them; the two most consequential — which backend compiles
the prompt, and which model it uses — were invisible until a compile had already
finished. On the local CLI path that is a 43.3s median wait to learn which of three
backends answered.

### Added

- **The panel says what will compile, before you compile.** A row above Compile names
  the resolved backend and the model it would use. `auto` resolves to an actual
  backend rather than displaying the word "auto", which describes an ordering and not
  an outcome. When nothing can answer it says so and names what was tried — the case
  that previously cost the full wait to discover.
- **Change the backend or the model from the panel**, via **Change** and **Model**
  beside that row, and from the palette as **Change Compiling Backend** and **Change
  Compiling Model**. A model list is offered per backend, including an explicit option
  to defer to the tool's own default; a model you configured that is not on the list
  is kept and shown rather than overwritten.
- **An All settings link** in the panel, opening the editor's settings filtered to
  this extension — for the plumbing that is set once, if ever.
- **A governance gate on the classification.** Every setting is classified as a
  decision or as plumbing, and a test fails the build if the manifest and the
  classification disagree, or if a decision claims a command that is not contributed.
  Twelve settings with two surfaced is how the project arrived here; the count and the
  classification are now both asserted.

### Changed

- **Configuration is written to the scope it resolves from**, not unconditionally to
  User settings, and the effective value is read back afterwards to confirm the change
  was felt. A change made with a Workspace or folder override in place therefore takes
  effect; where no writable scope would be felt — a language-specific override, or a
  workspace value with no workspace open — the change is refused with the reason
  rather than written somewhere harmless. **A change that silently does nothing is a
  defect, not a limitation**, and this extension runs on the remote host in a
  Remote-SSH setup where one more scope exists to get this wrong.
- **No settings form was added, deliberately.** The editor's own picker is used, which
  is what makes the scope in effect nameable, and which brings keyboard operation,
  assistive-technology support, fuzzy filtering, and palette discoverability without
  reimplementing any of them.
- The panel reflects a configuration change made anywhere — the settings UI, another
  window, its own pickers — without a reload.

### Removed

- **`promptConstructor.defaultTarget`.** It was inert: the panel restores its
  remembered target ahead of the configured one, so the setting had no observable
  effect once the panel had been opened once. Two mechanisms for one decision, with
  the documented one losing. The remembered target is now the only mechanism, falling
  back to `claude-code` when nothing is remembered — the same value the setting
  defaulted to, so nothing changes for a new user. Eleven settings, down from twelve,
  with no capability lost.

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
