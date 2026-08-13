import { describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  installIntegration,
  integrationHosts,
  uninstallIntegration,
} from '../src/cli/integrations.js';

async function roots(): Promise<{ project: string; home: string }> {
  return {
    project: await mkdtemp(join(tmpdir(), 'promptc-project-')),
    home: await mkdtemp(join(tmpdir(), 'promptc-home-')),
  };
}

describe('native integration installer', () => {
  it('lists the three supported hosts', () => {
    expect(integrationHosts()).toEqual(['claude', 'opencode', 'codex']);
  });

  it.each(['claude', 'opencode', 'codex'] as const)(
    'installs and uninstalls %s project integration through owned hashes',
    async (host) => {
      const { project, home } = await roots();
      const installed = await installIntegration({ host, scope: 'project', projectRoot: project, home });
      expect(installed.length).toBeGreaterThan(0);
      for (const path of installed) expect((await readFile(path, 'utf8')).length).toBeGreaterThan(50);
      const removed = await uninstallIntegration({ host, scope: 'project', projectRoot: project, home });
      expect(removed).toEqual(installed);
    },
  );

  it('supports user-scope OpenCode paths', async () => {
    const { project, home } = await roots();
    const installed = await installIntegration({
      host: 'opencode', scope: 'user', projectRoot: project, home,
    });
    expect(installed).toContain(join(home, '.config', 'opencode', 'commands', 'promptc.md'));
  });

  it('refuses overwrites unless forced and refuses uninstalling modified files', async () => {
    const { project, home } = await roots();
    const destination = join(project, '.claude', 'skills', 'promptc', 'SKILL.md');
    await mkdir(join(project, '.claude', 'skills', 'promptc'), { recursive: true });
    await writeFile(destination, 'mine', 'utf8');
    await expect(installIntegration({ host: 'claude', scope: 'project', projectRoot: project, home }))
      .rejects.toThrow(/Refusing to claim/);
    await installIntegration({ host: 'claude', scope: 'project', projectRoot: project, home, force: true });
    await writeFile(destination, 'edited after install', 'utf8');
    await expect(uninstallIntegration({ host: 'claude', scope: 'project', projectRoot: project, home }))
      .rejects.toThrow(/Refusing to remove modified/);
  });

  it('refuses to claim an identical unowned file without force', async () => {
    const { project, home } = await roots();
    const first = await installIntegration({ host: 'claude', scope: 'project', projectRoot: project, home });
    await rm(join(project, '.promptc', 'integrations.json'));
    await expect(installIntegration({ host: 'claude', scope: 'project', projectRoot: project, home }))
      .rejects.toThrow(/Refusing to claim/);
    expect((await readFile(first[0]!, 'utf8')).length).toBeGreaterThan(50);
  });

  it('rejects malicious manifest paths outside the host template allowlist', async () => {
    const { project, home } = await roots();
    const victim = join(project, 'victim.txt');
    await writeFile(victim, 'victim', 'utf8');
    await mkdir(join(project, '.promptc'), { recursive: true });
    const crypto = await import('node:crypto');
    await writeFile(join(project, '.promptc', 'integrations.json'), JSON.stringify({
      schemaVersion: 1,
      entries: [{
        host: 'claude', scope: 'project', path: 'victim.txt',
        sha256: crypto.createHash('sha256').update('victim').digest('hex'),
      }],
    }), 'utf8');
    await expect(uninstallIntegration({ host: 'claude', scope: 'project', projectRoot: project, home }))
      .rejects.toThrow(/manifest is invalid/);
    expect(await readFile(victim, 'utf8')).toBe('victim');
  });

  it('refuses malformed manifests instead of discarding ownership records', async () => {
    const { project, home } = await roots();
    await mkdir(join(project, '.promptc'), { recursive: true });
    await writeFile(join(project, '.promptc', 'integrations.json'), '{broken', 'utf8');
    await expect(installIntegration({ host: 'claude', scope: 'project', projectRoot: project, home }))
      .rejects.toThrow();
  });

  it('supports a symlinked user home by canonicalizing its root', async () => {
    const { project, home } = await roots();
    const parent = await mkdtemp(join(tmpdir(), 'promptc-home-link-'));
    const linkedHome = join(parent, 'home');
    await symlink(home, linkedHome);
    const installed = await installIntegration({
      host: 'claude', scope: 'user', projectRoot: project, home: linkedHome,
    });
    expect(installed[0]).toBe(join(home, '.claude', 'skills', 'promptc', 'SKILL.md'));
  });

  it('rejects destinations traversing symlinks outside project root', async () => {
    const { project, home } = await roots();
    const outside = await mkdtemp(join(tmpdir(), 'promptc-outside-'));
    await symlink(outside, join(project, '.claude'));
    await expect(installIntegration({ host: 'claude', scope: 'project', projectRoot: project, home }))
      .rejects.toThrow(/symlink outside/);
  });

  it('rejects an ownership manifest redirected outside project root', async () => {
    const { project, home } = await roots();
    const outside = await mkdtemp(join(tmpdir(), 'promptc-outside-'));
    await symlink(outside, join(project, '.promptc'));
    await expect(installIntegration({ host: 'claude', scope: 'project', projectRoot: project, home }))
      .rejects.toThrow(/symlink outside/);
  });

  it('validates all owned files before uninstalling any', async () => {
    const { project, home } = await roots();
    const installed = await installIntegration({ host: 'codex', scope: 'project', projectRoot: project, home });
    await writeFile(installed[1]!, 'modified', 'utf8');
    await expect(uninstallIntegration({ host: 'codex', scope: 'project', projectRoot: project, home }))
      .rejects.toThrow(/modified integration/);
    expect((await readFile(installed[0]!, 'utf8')).length).toBeGreaterThan(50);
  });
});
