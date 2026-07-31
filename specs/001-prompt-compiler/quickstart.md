# Quickstart & Validation Guide: Prompt Compiler

**Feature**: `001-prompt-compiler` | **Date**: 2026-07-31

How to build, run, and prove this feature works. Scenarios map to the user
stories in [spec.md](./spec.md) and the success criteria they satisfy. This is a
validation guide, not an implementation guide — see `tasks.md` for the build
order.

---

## Prerequisites

| Requirement | Why | Check |
|---|---|---|
| Node.js 20+ and npm | Build and test toolchain | `node --version` |
| VS Code 1.95+ | `vscode.lm` API and the extension host | Help → About |
| An active Copilot subscription **or** an Anthropic API key | At least one backend must exist; the tool cannot supply model access | — |

Only one of the two backends is needed. Validating **both** paths requires both,
and Scenario 2 below specifically exercises the no-credential path.

---

## Setup

```bash
npm install
npm run check     # tsc --noEmit && vitest run
npm run build     # bundles to dist/extension.js
```

Launch the extension host: open the repository in VS Code and press **F5**
(Run → Start Debugging). A second VS Code window opens with the extension
loaded.

---

## Scenario 1 — Core compile loop (User Story 1)

**Validates**: FR-001 → FR-006, FR-021, FR-022, SC-002, SC-003, SC-005

1. In the extension host window, run **Prompt Constructor: Open Prompt
   Constructor** from the Command Palette (or `Ctrl+Alt+P` / `Cmd+Alt+P`).
2. Select target preset **Claude Code**.
3. Enter the intent:
   > `explain this codebase to a new team member`
4. Press **Compile**.

**Expected**:
- Output appears within 30 seconds (SC-003; median should be well under 15 s).
- The rendered prompt contains all five mandatory elements — a role line, a task
  statement, an objective, at least one decomposed section, and an explicit
  output-format specification (SC-002).
- A trailing usage-notes section is present and clearly separated from the
  prompt body (FR-003).
- **Copy** places the full markdown on the clipboard (FR-021).

Then, without touching the intent field, switch the target to **ChatGPT** and
recompile.

**Expected**: a new prompt in markdown-header idiom rather than XML-delimited
idiom, with context now framed as *"paste the following files"* rather than
*"read the following paths"* — because the surface changed from `agentic-cli` to
`web-chat`. Zero keystrokes were required in the intent field (SC-005).

### Negative check

Clear the intent and press **Compile**.

**Expected**: immediate local rejection explaining that an intent is required.
Verifiable as local by observing no network request and no perceptible delay
(FR-004).

---

## Scenario 2 — Zero-configuration first run (User Story 2)

**Validates**: FR-012 → FR-016, SC-001

Start from a clean state:

```
Command Palette → Prompt Constructor: Clear Anthropic API Key
```

Confirm `promptConstructor.provider` is `auto` (the default), then run Scenario 1
step 4.

**Expected**:
- On first compile, VS Code shows its own model-access consent dialog. Approving
  it completes the compile.
- **No credential prompt appears at any point** (FR-012, SC-001).
- The status line reports the Copilot backend and the concrete model that served
  the request.

### Credential path

Set `promptConstructor.provider` to `anthropic` and compile without storing a
key.

**Expected**: a message naming both options and offering to store a credential —
not a raw error (FR-013 edge case). Run **Prompt Constructor: Set Anthropic API
Key**, enter a key, and recompile successfully.

### Credential hygiene

After storing a key, grep the workspace and user settings:

```bash
grep -ri "sk-ant" ~/.config/Code/User/settings.json .vscode/ 2>/dev/null
```

**Expected**: no matches. The key exists only in `SecretStorage` (FR-016).

---

## Scenario 3 — Workspace grounding (User Story 3)

**Validates**: FR-017 → FR-020, **SC-004**

Open a workspace with a distinctive layout — this repository works well, since it
has `src/core/`, `src/extension/`, `.specify/`, and `specs/`.

Confirm `promptConstructor.grounding.enabled` is `true`. Compile:

> `audit this repository and explain what it does`

**Expected**:
- Before sending, the panel can display the collected workspace context on
  request (FR-019).
- The compiled prompt names directories that **actually exist** — `src/core/`,
  `specs/001-prompt-compiler/` — rather than plausible inventions like `lib/` or
  `app/`.

**Measuring SC-004**: extract every path-like token from the compiled prompt and
test each for existence:

```bash
# Paste the compiled prompt into /tmp/compiled.md first.
grep -oE '`[A-Za-z0-9_./-]+/[A-Za-z0-9_./-]*`' /tmp/compiled.md \
  | tr -d '`' | sort -u \
  | while read -r p; do
      [ -e "$p" ] && echo "OK   $p" || echo "MISS $p"
    done
```

**Pass condition**: at most 1 in 10 paths reported `MISS`. This is the single
most important number in the feature — it is the difference between grounding
and guessing, and it is the reason the tool runs in an editor rather than a
browser tab.

### Negative checks

- Set `grounding.enabled` to `false` and recompile → the prompt contains no
  repository specifics, and no workspace files are read (FR-018).
- Open a window with **no folder** and compile → compilation still succeeds, and
  the prompt omits workspace claims rather than inventing them (FR-020).
- Set `grounding.maxFiles` to `5` in a large repository → the collected context
  is marked truncated, and that fact appears in the rendered context (FR-018).

---

## Scenario 4 — Compile from selection (User Story 4)

**Validates**: FR-001 via selection entry point

1. In any file, type and select:
   > `need a prompt that reviews my PR for security problems`
2. Right-click → **Compile Selection Into a Prompt**.

**Expected**: the panel opens pre-populated with the selection as the intent and
begins compiling.

With nothing selected, the command is absent from the editor context menu.

---

## Scenario 5 — Failure handling (Edge Cases, SC-006)

**Validates**: FR-005, the `CompileError` taxonomy in
[data-model.md](./data-model.md)

| Induce | Expected message |
|---|---|
| Disconnect the network, compile | A connectivity problem, explicitly distinct from a credential problem |
| Store an invalid API key, set provider to `anthropic`, compile | Credential rejected — not a generic failure |
| Decline the VS Code consent dialog | Consent was declined, with how to retry |
| Press **Cancel** mid-compile | Compilation stops; **no partial output is displayed**; any previous result is left intact |

**Pass condition**: every case yields a human-readable explanation naming the
likely cause. No raw exception, stack trace, or half-formed prompt reaches the
panel (SC-006).

---

## Scenario 6 — Constitution and privacy gates

**Validates**: Constitution Principles I and V, SC-007, SC-008

```bash
npm run check
```

**Expected**: `test/core-purity.test.ts` passes, proving no file under
`src/core/` imports `vscode` (Principle I — the one violation the constitution
declares unjustifiable).

**Network egress (SC-007)**: with the extension host running, watch outbound
connections during a compile:

```bash
sudo ss -tp state established 2>/dev/null | grep -i code
```

**Expected**: connections only to the configured model backend. No analytics,
telemetry, or third-party hosts.

**Extensibility (SC-008)**: add a preset entry for a hypothetical new tool in
`src/core/target.ts`, rebuild, and confirm it appears in the picker and produces
correctly-shaped output — with **no other file modified**. `git diff --name-only`
should list exactly one source file.

---

## Automated coverage

`npm run check` runs type checking plus the unit suite. It does **not** cover the
extension host, so Scenarios 1–5 remain manual for this release.

| Test file | Covers |
|---|---|
| `render.test.ts` | Deterministic rendering; dialect-specific structure |
| `schema.test.ts` | Validator accepts conforming specs, rejects each malformed shape |
| `compile.test.ts` | Orchestration against `FakeProvider`, including error taxonomy |
| `target.test.ts` | Preset resolution; surface and dialect drive behaviour, preset ids do not |
| `json.test.ts` | Fenced, prose-wrapped, and truncated JSON extraction |
| `recipes.test.ts` | System prefix byte-stable across differing intents (caching) |
| `core-purity.test.ts` | Constitution Principle I gate |
