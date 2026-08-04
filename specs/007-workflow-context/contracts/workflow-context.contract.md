# Contract: Workflow Context

Webview requests carry only actions or opaque IDs:

```ts
{ type: 'attachGitDiff' }
{ type: 'attachDiagnostics' }
{ type: 'applyRecipe'; id: string }
{ type: 'recipeAnswer'; id: string; proceed: boolean }
```

Host capture events containing patch or diagnostic content remain excluded from the webview allowlist. Recipe IDs resolve against the core table; webview-supplied intent is never trusted as a recipe.

Git and diagnostics attachments share canonical inspection, aggregate limits, staleness, refresh/removal, and no-persistence rules with feature 006.
