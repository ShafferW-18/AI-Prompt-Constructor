import * as vscode from 'vscode';
import { resolveTool } from '../core/cliResolve.js';
import { CLI_PRESETS, resolveCliPreset } from '../core/providers/cliPresets.js';
import type { ResolvedTool } from '../core/cliResolve.js';
import { localCliCustom, localCliPath, localCliPreset, providerPreference } from './config.js';
import { VsCodeLmProvider } from './providers/vscodeLm.js';
import { hasApiKey } from './secrets.js';

/**
 * The tool-detection report.
 *
 * "Not found" without saying *where it looked* is the difference between a
 * two-second fix and a support round trip. The inherited PATH is the single
 * most useful line here: the entire bug class this feature guards against is
 * the editor's PATH differing from the shell's.
 */

function tick(ok: boolean): string {
  return ok ? '✅' : '❌';
}

function renderTool(resolved: ResolvedTool, isSelected: boolean): string {
  const p = resolved.preset;
  const lines: string[] = [
    `### ${p.label}${isSelected ? '  ← selected' : ''}`,
    '',
    `- **Found**: ${tick(resolved.path !== undefined)} ${resolved.path ?? 'not found'}`,
  ];

  if (resolved.realPath && resolved.realPath !== resolved.path) {
    // Usually reveals the tool's version. Never invoked — see cliResolve.
    lines.push(`- **Points at**: ${resolved.realPath}`);
  }

  lines.push(
    `- **Located via**: ${resolved.foundBy}`,
    `- **Command**: \`${[p.command, ...p.args].join(' ')}\``,
    `- **Prompt delivery**: ${p.promptDelivery}`,
    `- **Invocation verified**: ${
      p.verified
        ? '✅ measured against the real tool'
        : '⚠️ written from documentation, not yet confirmed'
    }`,
  );

  if (resolved.path === undefined) {
    lines.push(
      '',
      `<details><summary>Searched ${resolved.searched.length} locations</summary>`,
      '',
      ...resolved.searched.map((s) => `- \`${s}\``),
      '',
      '</details>',
    );
  }

  return lines.join('\n');
}

export async function buildDetectionReport(
  context: vscode.ExtensionContext,
): Promise<string> {
  const selected = resolveCliPreset(localCliPreset(), localCliCustom());
  const configured = localCliPath();

  // Fresh: a cached result is exactly what someone running diagnostics is
  // trying to see past.
  const results = CLI_PRESETS.map((preset) =>
    resolveTool(preset, {
      fresh: true,
      ...(configured && preset.id === selected?.id ? { configuredPath: configured } : {}),
    }),
  );

  const custom =
    selected && !CLI_PRESETS.some((p) => p.id === selected.id)
      ? resolveTool(selected, {
          fresh: true,
          ...(configured ? { configuredPath: configured } : {}),
        })
      : undefined;

  let editorModels: Array<{ vendor: string; family: string }> = [];
  let editorError: string | undefined;
  try {
    editorModels = await VsCodeLmProvider.availableModels();
  } catch (e) {
    editorError = e instanceof Error ? e.message : String(e);
  }

  const keyStored = await hasApiKey(context);
  const pathEntries = (process.env.PATH ?? '').split(':').filter(Boolean);

  const out: string[] = [
    '# AI backend detection',
    '',
    `Preference: \`${providerPreference()}\`  ·  Selected CLI preset: \`${selected?.id ?? '(none configured)'}\``,
    '',
    '## Local CLIs',
    '',
  ];

  for (const r of results) {
    out.push(renderTool(r, r.preset.id === selected?.id), '');
  }
  if (custom) {
    out.push(renderTool(custom, true), '');
  }

  out.push(
    '## Editor-provided models',
    '',
    editorError
      ? `- ❌ Could not enumerate: ${editorError}`
      : editorModels.length === 0
        ? '- ❌ None offered. You may not be signed in, or your organization may have disabled Language Model API access for third-party extensions.'
        : editorModels.map((m) => `- ✅ \`${m.vendor}/${m.family}\``).join('\n'),
    '',
    '## Anthropic API key',
    '',
    `- ${tick(keyStored)} ${keyStored ? 'Stored in SecretStorage' : 'Not stored'}`,
    '',
    '## Environment',
    '',
    'The PATH below is the one **the extension host inherited** — not your',
    "shell's. When a CLI you can run in a terminal is not found here, this is",
    'almost always why: a desktop-launched editor does not read your shell',
    'profile.',
    '',
    ...pathEntries.map((p) => `- \`${p}\``),
    '',
    '---',
    '',
    'If a tool is installed but not found, set an absolute path in',
    '`promptConstructor.localCli.path`.',
  );

  return out.join('\n');
}

export async function showDetectionReport(
  context: vscode.ExtensionContext,
): Promise<void> {
  const doc = await vscode.workspace.openTextDocument({
    content: await buildDetectionReport(context),
    language: 'markdown',
  });
  await vscode.window.showTextDocument(doc, { preview: true });
}
