import * as vscode from 'vscode';
import type { Effort } from '../core/providers/anthropic.js';

/** Typed access to the `promptConstructor.*` settings. */

export type ProviderPreference = 'auto' | 'copilot' | 'anthropic';

const SECTION = 'promptConstructor';

function config(): vscode.WorkspaceConfiguration {
  return vscode.workspace.getConfiguration(SECTION);
}

export function providerPreference(): ProviderPreference {
  const value = config().get<string>('provider', 'auto');
  return value === 'copilot' || value === 'anthropic' ? value : 'auto';
}

export function anthropicModel(): string {
  const value = config().get<string>('anthropic.model', 'claude-opus-5').trim();
  return value === '' ? 'claude-opus-5' : value;
}

export function anthropicEffort(): Effort {
  const value = config().get<string>('anthropic.effort', 'medium');
  const allowed: readonly string[] = ['low', 'medium', 'high', 'xhigh', 'max'];
  return (allowed.includes(value) ? value : 'medium') as Effort;
}

/** Empty string means "auto-select whatever Copilot offers". */
export function copilotFamily(): string {
  return config().get<string>('copilot.family', '').trim();
}

export function defaultTargetId(): string {
  return config().get<string>('defaultTarget', 'claude-code');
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

export function groundingMaxFiles(): number {
  const value = config().get<number>('grounding.maxFiles', 400);
  if (!Number.isFinite(value) || value < 0) {
    return 400;
  }
  return Math.min(Math.floor(value), 5000);
}
