import { describe, expect, it } from 'vitest';
import { renderPrompt, renderPromptParts } from '../src/core/render.js';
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

/**
 * Feature 003: SC-011 and the parts split.
 *
 * SC-011 requires rendered output to be byte-identical to feature 001's, because
 * feature 003 is supposed to change how a prompt is *presented and edited*, never
 * what the renderer emits. `renderPrompt` is now defined as a join over
 * `renderPromptParts`, which makes that true by construction — these tests
 * confirm the construction rather than establish the property.
 */
describe('renderPromptParts — SC-011 and the notes boundary', () => {
  const TARGETS: Array<readonly [string, Target]> = [
    ['anthropic', ANTHROPIC],
    ['openai', OPENAI],
    ['google', { surface: 'web-chat', dialect: 'google' }],
    ['generic', { surface: 'api', dialect: 'generic' }],
  ];

  it.each(TARGETS)('%s: renderPrompt equals the join of its parts', (_label, target) => {
    const spec = validSpec();
    const { body, notes } = renderPromptParts(spec, target);
    const joined = notes === undefined ? body : `${body}\n\n${notes}`;

    expect(renderPrompt(spec, target)).toBe(joined);
  });

  it.each(TARGETS)('%s: the body contains no operator notes', (_label, target) => {
    const { body } = renderPromptParts(validSpec(), target);

    // FR-018. If the notes leak into the body, the display cannot separate them
    // and an operator could paste guidance meant for themselves into a prompt.
    expect(body).not.toContain('Notes for you');
    expect(body).not.toContain('Narrowing scope');
    expect(body.trimEnd()).toBe(body);
  });

  it.each(TARGETS)('%s: the notes part carries its own separator', (_label, target) => {
    const { notes } = renderPromptParts(validSpec(), target);

    expect(notes).toBeDefined();
    expect(notes?.startsWith('---')).toBe(true);
    expect(notes).toContain('Notes for you (not part of the prompt above)');
  });

  it.each(TARGETS)('%s: notes are undefined when the spec has none', (_label, target) => {
    const { body, notes } = renderPromptParts(validSpec({ notes: [] }), target);

    expect(notes).toBeUndefined();
    // And the whole rendering is then just the body, with no dangling separator.
    expect(renderPrompt(validSpec({ notes: [] }), target)).toBe(body);
    expect(body).not.toContain('---');
  });

  it('is deterministic across repeated calls, parts included', () => {
    const spec = validSpec();
    const first = renderPromptParts(spec, ANTHROPIC);
    const second = renderPromptParts(spec, ANTHROPIC);

    expect(second).toEqual(first);
  });

  it('splitting changed no dialect output — every target still differs by form only', () => {
    // Guards the refactor in both directions: the parts must compose back, and the
    // two dialect families must still produce their distinct structures.
    const spec = validSpec();
    expect(renderPrompt(spec, ANTHROPIC)).toContain('<context>');
    expect(renderPrompt(spec, ANTHROPIC)).toContain('## Cover the following');
    expect(renderPrompt(spec, OPENAI)).toContain('# Role');
    expect(renderPrompt(spec, OPENAI)).toContain('## Step 1 —');
    expect(renderPrompt(spec, OPENAI)).not.toContain('<context>');
  });
});
