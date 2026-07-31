# Feature Specification: Provider Breadth

**Feature**: `002-provider-breadth` | **Git branch**: `002-provider-breadth`

**Created**: 2026-07-31

**Status**: Draft

**Input**: User description: "Prioritize CLI over Copilot — I use Claude Code CLI for work and Codex CLI for personal use. Can we log in with our accounts to link subscription usage, the way opencode does?"

## Context

Feature 001 shipped two backends: the editor's Copilot models and a
user-supplied Anthropic API key. That covers neither of the project owner's
actual daily tools. Their work machine authenticates Claude Code through
enterprise SSO; their personal machine uses a ChatGPT subscription. Both are
already-authenticated command-line tools, and neither is reachable today.

The literal request — "log in with our accounts" — cannot be satisfied directly.
Subscription OAuth for ChatGPT and Claude is built for each vendor's own
first-party clients; there is no public registration that lets a third-party
extension authenticate someone's subscription. The sanctioned third-party path
is an API key, billed separately.

But the *goal* is reachable without it. Each vendor already ships a CLI that
holds its own authenticated session. Invoking that CLI as a subprocess gives the
user their subscription-backed model with the extension never handling a
credential. Constitution v1.1.0 makes this explicit: composing with a vendor's
authenticated client is permitted; reading its stored tokens is prohibited.

Measured on the owner's machine before writing this: `claude -p` returns valid
JSON through enterprise SSO in 15–22 seconds, with no API key present.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Compile through a CLI I have already authenticated (Priority: P1)

A developer has an AI command-line tool installed and signed in — Claude Code on
a work machine via SSO, or Codex signed in with a ChatGPT subscription at home.
They open the panel and compile. The extension invokes that tool, which supplies
its own credentials, and a structured prompt comes back. No API key is entered,
no subscription is linked, and no credential is ever seen by the extension.

**Why this priority**: This is the whole feature. Without it the owner cannot use
their own tool the way they work, and the project stays blocked on a backend they
don't use.

**Independent Test**: On a machine with an authenticated AI CLI, no stored API
key, and the editor's own model access disabled, compile an intent successfully.

**Acceptance Scenarios**:

1. **Given** an authenticated CLI is installed and no credential is stored,
   **When** the user compiles, **Then** a structured prompt is produced and the
   status line names the CLI that served it.
2. **Given** the CLI is installed but not signed in, **When** the user compiles,
   **Then** the failure states that the tool needs authentication and names the
   command to run — distinct from "not installed" and from a network failure.
3. **Given** a compile is running, **When** the user cancels, **Then** the child
   process is terminated and no orphaned process remains.
4. **Given** the configured CLI does not exist, **When** the user compiles,
   **Then** resolution falls through to the next backend rather than failing.

---

### User Story 2 - The CLI is found however the editor was launched (Priority: P2)

A developer launches the editor from a desktop icon rather than a terminal. The
extension still locates their CLI, even though the editor inherited a minimal
environment that does not include the directories their shell adds.

**Why this priority**: This exact failure has already occurred twice in this
project — `npm: command not found` in a task, and nvm being invisible to
non-interactive shells. The CLI lives in `~/.local/bin`, which is on the
interactive shell's path and not necessarily on the editor's. Without this, US1
works from a terminal launch and mysteriously fails otherwise.

**Independent Test**: Launch the editor with a deliberately minimal environment
and confirm the CLI is still found and invoked.

**Acceptance Scenarios**:

1. **Given** the editor was launched with an environment lacking the CLI's
   directory, **When** the user compiles, **Then** the CLI is still located.
2. **Given** the user has set an explicit absolute path, **When** the extension
   resolves the CLI, **Then** that path is used without searching.
3. **Given** the CLI cannot be found anywhere, **When** the user runs the
   detection diagnostic, **Then** every candidate is listed with where it was
   looked for and whether it was found.

---

### User Story 3 - Use any model my editor offers, not only one vendor's (Priority: P3)

A developer whose editor exposes language models from some provider other than
Copilot can use them, because the extension asks for whatever models are
available rather than filtering to one vendor by name.

**Why this priority**: Feature 001 hardcoded a single vendor filter that the
underlying interface never required. Removing it is small and widens support to
providers that do not exist yet, consistent with the tool-agnostic principle.

**Independent Test**: With a non-Copilot model provider available and Copilot
absent, compile successfully.

**Acceptance Scenarios**:

1. **Given** the editor offers models from any provider, **When** the extension
   enumerates backends, **Then** those models are eligible.
2. **Given** the user has pinned a specific model family, **When** enumeration
   runs, **Then** only matching models are considered, and if none match the
   error lists what was actually available.

---

### User Story 4 - Choose and see which backend ran (Priority: P4)

A developer can force a specific backend, reorder preference, or leave it
automatic — and can always tell which one produced the prompt in front of them,
so a slow compile is explained rather than mysterious.

**Why this priority**: A CLI backend is materially slower than a hosted one.
Unexplained slowness reads as a bug; labelled slowness reads as a trade-off.

**Independent Test**: Force each backend in turn and confirm the status line
reports the one actually used.

**Acceptance Scenarios**:

1. **Given** several backends are available, **When** preference is automatic,
   **Then** the credential-free CLI is attempted before the editor's models,
   and a user-supplied key last.
2. **Given** a specific backend is forced but unavailable, **When** the user
   compiles, **Then** the error says so rather than silently using another.
3. **Given** any successful compile, **When** the result is displayed, **Then**
   the backend and concrete model are named alongside it.

---

### Edge Cases

- **CLI absent** — fall through to the next backend; never a hard failure under
  automatic preference.
- **CLI present but unauthenticated** — reported as an auth problem naming the
  sign-in command, distinct from absence and from network failure.
- **CLI tries to prompt interactively** — must never hang the extension. Standard
  input is closed so a prompting tool fails fast instead of blocking forever.
- **CLI exits non-zero** — its diagnostic output is surfaced, truncated, rather
  than discarded.
- **CLI writes to stderr but succeeds** — treated as success; stderr is logged,
  not treated as failure.
- **CLI emits prose or fenced JSON** — handled by existing extraction; agentic
  CLIs commonly wrap output.
- **Cancellation mid-run** — the child process and any children it spawned are
  terminated; no orphans survive.
- **Very large prompt** — a grounded prompt against a large repository can be
  tens of kilobytes. Delivery must not depend on command-line argument length
  limits.
- **Two CLIs installed** — the configured preset wins; ambiguity is never
  resolved silently by guessing.
- **CLI is a wrapper script or symlink** — resolution must follow it rather than
  rejecting it.

## Requirements *(mandatory)*

### Functional Requirements

**Local CLI backend**

- **FR-001**: System MUST support compiling by invoking a locally installed,
  already-authenticated AI command-line tool as a child process.
- **FR-002**: System MUST ship named presets for common tools and MUST also
  accept a user-specified command and arguments, so an unanticipated tool can be
  used without a code change.
- **FR-003**: System MUST NOT read, copy, or replay credentials belonging to
  another tool. Authentication is entirely the invoked tool's responsibility.
  *(Constitution v1.1.0, Principle IV.)*
- **FR-004**: System MUST close standard input to the child process so a tool
  that attempts to prompt fails promptly rather than hanging.
- **FR-005**: System MUST deliver the prompt to the child process by a mechanism
  not bounded by command-line argument length.
- **FR-006**: System MUST terminate the child process, and any processes it
  spawned, when a compile is cancelled or times out.
- **FR-007**: System MUST distinguish tool-not-found, tool-not-authenticated,
  tool-failed, and timeout as separate reported causes.

**Locating the tool**

- **FR-008**: System MUST allow an explicit absolute path to the tool, and MUST
  use it directly when set.
- **FR-009**: Absent an explicit path, System MUST search the inherited
  environment path and a set of common installation directories.
- **FR-010**: System MUST provide a diagnostic that reports, for every known
  tool, whether it was found and at which path.

**Editor-provided models**

- **FR-011**: System MUST consider language models from any provider the editor
  exposes, not a single hardcoded vendor.
- **FR-012**: System MUST allow pinning a model family, and when a pin matches
  nothing MUST report what was available.

**Selection and visibility**

- **FR-013**: Under automatic preference, System MUST attempt backends in the
  order: local CLI, editor-provided models, user-supplied API key.
- **FR-014**: System MUST allow forcing any single backend, and MUST report
  failure rather than substituting another when a forced backend is unavailable.
- **FR-015**: System MUST display the backend and concrete model that produced
  each result.
- **FR-016**: System MUST record backend resolution and child-process lifecycle
  in the existing diagnostic log.

### Key Entities

- **Backend** — a source of completions. Gains a third kind: a local process,
  alongside editor-provided models and a keyed API.
- **Tool Preset** — named data pairing a label with a command, its arguments,
  and how its output is read. Adding a tool is a preset entry.
- **Resolved Tool** — a preset plus the absolute path it resolved to and the
  method used to find it, for diagnostics.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A user with an authenticated AI CLI, no API key, and no
  editor-provided models can compile a prompt within 2 minutes of installing,
  entering no credentials.
- **SC-002**: The tool is located successfully in 100% of launches regardless of
  how the editor was started, given it is installed and the environment is
  otherwise unmodified.
- **SC-003**: Latency budgets, superseding SC-003 of feature 001, which assumed
  a hosted backend: hosted backends median ≤15s and 90th percentile ≤30s; local
  CLI backends median ≤45s and 90th percentile ≤75s. The active backend is
  displayed during and after every compile so latency is attributable.

  *Revised during implementation.* The CLI figures were first set at ≤25s/≤45s
  from two measurements of 15.2s and 21.9s — but those used a 2.2KB synthetic
  prompt, not the real meta-prompt. Widened rather than quietly missed.

  **Measured against the revised budget (T030)**, seven end-to-end compiles on
  the owner's machine through `claude -p`, five of them with distinct intents:

  | | value |
  |---|---|
  | n | 7 |
  | min | 36.7s |
  | **median** | **43.3s** |
  | p90 | 45.5s |
  | max | 45.5s |

  The budget holds, but the median clears it by roughly 4% — thin enough that a
  slower machine, a larger repository context, or a longer intent would breach
  it. Recorded rather than smoothed over: the number is deliberately left at
  ≤45s so a regression is visible, instead of being widened until comfortable.

  All seven produced structurally valid specs (5–7 sections, 4–5 notes) with no
  malformed output, which is a better result than expected for a backend that
  cannot be constrained to a schema.

  This is a real cost, not a rounding error: a CLI compile takes roughly twice
  as long as a hosted one, which is why the active backend must be visible and
  why the elapsed counter exists.
- **SC-004**: Cancelling terminates the child process within 2 seconds, and zero
  orphaned processes remain afterwards, verified by process inspection.
- **SC-005**: The extension reads zero credential files belonging to other
  tools — verifiable by inspection of file access and of source.
- **SC-006**: 100% of backend failures name a specific cause; none report a
  generic error or an unusable partial result.
- **SC-007**: Adding support for a new AI command-line tool requires changes to
  preset data only, verifiable by the absence of accompanying logic changes.

## Assumptions

- **The user installs and authenticates their own CLI.** The extension does not
  install tools, run sign-in flows, manage sessions, or refresh tokens.
- **Subscription OAuth is out of scope permanently**, not deferred. There is no
  sanctioned third-party mechanism, and the alternative — reusing a first-party
  client's stored tokens — is prohibited by Constitution v1.1.0.
- **Each compile is a fresh one-shot invocation.** No session reuse, no
  conversation continuity, no warm process pool. Simplicity over latency.
- **CLI backends are inherently slower** than hosted APIs because they start a
  process per compile. Accepted, and reflected in the revised SC-003 rather than
  optimized away.
- **Presets ship for the tools named by the project owner** plus the ones already
  present on their machine; others are reached through the user-specified
  command.
- **Output arrives on standard output as text.** Structured or streaming output
  modes offered by particular tools are not used in this release.
