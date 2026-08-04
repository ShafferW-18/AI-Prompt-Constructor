import { describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  collectNodeRepoContext,
  resolveReadableWithinRoot,
  resolveWritableWithinRoot,
} from '../src/cli/repoContext.js';

describe('Node repository scanner', () => {
  it('is deterministic, excludes dependencies, and skips symlinked directories', async () => {
    const root = await mkdtemp(join(tmpdir(), 'apc-scan-'));
    await mkdir(join(root, 'src'));
    await mkdir(join(root, 'node_modules'));
    await mkdir(join(root, 'outside'));
    await writeFile(join(root, 'src', 'index.ts'), '', 'utf8');
    await writeFile(join(root, 'node_modules', 'dep.js'), '', 'utf8');
    await writeFile(join(root, 'outside', 'secret.py'), '', 'utf8');
    await symlink(join(root, 'outside'), join(root, 'linked'));
    const context = await collectNodeRepoContext(root);
    expect(context.languages).toEqual([{ name: 'Python', fileCount: 1 }, { name: 'TypeScript', fileCount: 1 }]);
    expect(context.topLevelDirs).not.toContain('node_modules');
    expect(context.topLevelDirs).not.toContain('linked');
  });
  it('rejects a symlinked file that resolves outside root', async () => {
    const root = await mkdtemp(join(tmpdir(), 'apc-root-'));
    const outside = await mkdtemp(join(tmpdir(), 'apc-outside-'));
    await writeFile(join(outside, 'secret.txt'), 'secret', 'utf8');
    await symlink(join(outside, 'secret.txt'), join(root, 'linked.txt'));
    await expect(resolveReadableWithinRoot(root, 'linked.txt')).rejects.toThrow(/outside repository root/);
  });
  it('rejects a dangling output symlink that points outside root', async () => {
    const root = await mkdtemp(join(tmpdir(), 'apc-root-'));
    const outside = await mkdtemp(join(tmpdir(), 'apc-outside-'));
    await symlink(join(outside, 'created.txt'), join(root, 'output.txt'));
    await expect(resolveWritableWithinRoot(root, 'output.txt')).rejects.toThrow(/outside repository root/);
  });
});
