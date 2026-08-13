import { describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs, UsageError } from '../src/cli/args.js';
import { runCli } from '../src/cli/application.js';
import { FakeProvider } from './helpers/fakeProvider.js';
import { validSpecJson } from './helpers/fixtures.js';

async function fixture(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'apc-cli-'));
  await mkdir(join(root, 'src'));
  await writeFile(join(root, 'package.json'), '{"name":"fixture"}', 'utf8');
  await writeFile(join(root, 'src', 'index.ts'), 'export const value = 1;\n', 'utf8');
  return root;
}

describe('CLI argument contract', () => {
  it('parses repeatable attachments and explicit options', () => {
    const parsed = parseArgs(['compile', 'review', '--target', 'codex', '--attach', 'a.ts', '--attach', 'b.ts', '--git-diff', 'both']);
    expect(parsed.values).toEqual(['review']);
    expect(parsed.target).toBe('codex');
    expect(parsed.attachments).toEqual(['a.ts', 'b.ts']);
    expect(parsed.gitDiff).toBe('both');
  });
  it('rejects unknown options and invalid values', () => {
    expect(() => parseArgs(['compile', '--wat', 'x'])).toThrow(UsageError);
    expect(() => parseArgs(['compile', '--format', 'xml'])).toThrow(/markdown, json, or spec/);
  });
  it('rejects conflicting intent sources', () => {
    expect(() => parseArgs(['compile', 'x', '--stdin'])).toThrow(/exactly one intent source/);
  });
});

describe('CLI application', () => {
  it('lists targets without a provider or editor host', async () => {
    let stdout = '';
    const code = await runCli(['targets'], { stdin: async () => '', stdout: (t) => { stdout += t; }, stderr: () => {} });
    expect(code).toBe(0);
    expect(stdout).toContain('claude-code');
    expect(stdout).toContain('chatgpt');
  });

  it('inspects a grounded request without contacting a provider', async () => {
    const root = await fixture();
    let stdout = '';
    const code = await runCli(['inspect', 'review this', '--root', root, '--attach', 'src/index.ts'], {
      stdin: async () => '', stdout: (t) => { stdout += t; }, stderr: () => {},
      provider: () => { throw new Error('provider must not resolve'); },
    });
    expect(code).toBe(0);
    expect(stdout).toContain('review this');
    expect(stdout).toContain('export const value');
  });

  it('runs request and finalize without resolving a provider', async () => {
    const root = await fixture();
    let requestText = '';
    const provider = () => { throw new Error('provider must not resolve'); };
    expect(await runCli(['request', 'review it', '--root', root, '--no-ground'], {
      stdin: async () => '', stdout: (text) => { requestText += text; }, stderr: () => {}, provider,
    })).toBe(0);
    const request = JSON.parse(requestText) as any;
    const hostResponse = {
      schemaVersion: 1,
      kind: 'promptc.host-response',
      state: request.finalizeState,
      host: { id: 'test-host', label: 'Test Host', modelId: 'test-model' },
      spec: JSON.parse(validSpecJson()),
    };
    let finalized = '';
    expect(await runCli(['finalize', '--root', root, '--stdin', '--format', 'json'], {
      stdin: async () => JSON.stringify(hostResponse),
      stdout: (text) => { finalized += text; }, stderr: () => {}, provider,
    })).toBe(0);
    const result = JSON.parse(finalized) as any;
    expect(result.compiler.providerId).toBe('host');
    expect(result.markdown).toContain('Lead Software Architect');
  });

  it('rejects irrelevant finalize context options', async () => {
    const root = await fixture();
    expect(await runCli(['finalize', '--root', root, '--attach', 'src/index.ts'], {
      stdin: async () => '{}', stdout: () => {}, stderr: () => {},
    })).toBe(2);
  });

  it('compiles with clean stdout and machine-readable redacted context', async () => {
    const root = await fixture();
    let stdout = '';
    let stderr = '';
    const provider = new FakeProvider({ response: validSpecJson() });
    const code = await runCli(['compile', 'explain it', '--root', root, '--attach', 'src/index.ts', '--format', 'json'], {
      stdin: async () => '', stdout: (t) => { stdout += t; }, stderr: (t) => { stderr += t; }, provider: () => provider,
    });
    expect(code).toBe(0);
    const result = JSON.parse(stdout) as { schemaVersion: number; markdown: string; context: { attachments: unknown[] } };
    expect(result.schemaVersion).toBe(1);
    expect(result.markdown).toContain('Lead Software Architect');
    expect(JSON.stringify(result.context.attachments)).not.toContain('export const value');
    expect(stderr).toContain('root:');
    expect(stderr).toContain('provider: Fake');
  });

  it('rejects an attachment outside root with filesystem exit code', async () => {
    const root = await fixture();
    let stderr = '';
    const code = await runCli(['inspect', 'x', '--root', root, '--attach', '../secret.txt'], {
      stdin: async () => '', stdout: () => {}, stderr: (t) => { stderr += t; },
    });
    expect(code).toBe(8);
    expect(stderr).toContain('escapes repository root');
  });

  it('rejects unknown target and local CLI presets as usage errors', async () => {
    const root = await fixture();
    const io = { stdin: async () => '', stdout: () => {}, stderr: () => {} };
    expect(await runCli(['inspect', 'x', '--root', root, '--target', 'typo'], io)).toBe(2);
    expect(await runCli(['compile', 'x', '--root', root, '--cli-preset', 'typo'], io)).toBe(2);
  });

  it('rejects integration flags outside their grammar', async () => {
    const root = await fixture();
    const io = { stdin: async () => '', stdout: () => {}, stderr: () => {} };
    expect(await runCli(['integrations', 'list', '--scope', 'user', '--root', root], io)).toBe(2);
    expect(await runCli(['integrations', 'install', 'claude', 'extra', '--root', root], io)).toBe(2);
    expect(await runCli(['targets', '--force'], io)).toBe(2);
  });
});
