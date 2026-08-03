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

function walkCss(): string[] {
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((entry) => {
      const full = join(dir, entry);
      return statSync(full).isDirectory() ? walk(full) : [full];
    });
  return walk(MEDIA).filter((f) => f.endsWith('.css'));
}
