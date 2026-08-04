# Quickstart: Saved Prompt Library

## Automated validation

```bash
npm install
npm run check
npm run vsix
```

Expected: type checking, all tests, production bundle, and VSIX packaging succeed.

## Scenario 1 - Save across panel lifetimes

1. Launch an Extension Development Host and compile a prompt.
2. Edit the specification and choose Save.
3. Close and reopen the panel, then open Saved prompts.

Expected: the named entry remains and loads with the edit, original intent, and target without showing compilation progress.

## Scenario 2 - Update and duplicate

1. Load an entry, edit it, and choose Save.
2. Reload it and confirm the edit persisted.
3. Choose Save as new and provide another name.

Expected: Save preserves the ID; Save as new creates a second entry.

## Scenario 3 - Replacement and deletion

1. Make an unsaved edit, then load another entry.
2. Decline and confirm the current prompt remains; repeat and accept.
3. Delete the loaded entry and decline once, then confirm.

Expected: no destructive action occurs without confirmation.

## Scenario 4 - Local privacy

Change workspaces and confirm the library remains. On Remote SSH, confirm it is specific to that remote host. No repository file changes and no network request should occur during any library operation.
