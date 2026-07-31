import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PRESET_ID,
  TARGET_PRESETS,
  dialectProfile,
  findPreset,
  resolvePreset,
  surfaceProfile,
} from '../src/core/target.js';
import type { Dialect, Surface } from '../src/core/target.js';

describe('target presets', () => {
  it('ships the eight launch presets', () => {
    expect(TARGET_PRESETS).toHaveLength(8);
  });

  it('has unique ids', () => {
    const ids = TARGET_PRESETS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('includes the default preset', () => {
    expect(findPreset(DEFAULT_PRESET_ID)).toBeDefined();
  });

  it.each(TARGET_PRESETS.map((p) => [p.id, p] as const))(
    '%s has a resolvable surface and dialect',
    (_id, preset) => {
      expect(surfaceProfile(preset.target.surface)).toBeDefined();
      expect(dialectProfile(preset.target.dialect)).toBeDefined();
      expect(preset.label.trim()).not.toBe('');
      expect(preset.blurb.trim()).not.toBe('');
    },
  );

  it('covers all four surfaces across the preset set', () => {
    const surfaces = new Set(TARGET_PRESETS.map((p) => p.target.surface));
    expect([...surfaces].sort()).toEqual(['agentic-cli', 'api', 'ide-chat', 'web-chat']);
  });
});

describe('resolvePreset', () => {
  it('resolves a known id', () => {
    expect(resolvePreset('chatgpt').id).toBe('chatgpt');
  });

  it('falls back to the default for an unknown id rather than throwing', () => {
    // A stale defaultTarget setting must not break the panel.
    expect(resolvePreset('a-tool-that-does-not-exist').id).toBe(DEFAULT_PRESET_ID);
  });

  it('falls back to the default for undefined', () => {
    expect(resolvePreset(undefined).id).toBe(DEFAULT_PRESET_ID);
  });
});

describe('surface profiles drive capability, not vendor', () => {
  const cases: Array<[Surface, { readsFiles: boolean; needsPastedContext: boolean }]> = [
    ['agentic-cli', { readsFiles: true, needsPastedContext: false }],
    ['ide-chat', { readsFiles: false, needsPastedContext: false }],
    ['web-chat', { readsFiles: false, needsPastedContext: true }],
    ['api', { readsFiles: false, needsPastedContext: true }],
  ];

  it.each(cases)('%s', (surface, expected) => {
    const p = surfaceProfile(surface);
    expect(p.readsFiles).toBe(expected.readsFiles);
    expect(p.needsPastedContext).toBe(expected.needsPastedContext);
    expect(p.guidance.trim()).not.toBe('');
  });

  it('two presets sharing a surface share a capability profile', () => {
    // claude-code and codex differ only by dialect; capability must be identical.
    const a = surfaceProfile(resolvePreset('claude-code').target.surface);
    const b = surfaceProfile(resolvePreset('codex').target.surface);
    expect(a).toEqual(b);
  });
});

describe('dialect profiles', () => {
  it.each<[Dialect, 'xml' | 'markdown']>([
    ['anthropic', 'xml'],
    ['openai', 'markdown'],
    ['google', 'markdown'],
    ['generic', 'markdown'],
  ])('%s uses %s section style', (dialect, style) => {
    expect(dialectProfile(dialect).sectionStyle).toBe(style);
  });
});
