import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

describe('standalone CLI privacy contract', () => {
  const args = readFileSync(join(process.cwd(), 'src', 'cli', 'args.ts'), 'utf8');
  const cli = readFileSync(join(process.cwd(), 'src', 'cli', 'application.ts'), 'utf8');
  const git = readFileSync(join(process.cwd(), 'src', 'cli', 'git.ts'), 'utf8');

  it('offers no key, token, secret, or credential argument', () => {
    expect(args).not.toMatch(/--(?:api-?key|token|secret|credential)/i);
  });
  it('does not log attachment content in normal output', () => {
    expect(cli).toContain('attachments.map(attachmentSummary)');
    expect(cli).not.toMatch(/stderr\([^)]*content/);
  });
  it('invokes Git without a shell', () => {
    expect(git).toContain("exec('git'");
    expect(git).not.toMatch(/shell\s*:/);
  });
  it('does not import VS Code anywhere in the CLI adapter', () => {
    const files = ['application.ts', 'args.ts', 'git.ts', 'integrations.ts', 'main.ts', 'providerResolver.ts', 'repoContext.ts'];
    for (const file of files) {
      expect(readFileSync(join(process.cwd(), 'src', 'cli', file), 'utf8')).not.toMatch(/from ['"]vscode['"]/);
    }
  });
});
