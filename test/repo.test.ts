import { describe, expect, it } from 'vitest';
import { formatRepoContext } from '../src/core/repo.js';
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
