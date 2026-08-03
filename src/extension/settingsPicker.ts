import * as vscode from 'vscode';
import {
  BACKEND_OPTIONS,
  describeScope,
  modelSourceFor,
  scopeToWrite,
} from '../core/settingsSurface.js';
import type { Choice, ScopeInspection } from '../core/settingsSurface.js';
import { log } from './log.js';

/**
 * The settings the panel can change, via the editor's own picker.
 *
 * No settings form, deliberately. Configuration resolves across several scopes, and a
 * form that writes one while another overrides it changes on screen and does nothing —
 * with no error to catch. This extension also runs on the remote host, where a further
 * User scope exists. The picker route lets the scope be *named* before a change and
 * *verified* after one, and inherits keyboard operation, assistive-technology support,
 * fuzzy filtering, and palette discoverability rather than reimplementing each.
 *
 * The policy for which scope to write is pure and lives in `src/core/settingsSurface.ts`;
 * everything here is the editor-facing half.
 */

const SECTION = 'promptConstructor';

/**
 * A quick-pick entry carrying the value it would write.
 *
 * `custom` marks the "type your own" entry rather than a reserved value doing the same
 * job — any sentinel string is a value someone could legitimately configure.
 */
interface PickedChoice extends vscode.QuickPickItem {
  value: string;
  custom?: boolean;
}

/** Translate the editor's configuration inspection into the core's plain shape. */
function inspectScopes(key: string): ScopeInspection {
  const info = vscode.workspace.getConfiguration(SECTION).inspect<unknown>(key);
  return {
    hasGlobal: info?.globalValue !== undefined,
    hasWorkspace: info?.workspaceValue !== undefined,
    hasWorkspaceFolder: info?.workspaceFolderValue !== undefined,
    workspaceOpen: (vscode.workspace.workspaceFolders?.length ?? 0) > 0,
    // Any language-scoped value outranks every scope this picker writes.
    hasLanguageOverride:
      info?.globalLanguageValue !== undefined ||
      info?.workspaceLanguageValue !== undefined ||
      info?.workspaceFolderLanguageValue !== undefined,
  };
}

function targetFor(kind: 'global' | 'workspace' | 'workspaceFolder'): vscode.ConfigurationTarget {
  if (kind === 'workspace') return vscode.ConfigurationTarget.Workspace;
  if (kind === 'workspaceFolder') return vscode.ConfigurationTarget.WorkspaceFolder;
  return vscode.ConfigurationTarget.Global;
}

/**
 * Write a setting so the change is actually felt, or explain why it cannot be.
 *
 * FR-010. Two guards, because the failure is silent: the scope is chosen so an
 * existing override does not shadow the write, and the effective value is then read
 * back to confirm it moved. A write that reports success while behaviour stays put is
 * the exact defect this feature exists to prevent.
 */
async function applySetting(key: string, value: string): Promise<void> {
  const inspection = inspectScopes(key);
  const target = scopeToWrite(inspection);

  if (target.kind === 'blocked') {
    void vscode.window
      .showWarningMessage(
        `Cannot change promptConstructor.${key} from here. ${target.reason}`,
        'Open Settings',
      )
      .then((choice) => {
        if (choice === 'Open Settings') void openExtensionSettings(key);
      });
    log(`settings: refused to write ${key} — ${target.reason}`);
    return;
  }

  const config = vscode.workspace.getConfiguration(SECTION);
  // An empty string means "unset", which restores the default rather than storing a
  // blank — otherwise "defer to the tool" would write a value that is not a default.
  const toWrite = value === '' ? undefined : value;
  await config.update(key, toWrite, targetFor(target.kind));

  // Read the effective value back. If it did not move, something outranks the scope
  // we chose and the operator must hear about it rather than assume success.
  const effective = vscode.workspace.getConfiguration(SECTION).get<unknown>(key);
  const applied = toWrite === undefined ? true : effective === toWrite;
  if (!applied) {
    void vscode.window.showWarningMessage(
      `promptConstructor.${key} still reads as "${String(effective)}" after the change. ` +
        `Something with higher precedence is overriding ${describeScope(inspection)}.`,
    );
    log(`settings: ${key} did not take effect — effective value ${String(effective)}`);
    return;
  }
  log(`settings: ${key} = ${String(toWrite)} (scope: ${target.kind})`);
}

/** A picker item, with the current value marked and its scope named (FR-009). */
function itemsFor(
  options: readonly Choice[],
  current: string,
  inspection: ScopeInspection,
): PickedChoice[] {
  const scope = describeScope(inspection);
  const known = options.some((o) => o.value === current);

  const items: PickedChoice[] = options.map((option) => ({
    value: option.value,
    label: option.value === current ? `$(check) ${option.label}` : option.label,
    description: option.value === current ? `current — set in ${scope}` : undefined,
    detail: option.detail,
  }));

  // A configured value outside the curated list is kept and shown, not overwritten.
  // The list is a convenience; someone who chose deliberately should not lose it.
  if (!known && current !== '') {
    items.unshift({
      value: current,
      label: `$(check) ${current}`,
      description: `current — set in ${scope}`,
      detail: 'Not one of the suggestions; kept as configured',
    });
  }
  return items;
}

export async function chooseBackend(): Promise<void> {
  const inspection = inspectScopes('provider');
  const current = vscode.workspace.getConfiguration(SECTION).get<string>('provider', 'auto');

  const picked = await vscode.window.showQuickPick<PickedChoice>(
    itemsFor(BACKEND_OPTIONS, current, inspection),
    {
      title: 'Which backend compiles your prompts?',
      placeHolder: `Currently ${current} — set in ${describeScope(inspection)}`,
      matchOnDetail: true,
    },
  );
  if (picked === undefined) return; // dismissed — FR-012
  await applySetting('provider', picked.value);
}

/**
 * Choose the model for whichever backend is active.
 *
 * The options come from a table keyed by backend, so this never branches on which
 * backend it is (Principle II). A backend with no entry selects no model, and says so
 * rather than offering a choice that would be ignored.
 */
export async function chooseModel(backendId: string | undefined): Promise<void> {
  const source = backendId === undefined ? undefined : modelSourceFor(backendId);
  if (source === undefined) {
    void vscode.window.showInformationMessage(
      'The active backend does not select a model — it uses whatever your editor or ' +
        'tool provides.',
    );
    return;
  }

  const inspection = inspectScopes(source.setting);
  const current = vscode.workspace.getConfiguration(SECTION).get<string>(source.setting, '');

  const picked = await vscode.window.showQuickPick<PickedChoice>(
    [
      ...itemsFor(source.options, current, inspection),
      {
        value: current,
        custom: true,
        label: '$(pencil) Enter a model name…',
        detail: 'For a model not listed here',
      },
    ],
    {
      title: 'Which model should compile your prompts?',
      placeHolder:
        current === ''
          ? 'Currently deferring to the tool’s own default'
          : `Currently ${current} — set in ${describeScope(inspection)}`,
      matchOnDetail: true,
    },
  );
  if (picked === undefined) return; // dismissed — FR-012

  let value = picked.value;
  if (picked.custom === true) {
    const typed = await vscode.window.showInputBox({
      title: 'Model name',
      value: current,
      prompt: `Written to promptConstructor.${source.setting}. Leave empty to defer to the tool.`,
    });
    if (typed === undefined) return; // dismissed — FR-012
    value = typed.trim();
  }
  await applySetting(source.setting, value);
}

/**
 * Open the editor's own settings, filtered to this extension (FR-014).
 *
 * The plumbing settings live here rather than in the panel: they are set once, if
 * ever, and reimplementing them would mean reimplementing scope handling too.
 */
export async function openExtensionSettings(key?: string): Promise<void> {
  const query = key === undefined ? SECTION : `${SECTION}.${key}`;
  await vscode.commands.executeCommand('workbench.action.openSettings', query);
}
