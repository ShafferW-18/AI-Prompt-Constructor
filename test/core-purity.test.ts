import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * Constitution Principle I (NON-NEGOTIABLE) as an executable gate.
 *
 * The constitution declares this the one violation with no justification path,
 * precisely because it is the easiest to commit by accident — a single
 * convenient import while implementing. Review discipline is a weak guarantee;
 * a failing build is a strong one.
 *
 * If this test fails: the offending file belongs in src/extension/, or the
 * capability it needs should be expressed as an interface the core declares
 * and the host implements.
 */

// vitest runs with the project root as cwd (see vitest.config.ts).
const ROOT = process.cwd();
const CORE_DIR = join(ROOT, 'src', 'core');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

describe('Constitution I — portable core', () => {
  const files = walk(CORE_DIR).filter((f) => f.endsWith('.ts'));

  it('finds core source files to check', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it.each(files.map((f) => [relative(ROOT, f), f] as const))(
    '%s does not import vscode',
    (_label, full) => {
      const source = readFileSync(full, 'utf8');
      // Covers: import ... from 'vscode', import 'vscode', require('vscode'),
      // and dynamic import('vscode'), with either quote style.
      const offenders = [
        /\bfrom\s+['"]vscode['"]/,
        /\bimport\s+['"]vscode['"]/,
        /\brequire\s*\(\s*['"]vscode['"]\s*\)/,
        /\bimport\s*\(\s*['"]vscode['"]\s*\)/,
      ].filter((re) => re.test(source));

      expect(
        offenders,
        `${full} imports vscode, violating Constitution Principle I. ` +
          'Move it to src/extension/, or declare an interface in core and implement it in the host.',
      ).toEqual([]);
    },
  );
});
