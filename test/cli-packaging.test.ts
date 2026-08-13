import { beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

describe('packaged CLI', () => {
  beforeAll(() => {
    execFileSync(process.execPath, [join(process.cwd(), 'esbuild.js'), '--production'], {
      encoding: 'utf8',
    });
  });
  it('is declared as an executable bundle target', () => {
    const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as {
      bin?: { promptc?: string; apc?: string };
      exports?: { './core'?: { require?: string } };
    };
    expect(pkg.bin?.promptc).toBe('./dist/cli.js');
    expect(pkg.bin?.apc).toBe('./dist/cli.js');
    expect(pkg.exports?.['./core']?.require).toBe('./dist/core.js');
    expect(readFileSync(join(process.cwd(), 'esbuild.js'), 'utf8')).toContain("src/cli/main.ts");
    expect(readFileSync(join(process.cwd(), 'esbuild.js'), 'utf8')).toContain("src/core/index.ts");
  });

  it('runs the generated targets command when a bundle exists', () => {
    const cli = join(process.cwd(), 'dist', 'cli.js');
    expect(existsSync(cli)).toBe(true);
    const output = execFileSync(process.execPath, [cli, 'targets'], { encoding: 'utf8' });
    expect(output).toContain('claude-code');
  });

  it('compiles through a fake local executable using the generated bundle', () => {
    const root = mkdtempSync(join(tmpdir(), 'apc-packaged-'));
    const fake = join(root, 'fake-model');
    const response = JSON.stringify({
      title: 'Packaged smoke', role: 'You are a Reviewer.', task: 'Review the input.',
      objective: 'Verify packaged CLI compilation.', context: [],
      sections: [{ heading: 'Review', directives: ['Inspect the supplied request.'] }],
      outputFormat: { medium: 'Markdown', structure: ['Findings'], tone: 'Direct' },
      constraints: [], notes: [],
    });
    writeFileSync(fake, `#!/bin/sh\ncat >/dev/null\nprintf '%s' '${response}'\n`, 'utf8');
    chmodSync(fake, 0o755);
    const cli = join(process.cwd(), 'dist', 'cli.js');
    const output = execFileSync(process.execPath, [
      cli, 'compile', 'smoke test', '--root', root, '--no-ground',
      '--cli-path', fake, '--format', 'json',
    ], { encoding: 'utf8' });
    const parsed = JSON.parse(output) as { schemaVersion: number; spec: { title: string } };
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.spec.title).toBe('Packaged smoke');
  });

  it('runs a packaged model-free request/finalize round trip', () => {
    const root = mkdtempSync(join(tmpdir(), 'promptc-protocol-'));
    const cli = join(process.cwd(), 'dist', 'cli.js');
    const request = JSON.parse(execFileSync(process.execPath, [
      cli, 'request', 'package smoke', '--root', root, '--no-ground',
    ], { encoding: 'utf8' })) as any;
    const responseFile = join(root, 'response.json');
    writeFileSync(responseFile, JSON.stringify({
      schemaVersion: 1, kind: 'promptc.host-response', state: request.finalizeState,
      host: { id: 'packaged', label: 'Packaged Host', modelId: 'none' },
      spec: {
        title: 'Protocol smoke', role: 'You are a Reviewer.', task: 'Review the input.',
        objective: 'Verify host finalization.', context: [],
        sections: [{ heading: 'Review', directives: ['Inspect it.'] }],
        outputFormat: { medium: 'Markdown', structure: ['Findings'], tone: 'Direct' },
        constraints: [], notes: [],
      },
    }), 'utf8');
    const markdown = execFileSync(process.execPath, [
      cli, 'finalize', 'response.json', '--root', root,
    ], { encoding: 'utf8' });
    expect(markdown).toContain('You are a Reviewer.');
  });

  it('npm package excludes development and agent artifacts', () => {
    const manifest = execFileSync('npm', ['pack', '--dry-run', '--json'], { encoding: 'utf8' });
    const parsed = JSON.parse(manifest) as Array<{ files: Array<{ path: string }> }>;
    const files = parsed[0]?.files.map((file) => file.path) ?? [];
    expect(files).toContain('dist/cli.js');
    expect(files).toContain('dist/core.js');
    expect(files).toContain('protocol/host-request.schema.json');
    expect(files).toContain('protocol/host-response.schema.json');
    expect(files.some((file) => file.startsWith('.claude/'))).toBe(false);
    expect(files.some((file) => file.startsWith('.specify/'))).toBe(false);
    expect(files.some((file) => /handoff/i.test(file))).toBe(false);
    expect(files.some((file) => file.startsWith('test/'))).toBe(false);
  });
});
