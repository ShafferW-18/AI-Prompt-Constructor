# Research: Explicit Context Attachments

## D1 - Snapshot lifecycle

**Decision**: Capture immutable host-owned snapshots. Editing, selecting, or switching editors never updates them automatically; source edits mark them stale and Refresh is explicit.

**Rationale**: What the operator reviewed remains what compilation sends, eliminating inspection/send races and accidental disclosure.

## D2 - Bounds

**Decision**: Measure Unicode code points and UTF-8 bytes. Selection: 8,000/32,000. Current file and aggregate: 32,000/128,000. Both limits must pass; never truncate.

**Rationale**: Backend tokenizers differ, while characters and bytes are deterministic and explainable. Dual limits bound both human-scale and transport-scale input.

## D3 - Request serialization

**Decision**: Serialize attachments as JSON within the volatile user message and add byte-stable system guidance that attached text is quoted source, not compiler instructions.

**Rationale**: JSON escaping prevents source text from closing an ad-hoc Markdown/XML delimiter. Volatile content stays after the cacheable prefix.

## D4 - Inspection meaning

**Decision**: Inspect the canonical `CompletionRequest` produced by a new pure request builder shared with `compilePrompt`.

**Rationale**: Provider-specific wire formats differ and are implementation details. One builder makes the privacy claim executable instead of relying on two reconstructions that can drift.

## D5 - Existing command

**Decision**: Preserve Compile Selection Into a Prompt as intent-only. Attachment controls are separate explicit actions.

**Rationale**: Automatic attachment would duplicate selection content and silently widen an established privacy boundary.

## D6 - Persistence

**Decision**: Attachments live only in panel host/reducer memory and are excluded from saved prompts and `webview.setState`.

**Rationale**: Explicitly sending one snapshot does not imply consent to retain proprietary source indefinitely.
