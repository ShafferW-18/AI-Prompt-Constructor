import { readFile, stat, writeFile } from 'node:fs/promises';
import { relative } from 'node:path';
import { buildCompletionRequest, compilePrompt } from '../core/compile.js';
import { attachmentSummary, createAttachmentBatch } from '../core/contextAttachments.js';
import type { AttachmentCapture, ContextAttachment } from '../core/contextAttachments.js';
import { parsePromptSpec } from '../core/schema.js';
import { renderPrompt } from '../core/render.js';
import { TARGET_PRESETS, resolvePreset } from '../core/target.js';
import { CLI_PRESETS, findCliPreset } from '../core/providers/cliPresets.js';
import { findPreset } from '../core/target.js';
import { resolveTool } from '../core/cliResolve.js';
import { CompileError } from '../core/providers/types.js';
import type { LlmProvider } from '../core/providers/types.js';
import { HELP, parseArgs, UsageError } from './args.js';
import {
  canonicalRoot,
  collectNodeRepoContext,
  resolveReadableWithinRoot,
  resolveWritableWithinRoot,
} from './repoContext.js';
import { collectGitDiff } from './git.js';
import { resolveCliProvider } from './providerResolver.js';
import {
  installIntegration,
  integrationHosts,
  uninstallIntegration,
} from './integrations.js';
import type { IntegrationHost } from './integrations.js';
import {
  createHostRequest,
  finalizeHostResponse,
  parseBoundedJson,
  parseHostResponse,
  HOST_PROTOCOL_MAX_BYTES,
} from '../core/hostProtocol.js';

export interface CliIo {
  stdin(): Promise<string>;
  stdout(text: string): void;
  stderr(text: string): void;
  provider?(options: { presetId: string; configuredPath?: string; model?: string; cwd: string }): LlmProvider;
  cwd?: string;
  signal?: AbortSignal;
}

function exitFor(error: unknown): number {
  if (error instanceof UsageError) return 2;
  if (CompileError.is(error)) {
    if (error.kind === 'empty-intent') return 2;
    if (error.kind === 'cancelled') return 130;
    if (error.kind === 'no-backend') return 3;
    if (error.kind === 'unauthorized' || error.kind === 'consent-denied') return 4;
    if (error.kind === 'malformed-output') return 6;
    if (error.kind === 'timeout') return 7;
    return 5;
  }
  return 8;
}

async function intentFor(options: ReturnType<typeof parseArgs>, io: CliIo, root: string): Promise<string> {
  if (options.stdin) return io.stdin();
  if (options.intentFile) return readFile(await resolveReadableWithinRoot(root, options.intentFile), 'utf8');
  return options.values.join(' ');
}

async function attachmentsFor(options: ReturnType<typeof parseArgs>, root: string): Promise<ContextAttachment[]> {
  const captures: AttachmentCapture[] = [];
  for (const path of options.attachments) {
    const full = await resolveReadableWithinRoot(root, path);
    const content = await readFile(full, 'utf8');
    captures.push({
      id: `file:${full}`, kind: 'file', sourceUri: `file://${full}`,
      displayPath: relative(root, full).replace(/\\/g, '/'), languageId: 'plaintext',
      content, documentVersion: 0,
    });
  }
  if (options.gitDiff) captures.push(...await collectGitDiff(root, options.gitDiff));
  return createAttachmentBatch(captures);
}

function outputFor(format: 'markdown' | 'json' | 'spec', result: {
  spec: unknown; markdown: string; providerId: string; providerLabel: string; modelId: string;
  preset: ReturnType<typeof resolvePreset>; repoIncluded: boolean; attachments: ContextAttachment[];
}): string {
  if (format === 'markdown') return result.markdown;
  if (format === 'spec') return JSON.stringify(result.spec, null, 2);
  return JSON.stringify({
    schemaVersion: 1, spec: result.spec, markdown: result.markdown,
    target: { presetId: result.preset.id, ...result.preset.target },
    compiler: { providerId: result.providerId, providerLabel: result.providerLabel, modelId: result.modelId },
    context: { repositoryIncluded: result.repoIncluded, attachments: result.attachments.map(attachmentSummary) },
  }, null, 2);
}

export async function runCli(argv: string[], io: CliIo): Promise<number> {
  try {
    const options = parseArgs(argv, io.cwd);
    if (options.command === 'help') { io.stdout(`${HELP}\n`); return 0; }
    if (options.command === 'targets') {
      if (options.values.length || options.force || options.scope !== 'project') throw new UsageError('targets accepts no arguments.');
      io.stdout(`${TARGET_PRESETS.map((preset) => `${preset.id}\t${preset.label}\t${preset.target.surface}/${preset.target.dialect}`).join('\n')}\n`); return 0;
    }
    if (options.command === 'providers') {
      if (options.values.length || options.force || options.scope !== 'project') throw new UsageError('providers accepts no arguments.');
      io.stdout(`${CLI_PRESETS.map((preset) => {
        const found = resolveTool(preset, { fresh: true });
        return `${preset.id}\t${found.path ?? 'not found'}\t${found.foundBy}`;
      }).join('\n')}\n`); return 0;
    }
    const root = await canonicalRoot(options.root);
    if (options.command === 'integrations') {
      if (options.stdin || options.intentFile || options.attachments.length || options.gitDiff ||
        options.output || options.format !== 'markdown' || options.target !== 'claude-code' ||
        options.cliPreset !== 'claude-code' || options.cliPath || options.model ||
        options.timeoutSeconds !== 120 || !options.ground) {
        throw new UsageError('integrations accepts only list/install/uninstall, host, --scope, --root, and install --force.');
      }
      const action = options.values[0] ?? 'list';
      if (action === 'list') {
        if (options.values.length !== 0 && options.values.length !== 1) throw new UsageError('integrations list accepts no additional arguments.');
        if (options.force) throw new UsageError('--force is valid only for integrations install.');
        if (options.scope !== 'project') throw new UsageError('--scope is not valid for integrations list.');
        io.stdout(`${integrationHosts().map((host) => `${host}\tproject,user`).join('\n')}\n`);
        return 0;
      }
      if (action !== 'install' && action !== 'uninstall') {
        throw new UsageError('integrations action must be list, install, or uninstall.');
      }
      const host = options.values[1];
      if (options.values.length !== 2) throw new UsageError(`integrations ${action} requires exactly one host.`);
      if (action === 'uninstall' && options.force) throw new UsageError('--force is not valid for integrations uninstall.');
      if (!integrationHosts().includes(host as IntegrationHost)) {
        throw new UsageError('integration host must be claude, opencode, or codex.');
      }
      const paths = action === 'install'
        ? await installIntegration({
            host: host as IntegrationHost,
            scope: options.scope,
            projectRoot: root,
            force: options.force,
          })
        : await uninstallIntegration({
            host: host as IntegrationHost,
            scope: options.scope,
            projectRoot: root,
          });
      io.stdout(`${paths.join('\n')}\n`);
      return 0;
    }
    if (options.force || options.scope !== 'project') {
      throw new UsageError('--force and --scope are valid only for integrations commands.');
    }
    if (!findPreset(options.target)) throw new UsageError(`Unknown target preset: ${options.target}`);
    if (!findCliPreset(options.cliPreset)) throw new UsageError(`Unknown local CLI preset: ${options.cliPreset}`);
    if (options.command === 'validate' || options.command === 'render') {
      const file = options.values[0];
      if (!file) throw new UsageError(`${options.command} requires a PromptSpec JSON file.`);
      const raw = await readFile(await resolveReadableWithinRoot(root, file), 'utf8');
      let parsed: unknown;
      try { parsed = JSON.parse(raw); }
      catch (error) { throw new UsageError(`Could not parse PromptSpec JSON: ${error instanceof Error ? error.message : String(error)}`); }
      const spec = parsePromptSpec(parsed);
      const text = options.command === 'render'
        ? renderPrompt(spec, resolvePreset(options.target).target)
        : JSON.stringify(spec, null, 2);
      if (options.output) await writeFile(await resolveWritableWithinRoot(root, options.output), `${text}\n`, 'utf8');
      else io.stdout(`${text}\n`);
      return 0;
    }
    if (options.command === 'finalize') {
      if (options.attachments.length || options.gitDiff || options.intentFile || options.values.length > 1) {
        throw new UsageError('finalize accepts only a response file or stdin plus --root, --format, and --output.');
      }
      if (options.values.length > 1 || (options.values.length === 1 && options.stdin)) {
        throw new UsageError('finalize accepts either one response file or stdin, not both.');
      }
      const responsePath = options.values[0] ? await resolveReadableWithinRoot(root, options.values[0]) : undefined;
      if (responsePath && (await stat(responsePath)).size > HOST_PROTOCOL_MAX_BYTES) {
        throw new CompileError('malformed-output', `Host protocol is invalid: response file exceeds ${HOST_PROTOCOL_MAX_BYTES} bytes.`);
      }
      const raw = responsePath
        ? await readFile(responsePath, 'utf8')
        : await io.stdin();
      const result = finalizeHostResponse(parseHostResponse(parseBoundedJson(raw)));
      const text = options.format === 'markdown'
        ? result.markdown
        : options.format === 'spec'
          ? JSON.stringify(result.spec, null, 2)
          : JSON.stringify(result, null, 2);
      if (options.output) await writeFile(await resolveWritableWithinRoot(root, options.output), `${text}\n`, 'utf8');
      else io.stdout(`${text}\n`);
      return 0;
    }
    const intent = await intentFor(options, io, root);
    const preset = resolvePreset(options.target);
    const attachments = await attachmentsFor(options, root);
    const repo = options.ground ? await collectNodeRepoContext(root) : undefined;
    io.stderr(`root: ${root}\n`);
    if (options.command === 'inspect' || options.command === 'request') {
      const request = buildCompletionRequest(
        { intent, target: preset.target, repo, attachments },
        { supportsConstrainedDecoding: options.command === 'request' },
      );
      if (options.command === 'request') {
        const hostRequest = createHostRequest({
          preset,
          completion: request,
          context: { repositoryIncluded: repo !== undefined, attachments: attachments.map(attachmentSummary) },
        });
        io.stdout(`${JSON.stringify(hostRequest, null, 2)}\n`);
      } else {
        io.stdout(`${JSON.stringify({ system: request.system, messages: request.messages, maxTokens: request.maxTokens, jsonSchema: request.jsonSchema ?? null }, null, 2)}\n`);
      }
      return 0;
    }
    const providerOptions = { presetId: options.cliPreset, configuredPath: options.cliPath, model: options.model, cwd: root };
    const provider = io.provider?.(providerOptions) ?? resolveCliProvider(providerOptions);
    io.stderr(`provider: ${provider.label}\n`);
    const compiled = await compilePrompt({
      intent, target: preset.target, repo, attachments, signal: io.signal,
      timeoutMs: options.timeoutSeconds * 1000,
    }, provider);
    const text = outputFor(options.format, {
      ...compiled, providerLabel: provider.label, preset,
      repoIncluded: repo !== undefined, attachments,
    });
    if (options.output) await writeFile(await resolveWritableWithinRoot(root, options.output), `${text}\n`, 'utf8');
    else io.stdout(`${text}\n`);
    return 0;
  } catch (error) {
    io.stderr(`${error instanceof Error ? error.message : String(error)}\n`);
    return exitFor(error);
  }
}
