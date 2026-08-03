# Contract: Presentation Standard

**Feature**: `003-editable-spec-and-presentation`

The visual standard the panel is held to, stated as obligations rather than
adjectives, and separated by **what enforces each one**.

This document exists because "make it look good" is not a specification. The
constitution has no presentation principle and Principle VI tests structure while
leaving quality to review, so without something like this the visual half of
feature 003 would be ungateable. What follows is the part that can be made
mechanical, made mechanical — and an honest account of the part that cannot.

## The standard in one sentence

The panel should look deliberately designed, and derive every colour it uses from
the active theme.

**Amended 2026-08-03.** This previously read "indistinguishable from interface that
ships with the editor — not distinctive, not branded", and that was an
over-constraint of my own making rather than anything the requirements asked for.
FR-022 says colour must *derive* from the host theme; FR-028 forbids colour
*literals*. Neither forbids ambition. Conflating "introduces no colour of its own"
with "has no visual identity" produced a panel that was tidier than before and felt
like nothing had changed — a worse outcome than the risk it was avoiding.

The distinction that actually matters is **derived versus invented**, not plain
versus distinctive:

- `color-mix(in srgb, var(--vscode-foreground) 6%, transparent)` is derived. It
  produces a surface tint that tracks light, dark, and high-contrast themes without
  anyone having to enumerate them.
- `#1e1e2e` is invented. It is right in exactly one theme and wrong everywhere else.

So gradients, elevation, tinted surfaces, accent washes, and motion are all in
scope, provided every colour traces back to a `--vscode-*` token through `var()` or
`color-mix()`. A panel may have a strong visual identity and still be honest about
the theme it is living in.

What remains out of scope is an invented palette — anything that stops tracking the
editor. That is the line, and a test still enforces it.

## Obligations enforced by tests

These fail the quality gate. `npm run check` is the gate.

### 1. No colour originates from the panel

Colour literals — hex, `rgb()`, `rgba()`, `hsl()`, `hsla()`, and common named
colours — MUST NOT appear anywhere in `media/`, **including as a `var()`
fallback**.

Keywords that carry no colour of their own are permitted anywhere and are what a
fallback chain terminates in: `transparent`, `currentColor`, `inherit`, `unset`,
`initial`, `revert`.

```css
/* correct — chains tokens, terminates in a colourless keyword */
border-left-color: var(--vscode-inputValidation-errorBorder, var(--vscode-errorForeground, currentColor));

/* rejected — #be1100 is a colour this panel introduced */
border-left-color: var(--vscode-inputValidation-errorBorder, #be1100);
```

*This rule was tightened during implementation.* It originally exempted
fallbacks, and the gate consequently passed against a stylesheet whose validation
colours fall back to a literal red and blue — while the plan predicted it would
fail. Investigating that mismatch showed FR-028 contradicted SC-008 and the spec's
own edge case; see FR-028's amendment note. The strict rule costs nothing, because
a chain can always end in `currentColor`.

*Enforced by*: `test/presentation.test.ts`. **Expected to fail on the stylesheet as
it exists today** — four validation-colour fallbacks are a literal red and blue —
and correcting them is in scope for this feature. A gate that passes on first run
against unreviewed code is not testing anything.

*Honest limit*: the named-colour list is not all 148 CSS keywords. It covers what a
developer actually types. A gate that catches the realistic mistake now beats one
deferred until it is exhaustive.

### 2. Nothing is fetched to display the panel

No CSS `@import`, no `url()` pointing at a remote origin, no webfont, no remote
image. Every CSP source is `'none'`, a nonce, or `webview.cspSource`.

*Enforced by*: `test/webview-safety.test.ts`. Also Principle V and FR-029.

*Consequence accepted*: no icon font. Codicons would improve the callouts and would
require a `font-src` directive plus a shipped font file. Declined for this feature
so that FR-029 holds by construction rather than by review. Text labels with
theme-derived styling meet the requirement.

### 3. No markup reaches the DOM as markup

`innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, and
`new Function` MUST NOT appear in `media/`.

*Enforced by*: `test/webview-safety.test.ts`. Also FR-017.

## Obligations enforced by construction

These cannot regress without the code being restructured, which is a stronger
guarantee than a test.

### 4. Displayed text cannot become markup

The display model has no representation for markup — every field is literal text
destined for `textContent`. A `<context>` delimiter is nine characters and is
displayed as nine characters.

### 5. The type scale is the editor's

Font family and size derive from `--vscode-font-family` / `--vscode-font-size`,
and monospace contexts from `--vscode-editor-font-family` /
`--vscode-editor-font-size`. The panel defines no absolute font size in pixels;
relative adjustments use `em`.

This is what makes FR-023 hold under editor zoom without separate handling: zoom
becomes reduced effective width, which the layout already accommodates.

## Obligations verified by a human

No test can reach these. They are listed so the gap is explicit rather than
discovered later, and each has a step in [quickstart.md](../quickstart.md).

### 6. Legible in light, dark, and high contrast

Verified in Default Light+, Default Dark+, and one high-contrast theme. High
contrast is the one that actually finds bugs: it removes background fills that a
dark theme quietly supplies, so anything relying on a background rather than a
border disappears.

### 7. Usable at 320 CSS pixels

Every control reachable and operable, no content clipped, and **the page body does
not scroll horizontally**. Wide content — a long directive, a rendered code span —
scrolls within its own container instead.

### 8. Keyboard-complete with visible focus

Every interactive control reachable by Tab in an order that matches the visual
layout, with a focus indicator drawn from `--vscode-focusBorder`. Move-up and
move-down controls exist precisely so reordering has a keyboard path (research
D8).

### 9. Motion is suppressed on request

Under `prefers-reduced-motion: reduce`, no transition or animation that conveys no
information. Anything that remains must be information, not decoration.

### 10. Outcomes are announced

A screen reader announces compile completion and failure without the operator
hunting for what changed — a live region on the status, not a silent DOM swap.

## What this contract deliberately does not require

- **A distinctive appearance.** See the standard above. Looking like the editor is
  the goal, not a compromise toward it.
- **Full markdown fidelity.** The display covers what `render.ts` emits. Content
  outside that vocabulary must be safe and legible, not beautiful.
- **Animation.** Nothing in this feature needs motion to be understood. The
  progress display changes text, which is information; it does not need a
  spinner to prove it is alive.
- **Icon artwork or listing screenshots.** Out of scope; they belong with
  distribution. This feature makes the panel worth screenshotting.
