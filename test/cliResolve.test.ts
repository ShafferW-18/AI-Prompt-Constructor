import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { chmodSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  clearResolveCache,
  knownDirectories,
  resolveFirstAvailable,
  resolveTool,
} from '../src/core/cliResolve.js';
import { fakePath, fakePreset } from './helpers/fakeCliPreset.js';

let tmp: string;

function makeExecutable(dir: string, name: string): string {
  const p = join(dir, name);
  writeFileSync(p, '#!/bin/sh\nexit 0\n');
  chmodSync(p, 0o755);
  return p;
}

beforeEach(() => {
  clearResolveCache();
  tmp = mkdtempSync(join(tmpdir(), 'cliresolve-'));
});

afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

describe('tier 1 — configured absolute path', () => {
  it('uses it directly without searching', () => {
    const exe = makeExecutable(tmp, 'mytool');
    const r = resolveTool(fakePreset('mytool'), { configuredPath: exe, env: { PATH: '' } });
    expect(r.foundBy).toBe('configured');
    expect(r.path).toBe(exe);
    expect(r.searched).toEqual([exe]);
  });

  it('reports not-found rather than silently searching elsewhere', () => {
    // A silent fallback would make a typo in the setting impossible to notice.
    const exe = makeExecutable(tmp, 'mytool');
    const r = resolveTool(fakePreset('mytool'), {
      configuredPath: join(tmp, 'typo'),
      env: { PATH: tmp },
    });
    expect(r.foundBy).toBe('not-found');
    expect(r.path).toBeUndefined();
    expect(r.searched).not.toContain(exe);
  });

  it('rejects a relative configured path', () => {
    expect(
      resolveTool(fakePreset('mytool'), { configuredPath: './mytool' }).foundBy,
    ).toBe('not-found');
  });
});

describe('tier 2 — inherited PATH', () => {
  it('finds an executable on PATH', () => {
    const exe = makeExecutable(tmp, 'mytool');
    const r = resolveTool(fakePreset('mytool'), { env: { PATH: tmp }, home: tmp });
    expect(r.foundBy).toBe('path');
    expect(r.path).toBe(exe);
  });

  it('skips a non-executable file of the same name', () => {
    writeFileSync(join(tmp, 'mytool'), 'not executable');
    chmodSync(join(tmp, 'mytool'), 0o644);
    expect(resolveTool(fakePreset('mytool'), { env: { PATH: tmp }, home: '/nonexistent' }).foundBy).toBe(
      'not-found',
    );
  });

  it('follows symlinks rather than rejecting them', () => {
    // Version managers and package managers install shims; rejecting links
    // would fail on a very common setup.
    const real = makeExecutable(tmp, 'real-tool');
    const link = join(tmp, 'linked-tool');
    symlinkSync(real, link);
    const r = resolveTool(fakePreset('linked-tool'), { env: { PATH: tmp }, home: '/nonexistent' });
    expect(r.foundBy).toBe('path');
    // Invoke the link, report the target. Caching the target would break the
    // moment a self-updating tool replaces its version directory.
    expect(r.path).toBe(link);
    expect(r.realPath).toBe(real);
  });
});

describe('tier 3 — known install directories', () => {
  it('finds a tool the inherited PATH does not mention', () => {
    // The whole point: a desktop-launched editor has a minimal PATH, while the
    // tool lives somewhere the user's shell profile would have added.
    const bin = join(tmp, '.local', 'bin');
    rmSync(bin, { recursive: true, force: true });
    const { mkdirSync } = require('node:fs') as typeof import('node:fs');
    mkdirSync(bin, { recursive: true });
    const exe = makeExecutable(bin, 'mytool');

    const r = resolveTool(fakePreset('mytool'), { env: { PATH: '/usr/bin:/bin' }, home: tmp });
    expect(r.foundBy).toBe('known-dir');
    expect(r.path).toBe(exe);
  });

  it('lists ~/.local/bin, which is where the owner\u2019s CLI actually lives', () => {
    expect(knownDirectories('/home/someone')).toContain('/home/someone/.local/bin');
  });
});

describe('reporting', () => {
  it('records every location examined, on success as well as failure', () => {
    const exe = makeExecutable(tmp, 'mytool');
    const r = resolveTool(fakePreset('mytool'), {
      env: { PATH: `/nowhere-a:/nowhere-b:${tmp}` },
      home: '/nonexistent',
    });
    expect(r.path).toBe(exe);
    // "Why did it pick that one" deserves an answer.
    expect(r.searched).toContain('/nowhere-a/mytool');
    expect(r.searched).toContain('/nowhere-b/mytool');
    expect(r.searched.length).toBeGreaterThan(1);
  });

  it('reports not-found with the full search trail', () => {
    const r = resolveTool(fakePreset('definitely-absent'), {
      env: { PATH: '/nowhere' },
      home: '/nonexistent',
    });
    expect(r.foundBy).toBe('not-found');
    expect(r.path).toBeUndefined();
    expect(r.searched.length).toBeGreaterThan(1);
  });

  it('finds the real fake executables used by the other suites', () => {
    const r = resolveTool(fakePreset('ok'), { configuredPath: fakePath('ok') });
    expect(r.path).toBe(fakePath('ok'));
  });
});

describe('resolveFirstAvailable — autodetect whichever tool is installed', () => {
  it('returns the first preset that resolves', () => {
    makeExecutable(tmp, 'second');
    const r = resolveFirstAvailable(
      [fakePreset('first'), fakePreset('second'), fakePreset('third')],
      { env: { PATH: tmp }, home: '/nonexistent' },
    );
    expect(r.found?.preset.command).toBe('second');
    // Stops as soon as it finds one; `third` is never tried.
    expect(r.attempts.map((a) => a.preset.command)).toEqual(['first', 'second']);
  });

  it('prefers earlier presets when several are installed', () => {
    makeExecutable(tmp, 'first');
    makeExecutable(tmp, 'second');
    const r = resolveFirstAvailable([fakePreset('first'), fakePreset('second')], {
      env: { PATH: tmp },
      home: '/nonexistent',
    });
    expect(r.found?.preset.command).toBe('first');
  });

  it('reports every attempt when nothing is installed', () => {
    // The caller needs this to say what it looked for, not just that it failed.
    const r = resolveFirstAvailable([fakePreset('nope-a'), fakePreset('nope-b')], {
      env: { PATH: '/nowhere' },
      home: '/nonexistent',
    });
    expect(r.found).toBeUndefined();
    expect(r.attempts).toHaveLength(2);
    expect(r.attempts.every((a) => a.path === undefined)).toBe(true);
  });

  it('handles an empty preset list', () => {
    const r = resolveFirstAvailable([], { env: { PATH: tmp } });
    expect(r.found).toBeUndefined();
    expect(r.attempts).toEqual([]);
  });
});

describe('caching', () => {
  it('reuses a result for the same inputs', () => {
    const exe = makeExecutable(tmp, 'mytool');
    const opts = { env: { PATH: tmp }, home: '/nonexistent' };
    expect(resolveTool(fakePreset('mytool'), opts).path).toBe(exe);
    rmSync(exe);
    // Still cached — deliberate, so resolution is not re-run on every compile.
    expect(resolveTool(fakePreset('mytool'), opts).path).toBe(exe);
  });

  it('bypasses the cache when asked, which is what diagnostics do', () => {
    const exe = makeExecutable(tmp, 'mytool');
    const opts = { env: { PATH: tmp }, home: '/nonexistent' };
    resolveTool(fakePreset('mytool'), opts);
    rmSync(exe);
    expect(resolveTool(fakePreset('mytool'), { ...opts, fresh: true }).foundBy).toBe('not-found');
  });
});
