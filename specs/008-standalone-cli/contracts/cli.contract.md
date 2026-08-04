# Contract: `promptc`

## Commands

```text
promptc compile [intent] [options]
promptc inspect [intent] [options]
promptc render <spec.json> --target <preset>
promptc validate <spec.json>
promptc targets
promptc providers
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
