import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  CLI_PRESETS,
  CUSTOM_PRESET_ID,
  DEFAULT_CLI_PRESET_ID,
  findCliPreset,
  resolveCliPreset,
} from '../src/core/providers/cliPresets.js';

describe('CLI presets — data integrity', () => {
  it('ships the documented tools', () => {
    expect(CLI_PRESETS.map((p) => p.id).sort()).toEqual(['claude-code', 'codex', 'opencode']);
  });

  it('has unique ids', () => {
    const ids = CLI_PRESETS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('includes the default', () => {
    expect(findCliPreset(DEFAULT_CLI_PRESET_ID)).toBeDefined();
  });

  it.each(CLI_PRESETS.map((p) => [p.id, p] as const))('%s is fully populated', (_id, preset) => {
    expect(preset.command.trim()).not.toBe('');
    expect(preset.label.trim()).not.toBe('');
    expect(preset.signInHint.trim()).not.toBe('');
    expect(preset.authFailurePatterns.length).toBeGreaterThan(0);
    expect(['stdin', 'argv']).toContain(preset.promptDelivery);
  });

  it('marks only the measured preset as verified', () => {
    // Honesty check: `claude -p` was measured; the others were written from
    // documentation. If someone adds a preset they must decide consciously.
    const verified = CLI_PRESETS.filter((p) => p.verified).map((p) => p.id);
    expect(verified).toEqual(['claude-code']);
  });
});

describe('resolveCliPreset', () => {
  it('resolves a known id', () => {
    expect(resolveCliPreset('codex')?.id).toBe('codex');
  });

  it('falls back to the default for an unknown id rather than throwing', () => {
    // A stale setting must not break the panel.
    expect(resolveCliPreset('a-tool-that-never-existed')?.id).toBe(DEFAULT_CLI_PRESET_ID);
  });

  it('falls back to the default for undefined', () => {
    expect(resolveCliPreset(undefined)?.id).toBe(DEFAULT_CLI_PRESET_ID);
  });

  it('builds a custom preset from settings', () => {
    const preset = resolveCliPreset(CUSTOM_PRESET_ID, { command: 'mytool', args: ['--go'] });
    expect(preset?.command).toBe('mytool');
    expect(preset?.args).toEqual(['--go']);
    expect(preset?.verified).toBe(false);
  });

  it('returns undefined for custom with no command, rather than throwing', () => {
    // Not-configured is a state to report, not an exception.
    expect(resolveCliPreset(CUSTOM_PRESET_ID, { command: '   ', args: [] })).toBeUndefined();
    expect(resolveCliPreset(CUSTOM_PRESET_ID)).toBeUndefined();
  });
});

/**
 * Model selection as preset data (feature 003 follow-up).
 *
 * Compiling a prompt fills a fixed nine-field schema, and an agentic CLI left to
 * its own default will generally reach for its most capable model to do it. The
 * flag is the only cost control the CLI backend has, so it is worth pinning that
 * it stays data rather than becoming a branch.
 */
describe('CliPreset.modelFlag', () => {
  it('declares a model flag for every shipped preset', () => {
    for (const preset of CLI_PRESETS) {
      expect(preset.modelFlag, `${preset.id} has no model flag`).toBeTruthy();
    }
  });

  it('gives a user-specified tool the conventional flag', () => {
    const custom = resolveCliPreset('custom', { command: 'mytool', args: ['run'] });
    expect(custom?.modelFlag).toBe('--model');
  });

  it('uses --model, which is measured for claude-code', () => {
    // Verified via `claude --help` on 2026-08-03: `--model <model>` accepts an
    // alias for the latest model of a tier ('sonnet', 'opus') or a full name.
    // codex and opencode carry the same flag from documentation only, which is
    // consistent with their `verified: false`.
    const claude = CLI_PRESETS.find((p) => p.id === 'claude-code');
    expect(claude?.modelFlag).toBe('--model');
    expect(claude?.verified).toBe(true);
  });

  it('keeps model selection out of control flow', () => {
    // Constitution II: the spawn path must append [flag, model] without knowing
    // which tool it is. A preset id appearing in localCli.ts would be the
    // violation this asserts against.
    const source = readFileSync(join(process.cwd(), 'src', 'core', 'providers', 'localCli.ts'), 'utf8');
    const offenders = CLI_PRESETS.map((p) => p.id).filter((id) => source.includes(id));
    expect(offenders, `localCli.ts references preset ids: ${offenders.join(', ')}`).toEqual([]);
  });
});
