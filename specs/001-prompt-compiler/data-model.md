# Phase 1 Data Model: Prompt Compiler

**Feature**: `001-prompt-compiler` | **Date**: 2026-07-31

Entities derived from [spec.md](./spec.md) § Key Entities, with fields,
relationships, and the validation rules implied by the functional requirements.
All types live in `src/core/` and are host-agnostic (Constitution I).

---

## Flow overview

```text
Intent ─┐
        ├─→ CompileRequest ─→ [LlmProvider] ─→ raw JSON ─→ validate ─→ PromptSpec
Target ─┤                                                                  │
RepoContext ─┘                                                             ▼
                                                          render(spec, dialect) → markdown
```

The model produces `PromptSpec` and nothing else. Rendering is a pure function
applied afterwards, so changing target dialect re-renders without another model
call **only** when surface is unchanged; a surface change alters prompt content
and therefore requires recompilation.

---

## Target modelling

### `Surface` (enum)

What the consuming tool is capable of. Drives prompt *content*.

| Value | Meaning |
|---|---|
| `agentic-cli` | Reads and writes files, runs commands (Claude Code, Codex, Cursor agent) |
| `ide-chat` | Sees open editor and selection; limited repository reach (Copilot Chat) |
| `web-chat` | No repository access; all context must be supplied by the user (claude.ai, ChatGPT) |
| `api` | Programmatic caller; no conversational framing; output must be parseable |

### `Dialect` (enum)

The structural idiom the consuming model responds to best. Drives prompt *form*.

| Value | Rendering behaviour |
|---|---|
| `anthropic` | XML-delimited context blocks, explicit role line, `##` section headings |
| `openai` | Markdown headers (`# Role`, `# Task`, `# Steps`, `# Output Format`), numbered steps |
| `google` | Markdown headers with explicit structure, similar to `openai` |
| `generic` | Plain markdown, no vendor-specific delimiters |

### `Target`

| Field | Type | Notes |
|---|---|---|
| `surface` | `Surface` | Required |
| `dialect` | `Dialect` | Required |

### `TargetPreset`

Pure data (Constitution II, SC-008). Adding an AI tool means adding a row here.

| Field | Type | Notes |
|---|---|---|
| `id` | `string` | Stable identifier, e.g. `claude-code` |
| `label` | `string` | Shown in the picker, e.g. "Claude Code" |
| `blurb` | `string` | One line explaining when to pick it |
| `target` | `Target` | The `(surface, dialect)` pair |

**Launch set** (8): `claude-code` (agentic-cli × anthropic), `codex`
(agentic-cli × openai), `cursor-agent` (agentic-cli × anthropic),
`copilot-chat` (ide-chat × openai), `claude-ai` (web-chat × anthropic),
`chatgpt` (web-chat × openai), `gemini` (web-chat × google),
`generic-api` (api × generic).

**Validation**: `id` unique across the set; every `id` referenced by the
`defaultTarget` setting must resolve, falling back to `claude-code` when it does
not.

### `SurfaceProfile` / `DialectProfile`

Capability and idiom descriptors resolved from the enums. These are what the
engine branches on — never a preset `id`.

`SurfaceProfile`: `readsFiles`, `runsCommands`, `seesEditorContext`,
`needsPastedContext`, `guidance` (text injected into the meta-prompt).

`DialectProfile`: `sectionStyle` (`xml | markdown`), `guidance`.

---

## `PromptSpec` — the intermediate representation

The compiler's output contract. This is what the model fills in and what the
renderer consumes.

| Field | Type | Required | Validation |
|---|---|:---:|---|
| `title` | `string` | ✓ | Non-empty after trim |
| `role` | `string` | ✓ | Non-empty; the persona assigned to the target model |
| `task` | `string` | ✓ | Non-empty; imperative statement of the work |
| `objective` | `string` | ✓ | Non-empty; *why*, so the target can resolve ambiguity itself |
| `context` | `string[]` | ✓ | May be empty; grounding facts, one per entry |
| `sections` | `PromptSection[]` | ✓ | **At least 1** (FR-002) |
| `outputFormat` | `OutputFormat` | ✓ | See below |
| `constraints` | `string[]` | ✓ | May be empty |
| `notes` | `PromptNote[]` | ✓ | May be empty; the user-facing knobs (FR-003) |

### `PromptSection`

| Field | Type | Required | Validation |
|---|---|:---:|---|
| `heading` | `string` | ✓ | Non-empty |
| `directives` | `string[]` | ✓ | At least 1 entry, each non-empty |

### `OutputFormat`

| Field | Type | Required | Validation |
|---|---|:---:|---|
| `medium` | `string` | ✓ | e.g. "Markdown report", "unified diff", "JSON object" |
| `structure` | `string[]` | ✓ | May be empty; ordered structural expectations |
| `tone` | `string` | — | Optional |

### `PromptNote`

| Field | Type | Required | Validation |
|---|---|:---:|---|
| `label` | `string` | ✓ | Non-empty |
| `body` | `string` | ✓ | Non-empty |

### Structural completeness rule (SC-002)

A `PromptSpec` is displayable only if `role`, `task`, `objective`,
`outputFormat.medium` are all non-empty **and** `sections.length >= 1`. Anything
failing this is rejected as malformed and reported per FR-005 — never rendered
partially.

---

## `RepoContext`

Produced by the extension, consumed by the core. The core defines the type; the
host fills it (Constitution I).

| Field | Type | Notes |
|---|---|---|
| `rootName` | `string` | Workspace folder name |
| `languages` | `{ name: string; fileCount: number }[]` | Sorted by `fileCount` descending |
| `topLevelDirs` | `string[]` | Excluding VCS and dependency directories |
| `notableFiles` | `string[]` | `README`, `AGENTS.md`, `CLAUDE.md`, manifests, CI config |
| `agentDocExcerpt` | `string \| undefined` | Short excerpt of an agent-instruction file if present |
| `entryPointGuesses` | `string[]` | Probable entry points |
| `totalFilesScanned` | `number` | Actual count scanned |
| `truncated` | `boolean` | True when `maxFiles` was reached (FR-018) |

**Validation**: absent entirely when grounding is disabled or no workspace is
open (FR-020). `truncated: true` must be stated in the rendered context so the
target model knows the picture is partial.

---

## Compilation

### `CompileRequest`

| Field | Type | Notes |
|---|---|---|
| `intent` | `string` | Rejected locally if empty after trim (FR-004) |
| `target` | `Target` | Resolved from the selected preset |
| `repo` | `RepoContext \| undefined` | Omitted when grounding is off |
| `signal` | `AbortSignal \| undefined` | Cancellation (FR-006) |

### `CompileResult`

| Field | Type | Notes |
|---|---|---|
| `spec` | `PromptSpec` | Validated |
| `markdown` | `string` | Rendered for `target.dialect` |
| `providerId` | `string` | Which backend served it |
| `modelId` | `string` | Reported back for transparency |

### `CompileError` taxonomy

Distinguishable causes, because SC-006 requires naming the likely cause rather
than surfacing a raw payload.

| Kind | Trigger | User-facing meaning |
|---|---|---|
| `empty-intent` | Blank intent | Local rejection, no request made |
| `no-backend` | No Copilot model and no credential | Explain both options |
| `consent-denied` | User declined the editor's model-access dialog | Re-invoke to retry |
| `unauthorized` | Credential rejected | Credential is wrong or expired |
| `malformed-output` | Response failed schema validation | Compilation produced unusable output; retry |
| `refused` | Model declined the request | Distinct from failure |
| `cancelled` | Caller aborted | No result shown |
| `timeout` | Exceeded the configured wall-clock budget | Nobody answered — distinct from the user cancelling |
| `network` | Transport failure | Connectivity, not credentials |

**Timeout is enforced by racing, not by signalling.** Aborting the signal is
necessary but not sufficient: a provider that ignores the signal, or a socket
that never closes, would leave the caller waiting forever. The compile races
the provider call against the abort so the budget holds regardless of provider
cooperation.

---

## Provider

### `ProviderCapabilities`

| Field | Type | Notes |
|---|---|---|
| `supportsConstrainedDecoding` | `boolean` | True only where the backend can pin output to a schema (research D3) |

### `LlmProvider`

| Member | Type | Notes |
|---|---|---|
| `id` | `string` | `copilot` \| `anthropic` |
| `label` | `string` | For display |
| `capabilities` | `ProviderCapabilities` | Drives whether a schema is sent |
| `complete(req)` | `Promise<CompletionResult>` | The single method the core depends on |

Full contract in [contracts/provider.contract.md](./contracts/provider.contract.md).

---

## State transitions

The panel is a small state machine; the transitions matter because FR-006
(cancellation) and SC-006 (no partial output) constrain them.

```text
        ┌──────────── recompile ─────────────┐
        │                                    │
     idle ──compile──→ compiling ──success──→ ready
        ▲                  │
        │                  ├──error────→ error ──retry──→ compiling
        └──── cancel ──────┘
```

**Invariants**:
- `compiling → cancelled` leaves the previously displayed result untouched and
  displays no partial output.
- `error` states always carry a `CompileError.kind`; the panel never renders a
  raw exception.
- Changing target while `compiling` is queued, not applied mid-flight.

---

## What is deliberately absent

No persisted entity exists. There is no `SavedPrompt`, `History`, or
`PromptLibrary` in this release — every compilation is transient until copied
(spec § Assumptions). The only durable state anywhere in the system is the
credential in `SecretStorage`.
