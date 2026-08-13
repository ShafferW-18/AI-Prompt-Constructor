# Contract: `promptc`

## Commands

```text
promptc compile [intent] [options]
promptc inspect [intent] [options]
promptc request [intent] [options]
promptc finalize [response.json] [--format markdown|json|spec]
promptc render <spec.json> --target <preset>
promptc validate <spec.json>
promptc targets
promptc providers
promptc integrations list
promptc integrations install <claude|opencode|codex> --scope <project|user>
promptc integrations uninstall <claude|opencode|codex> --scope <project|user>
```

## Compile JSON

```json
{
  "schemaVersion": 1,
  "spec": {},
  "markdown": "...",
  "target": { "presetId": "claude-code", "surface": "agentic-cli", "dialect": "anthropic" },
  "compiler": { "providerId": "local-cli", "providerLabel": "Claude Code CLI", "modelId": "..." },
  "context": { "repositoryIncluded": true, "attachments": [] }
}
```

Normal machine output never includes attachment content. `inspect` is the explicit exception and prints canonical request content.

`request` is a versioned canonical request for the current host model and includes
explicit attachment content. `finalize` consumes one strict `promptc.host-response`
from stdin or a root-contained file and invokes no provider.
