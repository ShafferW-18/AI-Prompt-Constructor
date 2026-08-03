import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * FR-028 and SC-008 as an executable gate: no colour originates from the panel.
 *
 * Every colour must come from the host editor's theme. A panel that introduces
 * its own palette looks broken in themes this project cannot enumerate, and that
 * failure is invisible to whoever develops in a single theme all day — which is
 * exactly why review does not catch it.
 *
 * This is the part of the presentation standard that can be made mechanical.
 * `contracts/presentation.contract.md` is honest that the rest — appearance in a
 * high-contrast theme, keyboard traversal, reduced motion — needs a human.
 *
 * A literal is forbidden **including inside a `var()` fallback**. A theme may
 * leave a token undefined, so a chain is fine — it just has to end in something
 * that carries no colour of its own:
 *
 *   correct:   var(--vscode-inputValidation-errorBorder, var(--vscode-errorForeground, currentColor))
 *   rejected:  var(--vscode-inputValidation-errorBorder, #be1100)
 *
 * The rule was tightened after this gate passed against a stylesheet the plan
 * predicted it would fail. FR-028 had exempted fallbacks, which contradicted
 * SC-008 ("zero colours originate from the panel") and the spec's own edge case
 * ("never an introduced brand colour"). The strict rule costs nothing, because
 * `currentColor` terminates any chain.
 *
 * If this test fails: use a `--vscode-*` token, or chain to one and end the chain
 * in `currentColor` or `transparent`.
 */

const ROOT = process.cwd();
const MEDIA = join(ROOT, 'media');

/**
 * Keywords that carry no colour of their own, so they cannot drift from a theme.
 * `transparent` and `currentColor` are the useful ones — the rest are CSS-wide.
 */
const COLOURLESS = new Set(['transparent', 'currentcolor', 'inherit', 'unset', 'initial', 'revert']);

/**
 * Named colours a developer actually types. Deliberately not all 148 CSS
 * keywords: an exhaustive list would be noise, and a gate that catches the
 * realistic mistake now beats one deferred until it can catch every conceivable
 * one. Stated as a limit in the contract rather than pretended away.
 */
const NAMED = [
  'black', 'white', 'red', 'green', 'blue', 'yellow', 'orange', 'purple', 'pink',
  'brown', 'gray', 'grey', 'cyan', 'magenta', 'silver', 'gold', 'navy', 'teal',
  'olive', 'maroon', 'lime', 'aqua', 'fuchsia', 'indigo', 'violet', 'crimson',
  'salmon', 'khaki', 'beige', 'ivory', 'azure', 'coral', 'plum', 'orchid',
  'tomato', 'wheat', 'turquoise', 'lavender', 'darkred', 'darkblue', 'darkgreen',
  'lightblue', 'lightgreen', 'lightgray', 'lightgrey', 'whitesmoke', 'dimgray',
];

/**
 * Neutralise custom-property *names* so they cannot be mistaken for values,
 * while leaving everything else — crucially, `var()` fallback arguments —
 * exposed to the scan.
 *
 * This is the whole trick behind the strict rule. A token name such as
 * `--vscode-inputValidation-errorBorder` is not a colour and must not be
 * reported, but the `#be1100` sitting next to it as its fallback must be. So the
 * names go, the values stay.
 */
function stripTokenNames(css: string): string {
  return css.replace(/--[a-zA-Z0-9-]+/g, 'TOKEN');
}

/**
 * The value side of a declaration, per line, with token names already neutralised.
 *
 * Line-oriented on purpose: it keeps exact line numbers in the failure message,
 * which is the difference between a useful gate and an annoying one. Taking
 * everything after the first colon also means a selector line such as
 * `button:hover {` contributes only ` hover {`, which contains no colour.
 *
 * Only ID selectors could otherwise produce a false positive — `#fed` is a valid
 * selector and a valid colour — and restricting to declaration values removes
 * that class of mistake entirely.
 */
function declarationValues(css: string): Array<{ number: number; value: string }> {
  return css.split('\n').flatMap((raw, index) => {
    const line = stripTokenNames(raw.replace(/\/\*.*?\*\//g, ''));
    const colon = line.indexOf(':');
    if (colon === -1) return [];
    return [{ number: index + 1, value: line.slice(colon + 1) }];
  });
}

function colourLiteralsIn(value: string): string[] {
  const found: string[] = [];

  for (const hex of value.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []) {
    found.push(hex);
  }
  for (const fn of value.match(/\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\s*\(/g) ?? []) {
    found.push(`${fn.trim()}…)`);
  }
  for (const word of value.match(/[a-zA-Z]+/g) ?? []) {
    const lower = word.toLowerCase();
    if (COLOURLESS.has(lower)) continue;
    if (NAMED.includes(lower)) found.push(word);
  }

  return found;
}

describe('FR-028 — no colour originates from the panel', () => {
  const files = walkCss();

  it('finds stylesheets to check', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it.each(files.map((f) => [relative(ROOT, f), f] as const))(
    '%s defines no colour of its own',
    (label, full) => {
      const offenders = declarationValues(readFileSync(full, 'utf8'))
        .flatMap(({ number, value }) =>
          colourLiteralsIn(value).map((literal) => `${label}:${number}: ${literal}`),
        );

      expect(
        offenders,
        `colour literals outside a var() fallback:\n${offenders.join('\n')}\n\n` +
          'Every colour must come from the host theme (FR-028, SC-008). Use a ' +
          '--vscode-* token; if none fits, put the literal in a var() fallback and ' +
          'chain to another token first.',
      ).toEqual([]);
    },
  );

  it('derives type from the host rather than from absolute pixel sizes', () => {
    // FR-023 holds under editor zoom only if type scales with it, so an absolute
    // font-size is the same class of mistake as a hardcoded colour: it looks
    // right on the machine it was written on.
    const offenders = files.flatMap((full) => {
      const label = relative(ROOT, full);
      return readFileSync(full, 'utf8')
        .split('\n')
        .map((line, index) => ({ line, number: index + 1 }))
        .filter(({ line }) => /\bfont-size\s*:/.test(line))
        .filter(({ line }) => /\b\d+(?:\.\d+)?px\b/.test(stripTokenNames(line)))
        .map(({ line, number }) => `${label}:${number}: ${line.trim()}`);
    });

    expect(
      offenders,
      `absolute font sizes:\n${offenders.join('\n')}\n\nDerive from --vscode-font-size ` +
        'or --vscode-editor-font-size, or scale with em, so editor zoom behaves like ' +
        'reduced width rather than as a separate case (FR-023).',
    ).toEqual([]);
  });
});

describe('FR-023 to FR-025 — the mechanical half of the layout standard', () => {
  const css = (): string => walkCss().map((f) => readFileSync(f, 'utf8')).join('\n');

  it('declares no absolute width, which would break a 320px panel', () => {
    // A fixed pixel width is the single most common way a panel stops fitting.
    // Percentages, flex bases in rem, and grid minmax() all survive; `width: 480px`
    // does not.
    // Matched anywhere on the line, not just at its start: a rule written on one
    // line — `.rendered { width: 480px; }` — must be caught too. That case slipped
    // through the first version of this test, which is why the gate was checked by
    // deliberately breaking it rather than assumed to work.
    //
    // The leading boundary keeps `border-width: 1px` out of scope, which is a
    // legitimate hairline rather than a layout width.
    const ABSOLUTE_WIDTH = /(?:^|[{;\s])(?:min-|max-)?width\s*:\s*[^;}]*\b\d+(?:\.\d+)?px\b/;

    const offenders = walkCss().flatMap((full) => {
      const label = relative(ROOT, full);
      return readFileSync(full, 'utf8')
        .split('\n')
        .map((line, index) => ({ line, number: index + 1 }))
        .filter(({ line }) => ABSOLUTE_WIDTH.test(stripTokenNames(line)))
        .map(({ line, number }) => `${label}:${number}: ${line.trim()}`);
    });

    expect(
      offenders,
      `absolute widths:\n${offenders.join('\n')}\n\nUse relative units so the panel ` +
        'holds at 320 CSS pixels and under editor zoom (FR-023, SC-006).',
    ).toEqual([]);
  });

  it('sizes media-query breakpoints in relative units', () => {
    // A px breakpoint ignores zoom, so a zoomed-in operator gets the wide layout in
    // a narrow space — which is the failure FR-023 is about, arriving by a side
    // door.
    const breakpoints = [...css().matchAll(/@media[^{]*\(\s*(?:min|max)-width\s*:\s*([^)]+)\)/g)].map(
      (m) => (m[1] ?? '').trim(),
    );

    expect(breakpoints.length, 'no responsive breakpoints found').toBeGreaterThan(0);
    for (const value of breakpoints) {
      expect(value, `breakpoint "${value}" is not in rem or em`).toMatch(/(?:rem|em)$/);
    }
  });

  it('stops the page body scrolling sideways', () => {
    // SC-006 is specific: wide content scrolls in its own container, the page never
    // does. Both halves have to be present.
    expect(css()).toMatch(/body\s*\{[^}]*overflow-x\s*:\s*hidden/);
    expect(
      (css().match(/overflow-x\s*:\s*auto/g) ?? []).length,
      'no container is allowed to scroll, so wide content has nowhere to go',
    ).toBeGreaterThan(0);
  });

  it('draws focus from the theme, on focus-visible', () => {
    // FR-024. `:focus` alone would ring a button on mouse click; `:focus-visible`
    // shows it for keyboard traversal, which is who the requirement is for.
    expect(css()).toContain(':focus-visible');
    expect(css()).toMatch(/:focus-visible[^{]*\{[^}]*--vscode-focusBorder/);
  });

  it('honours a request for reduced motion', () => {
    // FR-025. Nothing animates today, so this is a guard rather than a fix — which
    // is exactly when it is cheapest to add.
    expect(css()).toMatch(/@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/);
  });

  it('uses global border-box, so padding cannot widen a column', () => {
    expect(css()).toMatch(/\*[^{]*\{[^}]*box-sizing\s*:\s*border-box/);
  });
});

describe('FR-027 and SC-010 — the first-run state', () => {
  const panelSource = readFileSync(
    join(ROOT, 'src', 'extension', 'panel.ts'),
    'utf8',
  );

  it('states what the panel does before anything is compiled', () => {
    expect(panelSource).toContain('id="empty-state"');
    expect(panelSource).toMatch(/class="empty-lead"/);
  });

  it('offers an example intent', () => {
    expect(panelSource).toContain('id="example"');
    // SC-010 requires the example to compile unmodified. Its text is the intent,
    // so it has to read as a request rather than as a label like "Try me".
    const example = /id="example"[^>]*>([^<]+)</.exec(panelSource)?.[1]?.trim() ?? '';
    expect(example.length, 'the example is too short to be a real intent').toBeGreaterThan(20);
    expect(example.split(/\s+/).length).toBeGreaterThan(3);
  });
});

function walkCss(): string[] {
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((entry) => {
      const full = join(dir, entry);
      return statSync(full).isDirectory() ? walk(full) : [full];
    });
  return walk(MEDIA).filter((f) => f.endsWith('.css'));
}
