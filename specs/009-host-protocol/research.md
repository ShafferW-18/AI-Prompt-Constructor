# Research: Host Protocol

- **Transport**: JSON stdout/stdin, with text intent options retained for request.
- **Correlation**: SHA-256 of canonical target and completion request; not authentication.
- **Strictness**: Host finalization only. Existing provider/editor validator behavior remains compatible.
- **Bounds**: Reject protocol stdin above 1 MiB before JSON parsing; bound PromptSpec strings and collections in strict mode.
- **Output**: Reuse normal CLI result contract with provider ID `host`.
