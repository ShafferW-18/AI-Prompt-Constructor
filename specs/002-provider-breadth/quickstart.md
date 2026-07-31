# Quickstart & Validation Guide: Provider Breadth

**Feature**: `002-provider-breadth` | **Date**: 2026-07-31

Scenarios map to the user stories in [spec.md](./spec.md). Scenarios 1–3 are the
ones that matter; 4–6 cover the failure modes most likely to be wrong.

## Prerequisites

At least one authenticated AI command-line tool. On the project owner's machine
that is `claude` in `~/.local/bin`, signed in through enterprise SSO — verified
working at 15–22s per compile.

```bash
npm install && npm run check && npm run build
```

Then **F5** for an Extension Development Host.

---

## Scenario 1 — Compile with no key and no Copilot (US1)

**Validates**: FR-001 → FR-007, SC-001

1. Run **Prompt Constructor: Clear Anthropic API Key**.
2. Set `promptConstructor.provider` to `local-cli`, forcing the CLI path so
   nothing can silently fall through and give a false pass.
3. Compile any intent.

**Expected**: a structured prompt within the SC-003 budget (median ≤25s, p90
≤45s). The status line names the CLI and its resolved path. **No credential was
entered at any point.**

This is the whole feature. If this fails, nothing else matters.

---

## Scenario 2 — Found regardless of how the editor launched (US2)

**Validates**: FR-008 → FR-010, SC-002

The bug this guards against has shipped twice in this project. Reproduce the
hostile condition directly:

```bash
env -i HOME="$HOME" PATH=/usr/bin:/bin code --extensionDevelopmentPath="$PWD"
```

That is a deliberately minimal `PATH` with no `~/.local/bin` — the same
environment a desktop-launched editor gets.

**Expected**: compilation still succeeds. The CLI is located via the known-directory
tier.

Then run **Prompt Constructor: Detect AI CLIs**.

**Expected**: every known preset listed with found/not-found, the resolved path,
which tier found it, and the `PATH` the extension actually inherited. That last
line is the most useful diagnostic in the feature — it is what turns "not found"
from a support round trip into a two-second answer.

---

## Scenario 3 — Ordering and visibility (US4)

**Validates**: FR-013 → FR-015

| Setting | Expected |
|---|---|
| `auto` with CLI present | CLI used; status line says so |
| `auto` with CLI absent | Falls through to editor models, quickly and silently |
| `copilot` with Copilot absent | **Error**, not a silent substitution |
| `anthropic` with no key | **Error** naming the key command |

The forced-backend cases are the point. A user who set `anthropic` and silently
received Copilot output would have no way to notice.

---

## Scenario 4 — Cancellation leaves nothing behind (SC-004)

**Validates**: FR-006, the single most likely thing to be subtly wrong

Before compiling:

```bash
pgrep -fa 'claude' | tee /tmp/before.txt | wc -l
```

Start a compile, press **Cancel** at ~3 seconds, wait 5, then:

```bash
pgrep -fa 'claude' | tee /tmp/after.txt | wc -l
diff /tmp/before.txt /tmp/after.txt && echo "NO ORPHANS ✅"
```

**Expected**: identical. Zero surviving processes.

An orphan here is not cosmetic — it holds a live model request open and consumes
quota after the user believes they stopped. Repeat for a timeout by setting
`promptConstructor.timeoutSeconds` to `5`.

---

## Scenario 5 — Failure messages name a cause (SC-006)

**Validates**: FR-007, the `CompileError` taxonomy

| Induce | Expected |
|---|---|
| Point `localCli.path` at a nonexistent file | Not found; falls through under `auto`, errors under `local-cli` |
| Sign out of the CLI, or point at the `unauth` fake | Authentication failure **with a remedy button naming the sign-in command** |
| Point at the `fail` fake | Generic failure with truncated stderr |
| Point at the `hang` fake | Timeout, with a **Show log** button |

**Pass condition**: four distinguishable messages. None generic, none a raw
stack trace.

Note the auth patterns are **unverified** — see research D7. If a real
signed-out CLI produces `backend-failed` instead of `unauthorized`, that is the
known gap, and the pattern needs updating rather than the classification logic.

---

## Scenario 6 — Constitution gates

**Validates**: Principles I and IV (v1.1.0)

```bash
npm run check
```

**Expected**: `core-purity.test.ts` passes (no `vscode` under `src/core/`, which
now includes the CLI provider), and `no-credential-access.test.ts` passes — no
source file references another tool's credential storage.

Then confirm behaviourally that nothing reads credentials during a compile:

```bash
# Linux; requires strace. Watch for opens under ~/.claude or ~/.codex
strace -f -e trace=openat -p "$(pgrep -f 'extensionHost' | head -1)" 2>&1 \
  | grep -E '\.claude/\.credentials|\.codex/auth'
```

**Expected**: no matches while compiling. The child process may open its own
credentials — that is the vendor's client doing its job. The **extension host**
must not.

---

## Automated coverage

`npm run check` runs type checking plus the suite. Scenarios 1–3 and 5's real-CLI
cases remain manual; everything else has a fake-executable equivalent.

| Test file | Covers |
|---|---|
| `localCli.test.ts` | stdin delivery and close, exit codes, stderr handling, timeout, cancellation |
| `localCli.test.ts` (`spawner` fake) | **Process-group kill; no orphans** — the automated form of Scenario 4 |
| `cliResolve.test.ts` | All three resolution tiers, symlinks, `searched` populated on success |
| `cliPresets.test.ts` | Preset integrity; adding one changes no logic (SC-007) |
| `no-credential-access.test.ts` | Constitution IV credential clause |
