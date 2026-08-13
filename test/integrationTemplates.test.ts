import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const files = [
  'integrations/agent-skills/promptc/SKILL.md',
  'integrations/claude/promptc/SKILL.md',
  'integrations/codex/promptc/SKILL.md',
  'integrations/opencode/promptc-command.md',
];

describe('promptc integration templates', () => {
  it.each(files)('%s uses request then finalize and never nested compile', (file) => {
    const content = readFileSync(join(ROOT, file), 'utf8');
    expect(content).toContain('promptc request');
    expect(content).toContain('promptc finalize');
    expect(content.indexOf('promptc request')).toBeLessThan(content.indexOf('promptc finalize'));
    expect(content).not.toContain('promptc compile');
  });

  it.each(files.filter((file) => file.endsWith('SKILL.md')))('%s is explicit-only with valid skill name', (file) => {
    const content = readFileSync(join(ROOT, file), 'utf8');
    expect(content).toMatch(/^---\nname: promptc\n/);
    expect(content).toMatch(/explicit-only|explicitly invoked/i);
  });

  it('does not interpolate OpenCode arguments into shell syntax', () => {
    const command = readFileSync(join(ROOT, 'integrations/opencode/promptc-command.md'), 'utf8');
    expect(command).toContain('$ARGUMENTS');
    const argumentLine = command.split('\n').find((line) => line.includes('$ARGUMENTS'));
    expect(argumentLine).toBe('$ARGUMENTS');
  });

  it('disables implicit Codex invocation through host metadata', () => {
    const metadata = readFileSync(join(ROOT, 'integrations/codex/promptc/agents/openai.yaml'), 'utf8');
    expect(metadata).toContain('allow_implicit_invocation: false');
  });

  it('keeps Claude and Codex workflow bodies synchronized with the canonical skill', () => {
    const body = (file: string): string | undefined =>
      readFileSync(join(ROOT, file), 'utf8').split('# Prompt Constructor\n')[1];
    const canonical = body('integrations/agent-skills/promptc/SKILL.md');
    expect(body('integrations/claude/promptc/SKILL.md')).toBe(canonical);
    expect(body('integrations/codex/promptc/SKILL.md')).toBe(canonical);
  });
});
