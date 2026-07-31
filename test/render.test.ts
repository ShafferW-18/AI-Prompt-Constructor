import { describe, expect, it } from 'vitest';
import { renderPrompt } from '../src/core/render.js';
import { resolvePreset } from '../src/core/target.js';
import type { Target } from '../src/core/target.js';
import { validSpec } from './helpers/fixtures.js';

const ANTHROPIC: Target = { surface: 'agentic-cli', dialect: 'anthropic' };
const OPENAI: Target = { surface: 'agentic-cli', dialect: 'openai' };
const GENERIC: Target = { surface: 'api', dialect: 'generic' };

describe('renderPrompt — determinism', () => {
  it('produces byte-identical output for repeated calls', () => {
    const spec = validSpec();
    expect(renderPrompt(spec, ANTHROPIC)).toBe(renderPrompt(spec, ANTHROPIC));
  });

  it('has no side effects on the spec', () => {
    const spec = validSpec();
    const snapshot = JSON.stringify(spec);
    renderPrompt(spec, ANTHROPIC);
    expect(JSON.stringify(spec)).toBe(snapshot);
  });
});

describe('renderPrompt — SC-002 mandatory elements appear in every dialect', () => {
  it.each<[string, Target]>([
    ['anthropic', ANTHROPIC],
    ['openai', OPENAI],
    ['generic', GENERIC],
  ])('%s dialect renders role, task, objective, sections, output format', (_name, target) => {
    const spec = validSpec();
    const out = renderPrompt(spec, target);

    expect(out).toContain(spec.role);
    expect(out).toContain(spec.task);
    expect(out).toContain(spec.objective);
    expect(out).toContain(spec.sections[0]!.heading);
    expect(out).toContain(spec.sections[0]!.directives[0]!);
    expect(out).toContain(spec.outputFormat.medium);
  });
});

describe('renderPrompt — dialects differ structurally', () => {
  it('produces different output for anthropic vs openai from the same spec', () => {
    const spec = validSpec();
    expect(renderPrompt(spec, ANTHROPIC)).not.toBe(renderPrompt(spec, OPENAI));
  });

  it('anthropic delimits supplied context with XML tags', () => {
    const out = renderPrompt(validSpec(), ANTHROPIC);
    expect(out).toContain('<context>');
    expect(out).toContain('</context>');
  });

  it('markdown dialects use explicit headers instead of XML tags', () => {
    const out = renderPrompt(validSpec(), OPENAI);
    expect(out).not.toContain('<context>');
    expect(out).toContain('# Role');
    expect(out).toContain('# Task');
    expect(out).toContain('# Steps');
  });

  it('google and openai share the markdown structure', () => {
    const spec = validSpec();
    const google = renderPrompt(spec, { surface: 'web-chat', dialect: 'google' });
    const openai = renderPrompt(spec, { surface: 'web-chat', dialect: 'openai' });
    expect(google).toBe(openai);
  });
});

describe('renderPrompt — optional sections', () => {
  it('omits the context block when there is no context', () => {
    const out = renderPrompt(validSpec({ context: [] }), ANTHROPIC);
    expect(out).not.toContain('<context>');
  });

  it('omits constraints when empty', () => {
    const out = renderPrompt(validSpec({ constraints: [] }), ANTHROPIC);
    expect(out).not.toContain('Constraints');
  });

  it('omits the tone line when tone is blank', () => {
    const spec = validSpec();
    spec.outputFormat.tone = '';
    expect(renderPrompt(spec, ANTHROPIC)).not.toContain('Tone:');
  });
});

describe('renderPrompt — operator notes are separated from the prompt body', () => {
  it('renders notes under a heading marking them as not part of the prompt', () => {
    const out = renderPrompt(validSpec(), ANTHROPIC);
    expect(out).toContain('not part of the prompt');
    expect(out).toContain('Narrowing scope');
  });

  it('omits the notes section entirely when there are no notes', () => {
    const out = renderPrompt(validSpec({ notes: [] }), ANTHROPIC);
    expect(out).not.toContain('not part of the prompt');
  });

  it('places notes after the prompt body', () => {
    const out = renderPrompt(validSpec(), ANTHROPIC);
    expect(out.indexOf('not part of the prompt')).toBeGreaterThan(out.indexOf('Output format'));
  });
});

describe('renderPrompt — driven by dialect, not preset id (Constitution II)', () => {
  it('two presets with the same dialect render identically', () => {
    const spec = validSpec();
    // claude-code and cursor-agent are distinct presets sharing (agentic-cli, anthropic).
    const a = resolvePreset('claude-code').target;
    const b = resolvePreset('cursor-agent').target;
    expect(renderPrompt(spec, a)).toBe(renderPrompt(spec, b));
  });
});
