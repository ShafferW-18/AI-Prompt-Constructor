# Phase 0 Research: Provider Breadth

**Feature**: `002-provider-breadth` | **Date**: 2026-07-31

All Technical Context fields in [plan.md](./plan.md) are resolved; no
`NEEDS CLARIFICATION` markers remain. Findings marked **measured** were verified
on the project owner's machine before this document was written.

---

## D1. Deliver the prompt on stdin, then close it

**Decision**: Write the full prompt to the child's standard input and immediately
end the stream. Do not pass the prompt as a command-line argument.

**Measured**:

```
$ echo "Reply with exactly: STDIN_OK" | claude -p
STDIN_OK                                              exit 0

$ claude -p < /dev/null
Error: Input must be provided either through stdin or as a prompt argument
      when using --print                              (fast, no hang)
```

**Rationale**: This single mechanism satisfies two requirements that looked
independent in the spec. FR-005 needs delivery that is not bounded by argv
length — a grounded prompt against a large repository can be tens of kilobytes,
and while Linux `ARG_MAX` is comfortably above that, relying on it is a latent
platform-specific failure. FR-004 needs a tool that tries to prompt
interactively to fail fast rather than block forever — and after EOF it
*cannot* prompt, because there is nothing left to read.

The second measurement also shows the failure is clean and immediate rather than
a hang, which means a misconfigured tool surfaces as an error rather than
consuming the whole timeout budget.

**Alternatives considered**:
- *Prompt as argv* — simpler, and it worked in testing at 2.2 KB. Rejected
  because it fails unpredictably at some larger size and leaves stdin open, so
  an interactive tool would hang.
- *Temporary file plus a path argument* — no argv limit, but adds filesystem
  cleanup, a race on cancellation, and leaves prompt text on disk, which sits
  badly against Principle V.

---

## D2. Kill the process group, not the process

**Decision**: Spawn detached so the child leads its own process group. On
cancellation or timeout, signal the **group** (`kill(-pid)` on POSIX;
`taskkill /T /F` on Windows). Escalate `SIGTERM` → wait → `SIGKILL`.

**Rationale**: SC-004 requires zero orphans, and killing only the direct child
does not achieve it. An agentic CLI is frequently a launcher — a shell wrapper,
a Node process, or a tool that spawns helpers of its own. Signalling just the
pid we hold can leave grandchildren running, still holding a model request open
and still consuming quota, invisibly, after the user pressed Cancel.

Escalation matters because a well-behaved tool should get the chance to exit
cleanly, but a wedged one must not survive. The grace period is bounded by the
2-second budget in SC-004.

**Alternatives considered**:
- *Node's built-in `timeout`/`killSignal` on spawn* — kills only the direct
  child, and the timeout is not integrated with the `AbortSignal` the compile
  pipeline already races. Rejected on both counts.
- *`tree-kill` or similar dependency* — a small package would do this, but the
  platform logic is short enough to own, and Principle V argues for fewer
  third-party packages in a tool that handles source code.

---

## D3. Resolve the executable in three tiers

**Decision**: explicit user-configured absolute path → search the inherited
`PATH` → search a fixed list of common install directories. Cache the result for
the session. Expose the whole search through a diagnostic command.

**Rationale**: This project has already shipped this bug twice — `npm: command
not found` in a VS Code task, and nvm being invisible to non-interactive shells.
The cause is the same each time: a desktop-launched editor inherits a minimal
environment, while the developer's interactive shell has a much richer `PATH`
assembled by `~/.bashrc`. `claude` lives in `~/.local/bin`, which is a
`.bashrc`-added directory on this machine, so it is precisely the case that
fails.

Known directories to search: `~/.local/bin`, `/usr/local/bin`, `/opt/homebrew/bin`,
`/snap/bin`, `~/.bun/bin`, `~/.deno/bin`, and active Node version-manager bin
directories. Symlinks and wrapper scripts must be followed, not rejected.

The diagnostic is not a nicety. "Not found" without saying *where it looked* is
the difference between a two-second fix and a support round trip.

**Alternatives considered**:
- *Require an explicit path always* — robust and awful. Every user pays setup
  cost for a problem most will not have.
- *Spawn a login shell and ask it* (`bash -lc 'command -v claude'`) — resolves
  the environment correctly, but starts a shell per lookup, behaves differently
  across shells, and executes the user's profile scripts as a side effect of a
  path lookup. Kept as a possible last-resort tier, not a default.

---

## D4. Presets are data; a fourth field carries invocation shape

**Decision**: A preset is `{id, label, command, args, promptDelivery}`. Shipped:
`claude-code`, `codex`, `opencode`. Plus a user-specified command and args, so
an unanticipated tool needs no code change.

**Rationale**: Directly serves SC-007 and mirrors how `TARGET_PRESETS` already
works, which validated the pattern in feature 001. `promptDelivery` exists
because tools differ in how they take input — verified for `claude -p` (stdin),
assumed but unverified for the others. Encoding it as data means a tool that
only accepts argv is supportable without special-casing in the spawn path.

**Alternatives considered**:
- *One hardcoded invocation* — would work today for `claude` and break on the
  first tool that differs.
- *Full shell command string* — maximum flexibility, but invites quoting and
  injection problems, and makes argument escaping the user's problem.

---

## D5. Resolution order: CLI → editor models → API key

**Decision**: Under automatic preference, attempt the local CLI first. Any single
backend can be forced, and a forced-but-unavailable backend is an error rather
than a silent substitution.

**Rationale**: The owner's daily tools are CLIs. CLI-first costs a user without
one almost nothing, because absence is a filesystem check that fails in
milliseconds and falls through. The user who pays is the one with *both*, who is
choosing the slower path deliberately.

This ordering is why constitution v1.1.0 exists: v1.0.0 mandated that the
editor's model API be attempted first, which this would have violated. The
amendment kept the intent — no credential before first value — and demoted the
mechanism to preference.

Silent substitution is rejected because a forced backend is a statement of
intent. A user who set `anthropic` and silently got Copilot output would have no
way to notice.

---

## D6. Stop filtering editor models to one vendor

**Decision**: Call `selectChatModels()` with no vendor filter; keep the family
pin as an optional setting.

**Rationale**: Feature 001 hardcoded `{vendor: 'copilot'}`. The interface takes an
*optional* selector, so this was a self-imposed restriction, not a constraint.
Any extension can register a model provider; filtering by vendor name excludes
providers that do not exist yet, which is exactly what Principle II forbids
elsewhere in the codebase.

Cost: model quality now varies with whatever the user has installed. Mitigated
by naming the concrete model in the status line and keeping the pin available.

---

## D7. Distinguish absent, unauthenticated, and failed

**Decision**: Absent is a resolution-time filesystem outcome. Unauthenticated and
failed are both non-zero exits, separated by matching the tool's stderr against
per-preset auth-failure patterns, with an explicit fallback to a generic failure.

**Rationale**: SC-006 requires a named cause, and these three demand completely
different user actions: install something, run a sign-in command, or retry. The
first is cheap and certain. The other two are only distinguishable by output
inspection, which is inherently brittle — an upstream wording change silently
degrades an auth error into a generic one.

**Known gap, stated rather than hidden**: the auth-failure patterns are
unverified. The owner's CLI is authenticated, so the unauthenticated path could
not be observed. Patterns will be written from documentation and refined against
real output; until then the generic-failure fallback ensures a wrong pattern
produces a vaguer message, never a wrong one.

---

## D8. Test against fake executables, never a real AI CLI

**Decision**: `test/helpers/fakeCli/` holds small scripts covering: valid JSON,
fenced JSON, prose-wrapped JSON, hang forever, exit non-zero with an auth
message, exit non-zero generically, write to stderr but succeed, and spawn a
child then hang (orphan check).

**Rationale**: Constitution VI requires the core be testable with no network and
no host. A real AI CLI violates that comprehensively — it needs authentication,
network, quota, and takes 15–22 seconds per invocation. Fakes reproduce every
failure mode deterministically in milliseconds.

The orphan-check fake is the one that matters most: it is the only way to prove
SC-004 in an automated test, and process-group killing is the single most
likely thing in this feature to be subtly wrong.

---

## D9. Make the credential prohibition a build gate

**Decision**: `no-credential-access.test.ts` scans source for references to known
credential file locations and fails on any match.

**Rationale**: Constitution v1.1.0 added an explicit prohibition on reading
another tool's stored credentials, because doing so is the tempting shortcut for
"use my subscription" and would breach vendor terms in a publicly distributed
tool. Principle I is enforced by a test rather than review discipline, and this
clause deserves the same treatment: a rule that cannot be violated accidentally
is worth more than one everybody agrees with.

---

## Resolved unknowns summary

| Field | Resolution | Source |
|---|---|---|
| Prompt delivery | stdin, then close | D1, **measured** |
| Cancellation | detached spawn, kill process group, TERM→KILL | D2 |
| Tool resolution | explicit path → PATH → known dirs, cached | D3 |
| Extensibility | preset data with invocation shape | D4, SC-007 |
| Ordering | CLI → editor models → key; forced never substitutes | D5 |
| Editor models | no vendor filter, optional family pin | D6 |
| Error taxonomy | absent / unauthenticated / failed / timeout | D7, gap noted |
| Test strategy | fake executables per failure mode | D8 |
| Credential clause | enforced by test | D9 |
