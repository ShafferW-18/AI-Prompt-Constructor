import { describe, expect, it } from 'vitest';
import { gitDiffCapture } from '../src/core/gitDiffAttachments.js';

describe('Git diff attachment model', () => {
  it('preserves patch bytes and distinguishes scopes', () => {
    const patch = 'diff --git a/a.ts b/a.ts\n+const x = 1;\n';
    const staged = gitDiffCapture({ repositoryUri: 'file:///repo', repositoryLabel: 'repo', scope: 'staged', patch, headCommit: 'abc', changedFileCount: 1 });
    const unstaged = gitDiffCapture({ repositoryUri: 'file:///repo', repositoryLabel: 'repo', scope: 'unstaged', patch, changedFileCount: 1 });
    expect(staged.content).toBe(patch);
    expect(staged.id).not.toBe(unstaged.id);
    expect(staged.headCommit).toBe('abc');
  });
  it('rejects empty patches', () => {
    expect(() => gitDiffCapture({ repositoryUri: 'file:///repo', repositoryLabel: 'repo', scope: 'staged', patch: '', changedFileCount: 0 })).toThrow(/No staged changes/);
  });
});
