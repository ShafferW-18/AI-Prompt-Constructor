import * as vscode from 'vscode';

/**
 * Anthropic credential handling.
 *
 * Constitution Principle IV: the credential lives in SecretStorage and nowhere
 * else. Never settings, never workspace state, never a file, never a log line.
 * `quickstart.md` Scenario 2 greps for it to confirm.
 */

const KEY = 'promptConstructor.anthropicApiKey';

export async function getApiKey(context: vscode.ExtensionContext): Promise<string | undefined> {
  const value = await context.secrets.get(KEY);
  return value && value.trim() !== '' ? value : undefined;
}

export async function hasApiKey(context: vscode.ExtensionContext): Promise<boolean> {
  return (await getApiKey(context)) !== undefined;
}

/**
 * Prompt for and store a key. Returns true if one was stored.
 * `password: true` keeps it out of the input box's visible text and history.
 */
export async function promptForApiKey(context: vscode.ExtensionContext): Promise<boolean> {
  const entered = await vscode.window.showInputBox({
    title: 'Anthropic API Key',
    prompt: 'Stored in VS Code SecretStorage. Never written to settings or disk.',
    placeHolder: 'sk-ant-...',
    password: true,
    ignoreFocusOut: true,
    validateInput: (value) =>
      value.trim() === '' ? 'Enter a key, or press Escape to cancel.' : undefined,
  });

  if (entered === undefined) {
    return false;
  }
  await context.secrets.store(KEY, entered.trim());
  return true;
}

export async function clearApiKey(context: vscode.ExtensionContext): Promise<void> {
  await context.secrets.delete(KEY);
}
