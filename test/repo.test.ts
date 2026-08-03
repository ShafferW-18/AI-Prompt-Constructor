import { describe, expect, it } from 'vitest';
import { EXCLUDED_PATHS, formatRepoContext, scanExcludeGlob } from '../src/core/repo.js';
import { repoContext } from './helpers/fixtures.js';

describe('formatRepoContext — absence (FR-020)', () => {
  it('returns empty string when there is no context at all', () => {
    expect(formatRepoContext(undefined)).toBe('');
  });

  it('returns empty string when the scan found nothing recognisable', () => {
    const empty = repoContext({
      languages: [],
      topLevelDirs: [],
      notableFiles: [],
      entryPointGuesses: [],
      totalFilesScanned: 0,
    });
    // An empty block is better than a block asserting the project is empty:
    // the prompt should simply omit workspace claims, not make false ones.
    expect(formatRepoContext(empty)).toBe('');
  });
});

describe('formatRepoContext — content', () => {
  it('names the workspace root', () => {
    expect(formatRepoContext(repoContext())).toContain('ai-prompt-constructor');
  });

  it('reports languages with counts', () => {
    expect(formatRepoContext(repoContext())).toContain('TypeScript (12 files)');
  });

  it('lists directories, notable files, and entry points', () => {
    const out = formatRepoContext(repoContext());
    expect(out).toContain('- src');
    expect(out).toContain('- package.json');
    expect(out).toContain('- src/extension/extension.ts');
  });

  it('includes an agent-doc excerpt when present', () => {
    const out = formatRepoContext(
      repoContext({ agentDocExcerpt: 'AGENTS.md:\nAlways run npm run check.' }),
    );
    expect(out).toContain('Always run npm run check.');
  });

  it('omits the agent-doc section when the excerpt is blank', () => {
    expect(formatRepoContext(repoContext({ agentDocExcerpt: '   ' }))).not.toContain('excerpt');
  });
});

describe('formatRepoContext — size is invariant to files scanned', () => {
  it('emits the same amount of text for 100 files as for 100,000', () => {
    // The reason the scan bound can be high: only aggregates are sent, never
    // the file list. A low bound therefore costs accuracy and buys nothing.
    // Getting this backwards once already caused a 1,460-file repository to be
    // truncated at 400, undercounting its primary language by 75%.
    const small = formatRepoContext(repoContext({ totalFilesScanned: 100 }));
    const huge = formatRepoContext(repoContext({ totalFilesScanned: 100_000 }));
    // Differs only by the digits in the scanned count.
    expect(Math.abs(huge.length - small.length)).toBeLessThan(10);
  });

  it('never emits the raw file list', () => {
    const out = formatRepoContext(
      repoContext({ totalFilesScanned: 50_000, languages: [{ name: 'C', fileCount: 40_000 }] }),
    );
    // Aggregates are cheap; a file list would not be. Keep it that way.
    expect(out.length).toBeLessThan(2000);
  });
});

describe('formatRepoContext — truncation (FR-018)', () => {
  it('states plainly that the listing is complete when it is', () => {
    const out = formatRepoContext(repoContext({ truncated: false, totalFilesScanned: 42 }));
    expect(out).toContain('Scanned 42 files');
    expect(out).toContain('complete for the scanned scope');
  });

  it('warns when the scan was truncated', () => {
    const out = formatRepoContext(repoContext({ truncated: true, totalFilesScanned: 5 }));
    expect(out).toContain('truncated at 5 files');
  });

  it('tells the model that absence is not proof of absence', () => {
    // Without this, a partial listing presented as complete invites the target
    // model to conclude that unlisted files do not exist — which is exactly the
    // kind of confident wrong answer grounding is meant to prevent.
    const out = formatRepoContext(repoContext({ truncated: true }));
    expect(out).toContain('does not mean a file does not exist');
  });
});

/**
 * The scan's exclusion glob.
 *
 * This is a regression suite for a bug that ran unnoticed for two features: the
 * exclusion list was joined with commas and handed to the editor's file search as a
 * single glob. A glob expresses alternatives as `{a,b}`, so a bare comma-joined string
 * is one literal pattern containing commas — it matches nothing, and every exclusion
 * silently did nothing.
 *
 * The damage was not cosmetic. Scans walked `node_modules`, exhausted the file budget
 * on dependencies, and reported the toolchain's languages as the project's: 2,043
 * JavaScript files and 1,072 TypeScript against the 2 and 52 actually present. The
 * model was handed the inverted answer as fact, by the feature whose entire purpose is
 * to stop it guessing.
 *
 * It survived because it lived in the adapter, which imports `vscode` and cannot be
 * unit tested. The list is pure data, so it belongs here — that move is most of the
 * fix, and these assertions are the rest.
 */
describe('scanExcludeGlob — the braces are load-bearing', () => {
  it('wraps several alternatives in braces', () => {
    expect(scanExcludeGlob(['**/a/**', '**/b/**'])).toBe('{**/a/**,**/b/**}');
  });

  it('never produces a bare comma-joined list', () => {
    // The exact shape of the original bug: valid-looking, and matches no path.
    const glob = scanExcludeGlob();

    expect(glob).toContain(',');
    expect(glob.startsWith('{'), `not brace-wrapped: ${glob}`).toBe(true);
    expect(glob.endsWith('}'), `not brace-wrapped: ${glob}`).toBe(true);
  });

  it('leaves a single alternative unwrapped', () => {
    expect(scanExcludeGlob(['**/only/**'])).toBe('**/only/**');
  });

  it('yields nothing for an empty list rather than an empty group', () => {
    // `{}` is not a pattern that excludes nothing — it is a pattern that may match
    // unexpectedly. An empty string is the honest way to say "no exclusions".
    expect(scanExcludeGlob([])).toBe('');
  });

  it('excludes the dependency directories the context type promises to omit', () => {
    // RepoContext.topLevelDirs documents "Excludes VCS and dependency directories".
    // While the glob was inert that comment was false, and node_modules was being
    // listed as project structure.
    for (const dir of ['node_modules', '.git', 'dist']) {
      expect(
        EXCLUDED_PATHS.some((p) => p.includes(dir)),
        `${dir} is not excluded`,
      ).toBe(true);
    }
  });

  it('keeps every pattern anchored so it matches at any depth', () => {
    // A pattern without a leading `**/` only matches at the workspace root, which
    // would miss a nested node_modules in any monorepo or worktree layout.
    for (const pattern of EXCLUDED_PATHS) {
      expect(pattern.startsWith('**/'), `${pattern} is not depth-anchored`).toBe(true);
    }
  });

  it('contains no pattern with a comma, which brace-joining would corrupt', () => {
    for (const pattern of EXCLUDED_PATHS) {
      expect(pattern).not.toContain(',');
    }
  });
});
