# Data Model: Workflow Context

## TextAttachment

Existing selection/current-file/file fields and lifecycle.

## GitDiffAttachment

- shared: id, kind `git-diff`, displayPath, content, counts, stale
- repositoryUri, repositoryLabel
- scope: `staged | unstaged`
- optional headCommit
- changedFileCount

## DiagnosticsAttachment

- shared: id, kind `diagnostics`, displayPath, content, counts, stale
- scope: `current-file | workspace`
- optional sourceUri
- includedCount, availableCount, omittedCount
- severities: errors and warnings

## WorkflowRecipe

- stable ID, label, description, static intent, suggested attachment kinds

No new persisted entity is introduced.
