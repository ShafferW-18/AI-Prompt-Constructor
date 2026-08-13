# Tasks: Native Agent Skills

- [x] T001 Define canonical skill and host wrapper static tests.
- [x] T002 Create Claude, Codex, and OpenCode templates.
- [x] T003 Implement integration destination and ownership-manifest policy.
- [x] T004 Add list/install/uninstall CLI parsing and execution.
- [x] T005 Add temporary project/user installer tests and symlink/overwrite gates.
- [x] T006 Package integration templates in npm but exclude them from VSIX.
- [x] T007 Update README, changelog, CLI contract, and version.
- [x] T008 Run tests, npm pack, VSIX, Claude discovery, and OpenCode discovery. *OpenCode discovered the installed project skill; Claude 2.1.231 accepted the installed skill structure. Codex is unavailable for runtime discovery.*
- [x] T009 Manually invoke `/promptc` in Claude and OpenCode; defer Codex if unavailable. *Verified by the owner: both hosts ran request/finalize with their current model and returned complete finalized prompts. Codex remains unavailable for runtime verification.*
