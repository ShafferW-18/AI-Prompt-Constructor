import * as vscode from 'vscode';
import { showDetectionReport } from './diagnostics.js';
import { disposeLog } from './log.js';
import { PromptPanel } from './panel.js';
import { clearApiKey, hasApiKey, promptForApiKey } from './secrets.js';

/**
 * Activation.
 *
 * Constitution Principle IV: nothing here prompts for a credential. The
 * extension activates silently and the primary command is never gated behind
 * key entry. Model access is resolved lazily, inside a user-initiated command —
 * which is also what makes the editor's model-consent dialog legal to trigger.
 */
export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.commands.registerCommand('promptConstructor.open', () => {
      PromptPanel.show(context);
    }),

    vscode.commands.registerCommand('promptConstructor.compileSelection', () => {
      const editor = vscode.window.activeTextEditor;
      const selected = editor?.document.getText(editor.selection) ?? '';
      if (selected.trim() === '') {
        void vscode.window.showWarningMessage(
          'Select the text you want compiled into a prompt, then run this command again.',
        );
        return;
      }
      PromptPanel.show(context, selected);
    }),

    vscode.commands.registerCommand('promptConstructor.setApiKey', async () => {
      if (await promptForApiKey(context)) {
        void vscode.window.showInformationMessage(
          'Anthropic API key stored in SecretStorage.',
        );
      }
    }),

    vscode.commands.registerCommand('promptConstructor.detectClis', async () => {
      await showDetectionReport(context);
    }),

    vscode.commands.registerCommand('promptConstructor.clearApiKey', async () => {
      if (!(await hasApiKey(context))) {
        void vscode.window.showInformationMessage('No Anthropic API key is stored.');
        return;
      }
      await clearApiKey(context);
      void vscode.window.showInformationMessage('Anthropic API key removed.');
    }),
  );
}

export function deactivate(): void {
  // The panel disposes itself and no background work, timers, or network
  // connections are held open. Only the output channel needs releasing.
  disposeLog();
}
