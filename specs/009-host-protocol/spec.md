# Feature Specification: Host Protocol

**Feature Branch**: `009-host-protocol`
**Created**: 2026-08-04
**Status**: Accepted
**Input**: Let an already-running agent compile prompts without launching a nested model.

## User Scenarios

### User Story 1 - Build a host request (P1)

`promptc request` produces a versioned canonical completion request and opaque finalize state without resolving a provider.

### User Story 2 - Validate and render host output (P2)

`promptc finalize` accepts one strict versioned host response, validates PromptSpec, and returns deterministic Markdown, spec, or normal result JSON.

## Requirements

- **FR-001**: Add model-free request and finalize commands.
- **FR-002**: Request MUST reuse compile/inspect root, grounding, attachment, Git, target, and intent options.
- **FR-003**: Request MUST emit a deterministic SHA-256 request ID.
- **FR-004**: Finalize state MUST bind request ID, target, and content-free context summaries.
- **FR-005**: Finalize MUST accept strict JSON only and reject unknown fields at every protocol and PromptSpec level.
- **FR-006**: Protocol stdin MUST be bounded before parsing.
- **FR-007**: Unsupported versions, wrong kinds, malformed JSON, and invalid state MUST fail without rendering.
- **FR-008**: Request/finalize MUST never resolve or invoke a provider.
- **FR-009**: Finalize MUST support markdown, json, spec, and root-contained output files.
- **FR-010**: Existing compile and inspect commands MUST remain compatible.

## Success Criteria

- **SC-001**: Request completion content is byte-identical to `buildCompletionRequest` for equivalent inputs.
- **SC-002**: Packaged request/finalize complete with a provider injection that throws if touched.
- **SC-003**: Request IDs are deterministic and change when canonical target/request changes.
- **SC-004**: Every unknown nested field and oversized input is rejected.

## Assumptions

- Native skills ship separately in feature 010.
- Host/model provenance is adapter-reported, not authenticated.
- Existing permissive provider extraction remains unchanged.
