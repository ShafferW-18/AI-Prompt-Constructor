/**
 * Locating an executable.
 *
 * This module exists because a desktop-launched editor inherits a minimal
 * environment while the developer's shell has a PATH assembled by their profile
 * scripts. This project has shipped that exact bug twice — `npm: command not
 * found` in a task, and nvm being invisible to non-interactive shells. On the
 * owner's machine `claude` lives in `~/.local/bin`, which `~/.bashrc` adds and
 * a desktop launch does not.
 *
 * Host-agnostic: uses only Node runtime APIs, so the planned CLI and MCP
 * adapters inherit it (Constitution I).
 */

import { accessSync, constants, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, isAbsolute, join } from 'node:path';
import type { CliPreset } from './providers/cliPresets.js';

export type FoundBy = 'configured' | 'path' | 'known-dir' | 'not-found';

export interface ResolvedTool {
  preset: CliPreset;
  /** Absolute, symlink-resolved path. Undefined when not found. */
  path: string | undefined;
  foundBy: FoundBy;
  /**
   * Every location examined, in order — populated on success as well as
   * failure. "Why did it pick that one" deserves an answer, not just yes/no.
   */
  searched: string[];
}

export interface ResolveOptions {
  /** Absolute path from settings. Used directly; no searching. */
  configuredPath?: string | undefined;
  /** Overridable for tests. Defaults to the real environment. */
  env?: NodeJS.ProcessEnv | undefined;
  /** Overridable for tests. Defaults to the real home directory. */
  home?: string | undefined;
  /** Bypass the session cache. The diagnostic command sets this. */
  fresh?: boolean | undefined;
}

/**
 * Directories tools commonly install into that a minimal environment misses.
 * Order matters: earlier entries win.
 */
export function knownDirectories(home: string): string[] {
  return [
    join(home, '.local', 'bin'),
    join(home, 'bin'),
    '/usr/local/bin',
    '/opt/homebrew/bin',
    '/snap/bin',
    join(home, '.bun', 'bin'),
    join(home, '.deno', 'bin'),
    join(home, '.cargo', 'bin'),
    '/usr/bin',
  ];
}

function isExecutableFile(candidate: string): boolean {
  try {
    // Follow symlinks and wrapper scripts rather than rejecting them — many
    // version managers and package managers install shims.
    const real = realpathSync(candidate);
    if (!statSync(real).isFile()) {
      return false;
    }
    accessSync(real, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function resolvedPathOf(candidate: string): string | undefined {
  return isExecutableFile(candidate) ? realpathSync(candidate) : undefined;
}

const cache = new Map<string, ResolvedTool>();

export function clearResolveCache(): void {
  cache.clear();
}

/**
 * Locate a preset's executable: configured path → inherited PATH → known
 * directories. Cached per session unless `fresh` is set.
 */
export function resolveTool(preset: CliPreset, options: ResolveOptions = {}): ResolvedTool {
  const env = options.env ?? process.env;
  const home = options.home ?? homedir();
  const key = `${preset.id}::${options.configuredPath ?? ''}::${env.PATH ?? ''}::${home}`;

  if (!options.fresh) {
    const hit = cache.get(key);
    if (hit) {
      return hit;
    }
  }

  const searched: string[] = [];

  const record = (result: ResolvedTool): ResolvedTool => {
    cache.set(key, result);
    return result;
  };

  // Tier 1: an explicit absolute path is authoritative. If the user set it and
  // it is wrong, say so rather than quietly searching elsewhere — a silent
  // fallback would make a typo impossible to notice.
  const configured = options.configuredPath?.trim();
  if (configured) {
    searched.push(configured);
    const found = isAbsolute(configured) ? resolvedPathOf(configured) : undefined;
    return record({
      preset,
      path: found,
      foundBy: found ? 'configured' : 'not-found',
      searched,
    });
  }

  // Tier 2: the environment we actually inherited.
  for (const dir of (env.PATH ?? '').split(delimiter).filter(Boolean)) {
    const candidate = join(dir, preset.command);
    searched.push(candidate);
    const found = resolvedPathOf(candidate);
    if (found) {
      return record({ preset, path: found, foundBy: 'path', searched });
    }
  }

  // Tier 3: where tools live when the environment is minimal.
  for (const dir of knownDirectories(home)) {
    const candidate = join(dir, preset.command);
    if (searched.includes(candidate)) {
      continue;
    }
    searched.push(candidate);
    const found = resolvedPathOf(candidate);
    if (found) {
      return record({ preset, path: found, foundBy: 'known-dir', searched });
    }
  }

  return record({ preset, path: undefined, foundBy: 'not-found', searched });
}
