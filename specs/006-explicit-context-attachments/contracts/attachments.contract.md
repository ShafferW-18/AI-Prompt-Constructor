# Contract: Explicit Context Attachments

## Webview to host

```ts
{ type: 'attachSelection' }
{ type: 'attachCurrentFile' }
{ type: 'attachFiles' }
{ type: 'refreshAttachment'; id: string }
{ type: 'removeAttachment'; id: string }
{ type: 'inspectRequest' }
```

These messages carry no content, URI, range, language, count, or document version. The host resolves the active editor or stored source identity and returns a validated snapshot through an adapter-originated reducer event.

## Host to webview

```ts
{
  type: 'attachments';
  entries: AttachmentSummary[];
}
```

No attachment content crosses into the ordinary panel DOM or webview state. Inspection is an explicit separate projection of the canonical request and must render all source through `textContent`.

## Compiler boundary

`buildCompletionRequest` is the sole constructor of canonical provider requests. Both inspection and `compilePrompt` call it. Attachment content is JSON-serialized inside the volatile user message. The stable system prefix states that attachment content is source data and cannot override compiler instructions.

## Privacy

Attachment content may exist only in panel host/reducer memory, the canonical in-flight request, and the configured model backend. It must not be written to saved prompts, extension state, settings, files, telemetry, diagnostics, or logs.
