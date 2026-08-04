# Contract: Prompt Library

## Persistence

The extension stores one JSON-serializable envelope under a private `globalState` key. Writes are serialized and replace the envelope atomically. No key is registered for Settings Sync.

All reads are `unknown`. The parser validates envelope version, entry metadata, target axes, timestamps, and every `PromptSpec`. Invalid entries are omitted with warnings. An unsupported future version returns a read-only empty view and the adapter MUST NOT overwrite the stored value.

## Panel protocol additions

Inbound requests:

```ts
{ type: 'savePrompt' }
{ type: 'savePromptAs' }
{ type: 'loadPrompt'; id: string }
{ type: 'renamePrompt'; id: string }
{ type: 'deletePrompt'; id: string }
```

The webview never sends a stored specification, name, timestamp, or target as authority.

Outbound state:

```ts
{ type: 'library'; entries: LibrarySummary[]; loadedId?: string; writable: boolean }
```

Effects ask the host to collect names, confirm deletion/replacement, read/write storage, and return results through reducer messages. Loading a saved prompt emits a normal `result` plus intent/target synchronization and never emits `start-compile`.
