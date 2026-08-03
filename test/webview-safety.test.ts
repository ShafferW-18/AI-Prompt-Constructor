import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * FR-017 and FR-029 as executable gates.
 *
 * The panel displays model-authored text. A compiled prompt can contain anything
 * the model wrote, and the anthropic dialect legitimately contains `<context>`
 * tags that must appear literally rather than be parsed. Assigning text through
 * `textContent` makes both properties structural: there is no HTML parsing, so
 * there is no escaping step to get wrong.
 *
 * That guarantee survives only while nobody reaches for `innerHTML` because it
 * was convenient. Review is a weak guarantee for a rule like that; a failing
 * build is a strong one — the same argument `core-purity.test.ts` and
 * `no-credential-access.test.ts` make for their clauses.
 *
 * The CSP half enforces Principle V's network prohibition as a property of the
 * whole policy rather than a list of banned directives, so a future `font-src`
 * or `img-src` addition is caught by the same assertion.
 *
 * If this test fails: build the node and set `textContent`, or — for the CSP —
 * inline the asset rather than referencing an origin.
 */

const ROOT = process.cwd();
const MEDIA = join(ROOT, 'media');
const PANEL = join(ROOT, 'src', 'extension', 'panel.ts');

/** APIs that turn a string into markup. None has a legitimate use here. */
const MARKUP_APIS: Array<{ pattern: RegExp; what: string }> = [
  { pattern: /\.innerHTML\b/, what: 'innerHTML' },
  { pattern: /\.outerHTML\b/, what: 'outerHTML' },
  { pattern: /\.insertAdjacentHTML\b/, what: 'insertAdjacentHTML' },
  { pattern: /\bdocument\s*\.\s*write\b/, what: 'document.write' },
  { pattern: /\beval\s*\(/, what: 'eval' },
  { pattern: /\bnew\s+Function\s*\(/, what: 'new Function' },
  { pattern: /\.setHTMLUnsafe\b/, what: 'setHTMLUnsafe' },
  { pattern: /\bRange\s*\.\s*createContextualFragment\b/, what: 'createContextualFragment' },
];

/** A remote origin in any form. Local means `'none'`, a nonce, or cspSource. */
const REMOTE_ORIGIN = /(?:https?:|(?<![a-z0-9'"_-])\/\/)[^\s'";]*/i;

/** Directives whose value we inspect, wherever the policy is assembled. */
const CSP_DIRECTIVE = /\b(?:default|script|style|font|img|connect|media|worker|frame|child|object)-src\b/;

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

describe('FR-017 — no markup reaches the DOM as markup', () => {
  const files = walk(MEDIA).filter((f) => /\.(js|mjs|css)$/.test(f));

  it('finds webview assets to check', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it.each(files.map((f) => [relative(ROOT, f), f] as const))(
    '%s uses no markup-inserting API',
    (label, full) => {
      const source = readFileSync(full, 'utf8');
      const hits = MARKUP_APIS.filter(({ pattern }) => pattern.test(source)).map(
        ({ what }) => what,
      );

      expect(
        hits,
        `${label} uses ${hits.join(', ')}. The panel displays model-authored text, so ` +
          'every string must reach the DOM through textContent — build the node with ' +
          'createElement and assign its text (FR-017).',
      ).toEqual([]);
    },
  );
});

describe('FR-029 — nothing is fetched to display the panel', () => {
  it.each(
    walk(MEDIA)
      .filter((f) => f.endsWith('.css'))
      .map((f) => [relative(ROOT, f), f] as const),
  )('%s imports nothing and references no remote asset', (label, full) => {
    const css = readFileSync(full, 'utf8');

    expect(/@import\b/.test(css), `${label} uses @import (FR-029)`).toBe(false);

    const remoteUrls = (css.match(/url\((?:'|")?[^)'"]*(?:'|")?\)/g) ?? []).filter((u) =>
      REMOTE_ORIGIN.test(u),
    );
    expect(
      remoteUrls,
      `${label} references a remote asset: ${remoteUrls.join(', ')}. Inline it or drop it ` +
        '(Principle V, FR-029).',
    ).toEqual([]);
  });

  it('the panel CSP names no remote origin', () => {
    const source = readFileSync(PANEL, 'utf8');

    // Every line that mentions a CSP directive, wherever the policy is built.
    const directiveLines = source
      .split('\n')
      .map((line, i) => ({ line, number: i + 1 }))
      .filter(({ line }) => CSP_DIRECTIVE.test(line));

    expect(
      directiveLines.length,
      'no CSP directives found in panel.ts — has the policy moved? This gate must ' +
        'follow it (FR-029).',
    ).toBeGreaterThan(0);

    const offenders = directiveLines
      .filter(({ line }) => REMOTE_ORIGIN.test(line))
      .map(({ line, number }) => `panel.ts:${number}: ${line.trim()}`);

    expect(
      offenders,
      `the Content-Security-Policy names a remote origin:\n${offenders.join('\n')}\n` +
        "Every source must be 'none', a nonce, or webview.cspSource. Principle V permits " +
        'network requests only to the configured model backend, and the webview is not it.',
    ).toEqual([]);
  });

  it('the panel CSP still denies everything by default', () => {
    const source = readFileSync(PANEL, 'utf8');
    expect(
      /default-src\s+'none'/.test(source),
      "panel.ts no longer sets `default-src 'none'`. Every directive the policy omits " +
        'falls back to the default, so weakening it widens the surface silently.',
    ).toBe(true);
  });
});
