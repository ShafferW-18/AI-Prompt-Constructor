# Feature Specification: Native Agent Skills

**Feature Branch**: `010-native-agent-skills`
**Created**: 2026-08-04
**Status**: Accepted

## Scope

Ship explicit-only `promptc` integrations for Claude Code, OpenCode, and Codex. Each integration uses `promptc request` and `promptc finalize`; none may invoke `promptc compile`.

## Requirements

- **FR-001**: Claude invocation is `/promptc`, OpenCode invocation is `/promptc`, and Codex invocation is `$promptc`.
- **FR-002**: Integrations MUST be explicit-only and MUST NOT auto-activate.
- **FR-003**: One canonical Agent Skill MUST define the workflow; wrappers MUST remain synchronized.
- **FR-004**: Every integration MUST run request before finalize and MUST NOT launch a nested model.
- **FR-005**: Add list/install/uninstall commands for claude, opencode, and codex with project/user scopes.
- **FR-006**: Installer MUST refuse overwrites by default, reject symlink escapes, and track owned files in a manifest.
- **FR-007**: Uninstall MUST remove only files whose hashes still match the installer manifest.
- **FR-008**: Integration templates MUST ship in npm and remain excluded from VSIX.
- **FR-009**: Product integration files MUST live under `integrations/`, separate from development Spec Kit skills.

## Success Criteria

- Claude and OpenCode discover installed project integrations.
- Temporary project/user installs and uninstalls preserve unrelated files.
- Static tests reject `promptc compile`, unsafe shell interpolation, and wrapper drift.
- Codex artifacts validate statically; runtime verification may remain deferred.
