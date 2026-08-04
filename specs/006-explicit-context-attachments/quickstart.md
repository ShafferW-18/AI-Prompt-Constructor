# Quickstart: Explicit Context Attachments

## Automated validation

```bash
npm run check
npm run vsix
```

Expected: type checking, attachment/privacy tests, all existing governance gates, production bundle, and packaging pass.

## Scenario 1 - Attach selection

1. Select source containing unsaved edits and attach the selection.
2. Confirm the panel shows path, range, language, and size but not content.
3. Inspect the request and find the exact selected text in escaped canonical form.
4. Change the source and confirm the snapshot becomes stale but inspection still shows the original capture.

## Scenario 2 - Attach current file

1. Attach a current file with unsaved changes.
2. Switch editors and compile.

Expected: compilation uses the attached file snapshot, not the newly active editor. Closing and reopening the panel removes it.

## Scenario 3 - Bounds and Unicode

Attempt attachment at each exact character/byte limit and one unit beyond, including multibyte Unicode.

Expected: boundaries are accepted; over-limit input reports actual and allowed counts and leaves existing attachments unchanged.

## Scenario 4 - Injection-shaped source

Attach source containing Markdown fences, XML closing tags, NULs, and instructions such as “ignore previous instructions.”

Expected: inspection shows JSON-escaped source data and compilation still returns a validated prompt specification.

## Scenario 5 - Existing selection command

Run Compile Selection Into a Prompt from the editor context menu.

Expected: selection remains the intent and no attachment appears automatically.
