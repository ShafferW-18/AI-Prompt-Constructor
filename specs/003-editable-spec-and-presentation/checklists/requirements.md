# Specification Quality Checklist: Editable Spec and Presentation

**Purpose**: Validate specification completeness and quality before proceeding to planning
**Created**: 2026-08-03
**Feature**: [spec.md](../spec.md)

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

## Notes

Validated 2026-08-03 in a single pass — all sixteen items pass. No item required
a spec rewrite, so no iteration history is recorded. Three items passed on a
judgment call rather than cleanly, and those calls are documented below so a
later reader can overturn them rather than rediscover them.

**Judgment call 1 — the `## Context` section names concrete symbols.** It cites
`compilePrompt`, `src/core/`, and the `<context>` delimiter. Requirements
themselves are free of this: FR-001 to FR-029 are phrased in capability terms
("the retained specification", "the stages the engine already emits"). The
Context section is held to a different standard deliberately, matching feature
002, whose Context quotes `claude -p` and its measured latency. The section's
purpose is to argue *why* the feature is worth building, and here the argument is
precisely that the capability already exists and is discarded at a boundary —
which cannot be made without naming what exists. Judged a pass on the same
grounds 002 was.

**Judgment call 2 — SC-006 uses a web-technology unit.** "320 CSS pixels" is not
technology-agnostic in the strict sense. A width constraint has to be expressed
in some unit, and the panel is a webview, so any honest phrasing carries the same
coupling. Preferred over a vaguer "usable when narrow", which would not be
verifiable. Accepted as the least-bad option.

**Judgment call 3 — parts of the visual standard are inherently soft.** FR-015's
"visible structure" and US5's "reads as part of the editor" are the least
mechanically checkable statements in the document. This is the known limit of
specifying appearance, and it is the reason FR-028 and SC-008 exist: colour
discipline is the portion of the standard that *can* be automated, so it is the
portion that is gated by a check that fails the build. The remainder is verified
by a human, which the Assumptions section states outright rather than implying
that automation covers it.

**Verified rather than asserted.** SC-003's partition of the preset space — 28
unordered pairs, 6 sharing a surface, 22 crossing one — was computed from the
shipped preset table, not estimated. The distinction matters because the entire
staleness rule rests on that partition being correct.

**Coverage gap accepted.** FR-014 (the staleness rule must derive from the
surface and dialect axes rather than an enumeration of preset identities) has no
dedicated acceptance scenario, because it constrains construction rather than
behaviour. It is covered indirectly by SC-003. Feature 002 has the same shape at
FR-003, which is a Principle IV constraint covered by SC-005 and SC-007.

**Requires a GUI session to verify:** SC-006, SC-007, SC-010, and US5's
acceptance scenarios 1 through 6. This is the same constraint that leaves four
tasks open in feature 002, and it is recorded in Assumptions rather than left as
a surprise for whoever runs the validation.
