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
  /**
   * The path to invoke. This is the candidate as found — the symlink, not its
   * target.
   *
   * Deliberate: `claude` is a symlink into a version-pinned directory
   * (`~/.local/share/claude/versions/2.1.220`). Caching the resolved target
   * would break the moment the tool self-updates and that version directory is
   * removed. The stable path keeps working across updates.
   */
  path: string | undefined;
  /**
   * What `path` points at, when it is a symlink. Diagnostics only — never
   * invoked. Useful because it usually reveals the tool's version.
   */
  realPath: string | undefined;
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

/** Validate through the symlink, but report the candidate itself as invocable. */
function inspect(candidate: string): { path: string; realPath: string } | undefined {
  if (!isExecutableFile(candidate)) {
    return undefined;
  }
  return { path: candidate, realPath: realpathSync(candidate) };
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
    const found = isAbsolute(configured) ? inspect(configured) : undefined;
    return record({
      preset,
      path: found?.path,
      realPath: found?.realPath,
      foundBy: found ? 'configured' : 'not-found',
      searched,
    });
  }

  // Tier 2: the environment we actually inherited.
  for (const dir of (env.PATH ?? '').split(delimiter).filter(Boolean)) {
    const candidate = join(dir, preset.command);
    searched.push(candidate);
    const found = inspect(candidate);
    if (found) {
      return record({ preset, path: found.path, realPath: found.realPath, foundBy: 'path', searched });
    }
  }

  // Tier 3: where tools live when the environment is minimal.
  for (const dir of knownDirectories(home)) {
    const candidate = join(dir, preset.command);
    if (searched.includes(candidate)) {
      continue;
    }
    searched.push(candidate);
    const found = inspect(candidate);
    if (found) {
      return record({ preset, path: found.path, realPath: found.realPath, foundBy: 'known-dir', searched });
    }
  }

  return record({ preset, path: undefined, realPath: undefined, foundBy: 'not-found', searched });
}

export interface FirstAvailable {
  /** The first preset that resolved, if any. */
  found: ResolvedTool | undefined;
  /** Every preset tried, in order — so a caller can explain what it looked for. */
  attempts: ResolvedTool[];
}

/**
 * Find whichever of several tools is actually installed.
 *
 * Used only when the preference is automatic. Someone who has Codex but not
 * Claude Code should not have to discover a setting before the extension works
 * — "no backend" when a usable tool is sitting on the machine is the kind of
 * failure that gets a shared tool uninstalled.
 *
 * Never used for an explicitly forced backend: a forced choice is a statement
 * of intent, and quietly running a different tool would violate it.
 */
export function resolveFirstAvailable(
  presets: readonly CliPreset[],
  options: ResolveOptions = {},
): FirstAvailable {
  const attempts: ResolvedTool[] = [];
  for (const preset of presets) {
    const resolved = resolveTool(preset, options);
    attempts.push(resolved);
    if (resolved.path) {
      return { found: resolved, attempts };
    }
  }
  return { found: undefined, attempts };
}
