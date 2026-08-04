# Data Model: Explicit Context Attachments

## ContextAttachment

- `id`: opaque host-created identity used for individual refresh/removal
- `kind`: `selection | current-file | file`
- `sourceUri`: host-derived URI string used for source-change correlation
- `displayPath`: workspace-relative path where possible; unambiguous URI otherwise
- `languageId`: editor document language
- `content`: exact immutable editor text
- `documentVersion`: version at capture
- `range`: optional start/end zero-based line and character for selections
- `characterCount`: Unicode code points
- `utf8ByteCount`: UTF-8 bytes
- `stale`: whether the source changed after capture

Only the host may construct this entity. Core parsing validates all fields and recomputes content counts rather than trusting supplied numbers.

## AttachmentSummary

Content-free projection sent to the webview: kind, display path, language, range, counts, and stale state.

## AttachmentSet

Selection and current-file are singleton slots. Picked files are distinct by URI and
have no count limit. Replacement and multi-file batches are atomic: a failed capture
leaves the existing set untouched.

## CanonicalCompletionRequest

The existing provider-neutral `CompletionRequest`, constructed by one pure function from intent, target, repository context, attachments, signal/options, and provider capabilities. Inspection omits or describes non-serializable cancellation state but uses byte-identical system and message strings.

## State Transitions

- Attach: host capture -> core validation -> replace matching slot.
- Source changed: same URI with newer version -> mark matching snapshots stale; content unchanged.
- Refresh: new host capture -> validate -> replace slot and clear stale.
- Remove: delete slot.
- Compile: freeze current attachment array into start effect; later changes do not mutate the in-flight request.
- Close panel: discard every attachment.
- Attachment mutation after a successful compile: mark retained result `context-changed` stale.
