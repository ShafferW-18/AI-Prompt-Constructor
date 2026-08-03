# Specification Quality Checklist: Settings Surface

**Purpose**: Validate specification completeness and quality before implementation
**Created**: 2026-08-03
**Feature**: [spec.md](../spec.md)
**Path**: Light (Constitution v1.2.0) — no plan.md, so this checklist and the spec's
own Constitution Check are the whole pre-implementation gate.

## Content Quality

- [x] No implementation details (languages, frameworks, APIs)
- [x] Focused on user value and business needs
- [x] Written for non-technical stakeholders
- [x] All mandatory sections completed

## Requirement Completeness

- [x] No [NEEDS CLARIFICATION] markers remain
- [x] Requirements are testable and unambiguous
- [x] Success criteria are measurable
- [x] Success criteria are technology-agnostic (no implementation details)
- [x] All acceptance scenarios are defined
- [x] Edge cases are identified
- [x] Scope is clearly bounded
- [x] Dependencies and assumptions identified

## Feature Readiness

- [x] All functional requirements have clear acceptance criteria
- [x] User scenarios cover primary flows
- [x] Feature meets measurable outcomes defined in Success Criteria
- [x] No implementation details leak into specification
- [x] Constitution Check completed (light-path requirement)

## Notes

Validated 2026-08-03 in a single pass; all seventeen items pass. Three judgment
calls are recorded so a later reader can overturn them rather than rediscover them.

**Judgment call 1 — "the editor's own picker" names a mechanism.** FR-008 and the
Context section prescribe an implementation rather than only an outcome, which the
"no implementation details" item would normally reject. Kept deliberately: the
choice is load-bearing on *correctness*, not convenience. A form that writes one
configuration scope while another overrides it appears to work and does nothing, and
this extension runs remote where a third scope exists. Stating the outcome alone
("changes must take effect") would leave the reader free to build the thing that
cannot reliably satisfy it. SC-008 keeps the outcome checkable independently.

**Judgment call 2 — two counts are cited as success criteria.** SC-006 (eleven
settings, down from twelve) and SC-008 (zero configuration input controls) are
inventory assertions rather than user outcomes. Both are cheap to verify and both
guard against the failure this feature is most likely to drift into — accreting
settings, or growing a form by degrees. Verified against the current manifest: twelve
settings today.

**Judgment call 3 — FR-009's scope reporting is assumed feasible.** It depends on an
editor API for inspecting where a configuration value resolves from. Recorded in
Assumptions with a stated degradation: if unavailable, FR-009 weakens to naming the
value without its scope, while FR-010 still holds, because a write that failed to
apply is detectable by reading the value back.

**What this feature deliberately does not do:** build a settings panel. That was the
question asked, and the answer is no — for the scope-correctness reason above, and
because the editor's picker supplies keyboard operation, assistive-technology
support, fuzzy filtering, and palette discoverability that feature 003 had to build
by hand and verify by eye for the specification editor.

**Verified rather than asserted**: `defaultTarget` is already inert. The webview
restores `saved.targetId || msg.selectedTargetId`, so remembered state wins and the
documented setting has had no observable effect since the panel first remembered a
target. That is what makes FR-016 a removal rather than a repair.

**Requires a GUI session to verify**: SC-001 through SC-005 and SC-007. SC-003 needs
a deliberately conflicting scope override in place, which is the case most likely to
be skipped and the one the feature exists to get right.
