import * as vscode from 'vscode';
import { modelBackendId } from '../core/panelState.js';
import { showDetectionReport } from './diagnostics.js';
import { disposeLog } from './log.js';
import { PromptPanel } from './panel.js';
import { describeBackend } from './providers/resolve.js';
import { clearApiKey, hasApiKey, promptForApiKey } from './secrets.js';
import { chooseBackend, chooseModel } from './settingsPicker.js';
import { WORKFLOW_RECIPES } from '../core/workflowRecipes.js';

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

    vscode.commands.registerCommand('promptConstructor.startWorkflow', async () => {
      const picked = await vscode.window.showQuickPick(
        WORKFLOW_RECIPES.map((recipe) => ({
          label: recipe.label,
          description: recipe.description,
          recipeId: recipe.id,
        })),
        { title: 'Start Workflow', placeHolder: 'Choose a prompt workflow' },
      );
      if (picked) PromptPanel.showRecipe(context, picked.recipeId);
    }),

    vscode.commands.registerCommand('promptConstructor.clearApiKey', async () => {
      if (!(await hasApiKey(context))) {
        void vscode.window.showInformationMessage('No Anthropic API key is stored.');
        return;
      }
      await clearApiKey(context);
      void vscode.window.showInformationMessage('Anthropic API key removed.');
    }),

    // The two decision settings, each behind the editor's own picker (004 FR-006 to
    // FR-011). Being commands is what makes them palette-invocable, and what lets the
    // panel reach them without owning any configuration logic itself.
    vscode.commands.registerCommand('promptConstructor.chooseBackend', async () => {
      await chooseBackend();
    }),

    vscode.commands.registerCommand(
      'promptConstructor.chooseModel',
      async (backendId?: string) => {
        // The panel passes the backend it is displaying, so the picker edits the
        // setting for the backend the operator can see. From the palette there is no
        // panel to ask, so resolve it — a cache hit after the first time.
        const active = backendId ?? modelBackendId(await describeBackend(context));
        await chooseModel(active);
      },
    ),
  );
}

export function deactivate(): void {
  // The panel disposes itself and no background work, timers, or network
  // connections are held open. Only the output channel needs releasing.
  disposeLog();
}
