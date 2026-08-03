import * as vscode from 'vscode';

/** Typed access to the `promptConstructor.*` settings. */

/** Must stay in step with the `promptConstructor.provider` enum in package.json. */
export type ProviderPreference = 'auto' | 'local-cli' | 'copilot' | 'anthropic';

const SECTION = 'promptConstructor';

function config(): vscode.WorkspaceConfiguration {
  return vscode.workspace.getConfiguration(SECTION);
}

const PROVIDER_PREFERENCES: readonly ProviderPreference[] = [
  'auto',
  'local-cli',
  'copilot',
  'anthropic',
];

export function providerPreference(): ProviderPreference {
  const value = config().get<string>('provider', 'auto');
  return (PROVIDER_PREFERENCES as readonly string[]).includes(value)
    ? (value as ProviderPreference)
    : 'auto';
}

/**
 * The model the Anthropic backend uses.
 *
 * Defaults to a mid-tier model rather than the most capable one. Compiling a
 * prompt means filling a fixed nine-field schema — it is a structured-extraction
 * task, not a reasoning one — so the top tier is hard to justify as a default when
 * it costs several times more per token. Anyone who finds compiled prompts shallow
 * can raise it; anyone who wants it cheaper still can drop to Haiku.
 */
const DEFAULT_ANTHROPIC_MODEL = 'claude-sonnet-5';

export function anthropicModel(): string {
  const value = config().get<string>('anthropic.model', DEFAULT_ANTHROPIC_MODEL).trim();
  return value === '' ? DEFAULT_ANTHROPIC_MODEL : value;
}

/**
 * Read any contributed setting as a string, by the key used in `settingsSurface`.
 *
 * Exists so the model display and picker can look a setting up from the backend table
 * rather than branching on which backend is active (Principle II).
 */
export function rawSetting(key: string): string {
  const value = config().get<unknown>(key);
  return typeof value === 'string' ? value.trim() : '';
}

/** Empty means "let the tool pick", which keeps the zero-config path unchanged. */
export function localCliModel(): string {
  return config().get<string>('localCli.model', '').trim();
}

/** Empty string means "auto-select whatever the editor offers". */
export function copilotFamily(): string {
  return config().get<string>('copilot.family', '').trim();
}

export function localCliPreset(): string {
  const value = config().get<string>('localCli.preset', 'claude-code').trim();
  return value === '' ? 'claude-code' : value;
}

/** Absolute path override. Empty means "search for it". */
export function localCliPath(): string {
  return config().get<string>('localCli.path', '').trim();
}

/** Command and args used only when the preset is `custom`. */
export function localCliCustom(): { command: string; args: string[] } {
  const command = config().get<string>('localCli.command', '').trim();
  const raw = config().get<unknown>('localCli.args', []);
  const args = Array.isArray(raw) ? raw.filter((a): a is string => typeof a === 'string') : [];
  return { command, args };
}

export function groundingEnabled(): boolean {
  return config().get<boolean>('grounding.enabled', true);
}

/** Wall-clock budget for a whole compile, in milliseconds. 0 disables it. */
export function timeoutMs(): number {
  const seconds = config().get<number>('timeoutSeconds', 120);
  if (!Number.isFinite(seconds) || seconds < 0) {
    return 120_000;
  }
  return Math.min(Math.floor(seconds), 900) * 1000;
}

/**
 * Scan bound.
 *
 * Deliberately high. This limits how accurate the aggregates are, not how much
 * text is sent — only language counts, directory names, and entry points reach
 * the prompt, never the file list, so context size is roughly constant whatever
 * this is set to.
 *
 * The original default of 400 truncated a 1,460-file repository and
 * undercounted its primary language by 75%, distorting the language proportions
 * the model was given. Scanning the whole thing instead cost about 5ms.
 */
const DEFAULT_MAX_FILES = 5000;

export function groundingMaxFiles(): number {
  const value = config().get<number>('grounding.maxFiles', DEFAULT_MAX_FILES);
  if (!Number.isFinite(value) || value < 0) {
    return DEFAULT_MAX_FILES;
  }
  return Math.min(Math.floor(value), 100_000);
}
