# Feature Specification: Standalone CLI

**Feature Branch**: `008-standalone-cli`
**Created**: 2026-08-04
**Status**: Accepted
**Input**: Make the prompt compiler usable outside VS Code through a local-CLI-backed terminal command.

## User Scenarios

### User Story 1 - Compile from any terminal (P1)

Run `promptc compile "intent"` and receive validated rendered markdown using an already-authenticated Claude, Codex, or opencode CLI.

### User Story 2 - Inspect and operate offline (P2)

Inspect canonical requests, validate PromptSpec JSON, render an existing spec, and list targets without contacting a model.

### User Story 3 - Ground in a repository (P3)

Use an explicit root, repeatable file attachments, and staged/unstaged Git patches while retaining existing privacy bounds.

## Requirements

- **FR-001**: Ship a primary executable `promptc` command for Node 20+, retaining `apc` as a short alias.
- **FR-002**: Commands MUST include compile, inspect, render, validate, targets, and providers.
- **FR-003**: Compile MUST support authenticated local AI CLIs only in v1.
- **FR-004**: Intent MUST be accepted as a positional value, stdin, or an intent file.
- **FR-005**: Compile MUST support target, CLI preset/path/model, timeout, root grounding, repeatable files, Git diff, output format, and output file options.
- **FR-006**: Markdown output MUST go to stdout; progress/errors MUST go to stderr.
- **FR-007**: JSON output MUST follow one versioned machine-readable contract and exclude attachment content.
- **FR-008**: SIGINT MUST cancel the compile and return exit 130.
- **FR-009**: Filesystem reads MUST remain rooted under the explicit root and MUST NOT follow symlinked directories.
- **FR-010**: Grounding MUST collect names/paths plus the existing bounded agent-instruction excerpt, never ordinary file contents.
- **FR-011**: File and Git attachments MUST remain explicit, bounded, transient, and inspectable.
- **FR-012**: No API key option, credential file read, telemetry, or shell invocation may be introduced.
- **FR-013**: Build and package tests MUST execute the generated CLI artifact.
- **FR-014**: VS Code extension behavior and packaging MUST remain unchanged.

## Success Criteria

- **SC-001**: CLI and VS Code equivalent core inputs produce byte-identical canonical requests and rendered markdown.
- **SC-002**: Every command maps failures to documented stable exit codes.
- **SC-003**: Packaged compile works through a fake local executable with no editor host.
- **SC-004**: Grounding excludes dependencies, VCS data, symlinked directories, and paths outside root.
- **SC-005**: Existing extension and governance tests remain green.

## Assumptions

- Unix-like systems are the verified v1 platform; Windows process-tree cancellation remains documented as unverified.
- The working directory is the default root and is printed to stderr when grounding is active.
- Saved-library persistence, direct hosted API credentials, skills, MCP, and npm workspace restructuring are follow-up work.
