import * as vscode from 'vscode';

/**
 * Diagnostic output channel.
 *
 * Exists because "it says compiling and never finishes" is otherwise
 * un-diagnosable from the outside: the user cannot tell whether the workspace
 * scan is slow, the model never answered, or a permission prompt is blocking.
 * Every stage is timestamped so a hang is attributable to one of them.
 *
 * Never logs credentials or file contents (Constitution IV and V).
 */

let channel: vscode.OutputChannel | undefined;

function ensure(): vscode.OutputChannel {
  channel ??= vscode.window.createOutputChannel('Prompt Constructor');
  return channel;
}

export function log(message: string): void {
  const stamp = new Date().toISOString().slice(11, 23);
  ensure().appendLine(`[${stamp}] ${message}`);
}

export function showLog(): void {
  ensure().show(true);
}

export function disposeLog(): void {
  channel?.dispose();
  channel = undefined;
}
