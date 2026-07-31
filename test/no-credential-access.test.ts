import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * Constitution v1.1.0, Principle IV, credential clause, as an executable gate.
 *
 * The extension must not read, copy, or replay credentials belonging to another
 * tool. Composing with a vendor's authenticated client is permitted — we spawn
 * `claude` and it authenticates itself, so no credential enters this process.
 * Reading its saved tokens and calling the API with them is not.
 *
 * This is the tempting shortcut for "use my subscription", it would breach
 * vendor terms, and this project is intended for public distribution. Principle
 * I is enforced by a test rather than review discipline; this clause deserves
 * the same treatment, because a rule that cannot be violated by accident is
 * worth more than one everybody agrees with.
 */

const ROOT = process.cwd();
const SRC = join(ROOT, 'src');

/** Credential stores belonging to tools we invoke or coexist with. */
const FORBIDDEN: Array<{ pattern: RegExp; what: string }> = [
  { pattern: /\.credentials\.json/, what: "Claude Code's credential store" },
  { pattern: /\.claude[/\\]\.credentials/, what: "Claude Code's credential store" },
  { pattern: /\.codex[/\\]auth/, what: "Codex's credential store" },
  { pattern: /\.config[/\\]anthropic/, what: "the Anthropic CLI's profile store" },
  { pattern: /auth\.json/, what: 'a generic auth token file' },
  { pattern: /\bANTHROPIC_API_KEY\b/, what: "another tool's API key environment variable" },
  { pattern: /\bOPENAI_API_KEY\b/, what: "another tool's API key environment variable" },
];

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

describe('Constitution IV — no credential reuse', () => {
  const files = walk(SRC).filter((f) => f.endsWith('.ts'));

  it('finds source files to check', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it.each(files.map((f) => [relative(ROOT, f), f] as const))(
    '%s does not reference another tool’s credentials',
    (label, full) => {
      const source = readFileSync(full, 'utf8');
      const hits = FORBIDDEN.filter(({ pattern }) => pattern.test(source)).map(
        ({ what }) => what,
      );

      expect(
        hits,
        `${label} references ${hits.join(', ')}. The extension must never read another ` +
          'tool’s stored credentials — invoke the tool and let it authenticate itself ' +
          '(Constitution v1.1.0, Principle IV).',
      ).toEqual([]);
    },
  );

  it('does not read the environment for credentials belonging to other tools', () => {
    // We may read our OWN settings and SecretStorage. Harvesting a key another
    // tool put in the environment is a different act.
    const all = files.map((f) => readFileSync(f, 'utf8')).join('\n');
    const envReads = all.match(/process\.env\.[A-Z_]+/g) ?? [];
    const suspicious = envReads.filter((e) => /KEY|TOKEN|SECRET|CREDENTIAL/.test(e));
    expect(suspicious, `suspicious environment reads: ${suspicious.join(', ')}`).toEqual([]);
  });
});
