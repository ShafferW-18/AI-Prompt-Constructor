# Changelog

All notable changes to this project are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
