import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { gitDiffCapture } from '../core/gitDiffAttachments.js';
import type { GitDiffAttachmentCapture } from '../core/contextAttachments.js';
import { basename } from 'node:path';

const exec = promisify(execFile);

async function patch(root: string, scope: 'staged' | 'unstaged'): Promise<GitDiffAttachmentCapture> {
  const { stdout: top } = await exec('git', ['-C', root, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', maxBuffer: 64 * 1024 });
  if (top.trim() !== root) throw new Error(`Git repository root is outside --root: ${top.trim()}`);
  const args = ['-C', root, 'diff', '--no-ext-diff', '--no-textconv', '--no-color'];
  if (scope === 'staged') args.push('--cached');
  const [{ stdout }, { stdout: names }, { stdout: head }] = await Promise.all([
    exec('git', args, { encoding: 'utf8', maxBuffer: 2 * 1024 * 1024 }),
    exec('git', [...args, '--name-only'], { encoding: 'utf8', maxBuffer: 512 * 1024 }),
    exec('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8', maxBuffer: 64 * 1024 }).catch(() => ({ stdout: '' })),
  ]);
  return gitDiffCapture({
    repositoryUri: `file://${root}`, repositoryLabel: basename(root), scope, patch: stdout,
    headCommit: head.trim() || undefined,
    changedFileCount: names.split('\n').filter(Boolean).length,
  });
}

export async function collectGitDiff(root: string, mode: 'staged' | 'unstaged' | 'both'): Promise<GitDiffAttachmentCapture[]> {
  return mode === 'both' ? Promise.all([patch(root, 'staged'), patch(root, 'unstaged')]) : [await patch(root, mode)];
}
