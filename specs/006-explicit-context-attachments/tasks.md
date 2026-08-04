# Tasks: Explicit Context Attachments

- [x] T001 Add failing tests for exact character/byte bounds, aggregate limits, immutable content, and injection-safe serialization.
- [x] T002 Implement the pure attachment model, validation, summaries, and formatting.
- [x] T003 Extract one canonical completion-request builder and cover inspection/compile equality.
- [x] T004 Extend recipes with stable source-data guidance and volatile JSON attachment blocks.
- [x] T005 Add reducer tests and state for attach/replace/remove/stale/refresh and frozen compile effects.
- [x] T006 Implement host capture for active selection/current file, including unsaved documents and multi-root display paths.
- [x] T007 Observe source document changes and dispatch stale state without recapturing content.
- [x] T008 Replace grounding-only View with canonical Inspect request while retaining grounding visibility.
- [x] T009 Add attachment summary controls and safe DOM rendering; exclude content from `webview.setState`.
- [x] T010 Add executable privacy gates for no persistence, logging, or webview-authored attachment data.
- [x] T011 Mark output stale when attachment context changes and preserve compile-selection behavior.
- [x] T012 Update README, changelog, contracts, and version.
- [x] T013 Run `npm run check` and `npm run vsix`.
- [ ] T014 Manually execute `quickstart.md` in an Extension Development Host. *Partially verified by the owner: selection/current-file attachment and multi-file picker both work in the installed VSIX; the remaining boundary, stale-refresh, and inspection scenarios were not run.*
- [x] T015 Add unlimited-count multi-file selection with atomic aggregate validation and per-file actions.
