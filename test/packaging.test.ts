import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * What ships in the `.vsix`.
 *
 * `.vscodeignore` says only `dist/`, `media/`, README, CHANGELOG, LICENSE, and
 * `package.json` ship, and that agent instructions "must never ship". That claim was
 * false: the ignore file listed `HANDOFF.md`, glob matching is case-sensitive, and a
 * `handoff.md` was packaged into a published extension — a development document
 * describing internal state, shipped to users.
 *
 * Nothing noticed, because the packaged file list is printed and not asserted. So the
 * rule gets a gate (Principle VII): every root-level markdown file that is not
 * user-facing must be excluded, whatever its casing.
 *
 * This checks the ignore *rules*, not the built artifact — building a `.vsix` in a
 * unit test would be slow and would need `vsce`. It therefore catches a missing or
 * mis-cased rule, which is the failure that happened, and not a bug in the packager
 * itself.
 */

const ROOT = process.cwd();

/** Markdown a user is meant to receive. Everything else is ours. */
const SHIPPED_DOCS = new Set(['README.md', 'CHANGELOG.md']);

function ignoreRules(): string[] {
  return readFileSync(join(ROOT, '.vscodeignore'), 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'));
}

function rootMarkdown(): string[] {
  return readdirSync(ROOT, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.md'))
    .map((e) => e.name);
}

/**
 * Does this ignore rule match this filename?
 *
 * Supports the subset of glob the ignore file actually uses for root-level files:
 * `*` (any run of non-separator characters) and `[abc]` character classes. Anything
 * with a `/` is a directory rule and cannot match a bare filename, so it is skipped
 * rather than half-interpreted.
 */
function matches(rule: string, filename: string): boolean {
  if (rule.includes('/') || rule.startsWith('!')) return false;

  let pattern = '';
  for (let i = 0; i < rule.length; i += 1) {
    const ch = rule[i];
    if (ch === '[') {
      const close = rule.indexOf(']', i);
      if (close === -1) return false;
      pattern += rule.slice(i, close + 1);
      i = close;
    } else if (ch === '*') {
      pattern += '[^/]*';
    } else {
      pattern += ch.replace(/[.+?^${}()|\\]/g, '\\$&');
    }
  }
  return new RegExp(`^${pattern}$`).test(filename);
}

describe('the packaged extension carries no development documents', () => {
  it('has rules to check', () => {
    expect(ignoreRules().length).toBeGreaterThan(0);
    expect(rootMarkdown()).toContain('README.md');
  });

  it('excludes every root markdown file except the user-facing two', () => {
    const rules = ignoreRules();
    const leaked = rootMarkdown()
      .filter((name) => !SHIPPED_DOCS.has(name))
      .filter((name) => !rules.some((rule) => matches(rule, name)));

    expect(
      leaked,
      `these would be packaged into the .vsix: ${leaked.join(', ')}\n\n` +
        'Add a rule to .vscodeignore. Remember the matching is case-sensitive — a ' +
        'HANDOFF.md rule does not exclude handoff.md, which is how a development ' +
        'document shipped to users once already.',
    ).toEqual([]);
  });

  it('keeps the user-facing documents shippable', () => {
    // The mirror of the above: over-broad exclusions would ship an extension with
    // no readme, which is a worse first impression than a missing feature.
    const rules = ignoreRules();
    for (const doc of SHIPPED_DOCS) {
      const excluded = rules.filter((rule) => matches(rule, doc));
      expect(excluded, `${doc} is excluded by: ${excluded.join(', ')}`).toEqual([]);
    }
  });

  it('excludes agent instruction files whatever their casing', () => {
    // These can accumulate credentials and private context, so a casing variant
    // slipping through is the same defect with a worse payload.
    const rules = ignoreRules();
    for (const name of ['AGENTS.md', 'agents.md', 'CLAUDE.md', 'claude.md']) {
      expect(
        rules.some((rule) => matches(rule, name)),
        `${name} is not excluded`,
      ).toBe(true);
    }
  });
});
