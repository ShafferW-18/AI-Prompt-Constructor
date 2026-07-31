import * as vscode from 'vscode';
import { AnthropicProvider } from '../../core/providers/anthropic.js';
import { CompileError } from '../../core/providers/types.js';
import type { LlmProvider } from '../../core/providers/types.js';
import { anthropicEffort, anthropicModel, copilotFamily, providerPreference } from '../config.js';
import { getApiKey } from '../secrets.js';
import { VsCodeLmProvider } from './vscodeLm.js';

/**
 * Choose a backend.
 *
 * Constitution Principle IV: never demand a credential before first value, so
 * `auto` tries the editor's own model access first and only then falls back to
 * a user-supplied key.
 *
 * MUST be called from a user-initiated command. The first Copilot request
 * triggers VS Code's model-consent dialog, which is only permitted in response
 * to a user gesture.
 */
export async function resolveProvider(
  context: vscode.ExtensionContext,
): Promise<LlmProvider> {
  const preference = providerPreference();

  if (preference === 'anthropic') {
    return anthropicOrThrow(context);
  }

  const copilot = await VsCodeLmProvider.create(copilotFamily());
  if (copilot) {
    return copilot;
  }

  if (preference === 'copilot') {
    throw new CompileError('no-backend', await copilotUnavailableMessage());
  }

  // preference === 'auto': Copilot is unavailable, so try the credential path.
  const apiKey = await getApiKey(context);
  if (apiKey) {
    return buildAnthropic(apiKey);
  }

  throw new CompileError('no-backend', await noBackendMessage());
}

function buildAnthropic(apiKey: string): AnthropicProvider {
  return new AnthropicProvider({
    apiKey,
    model: anthropicModel(),
    effort: anthropicEffort(),
  });
}

async function anthropicOrThrow(context: vscode.ExtensionContext): Promise<LlmProvider> {
  const apiKey = await getApiKey(context);
  if (!apiKey) {
    throw new CompileError(
      'no-backend',
      'The provider is set to "anthropic" but no API key is stored. ' +
        'Run "Prompt Constructor: Set Anthropic API Key", or set promptConstructor.provider ' +
        'to "auto" to use Copilot instead.',
    );
  }
  return buildAnthropic(apiKey);
}

async function copilotUnavailableMessage(): Promise<string> {
  const pinned = copilotFamily();
  if (pinned !== '') {
    const available = await VsCodeLmProvider.availableFamilies();
    return available.length > 0
      ? `No Copilot model matches the pinned family "${pinned}". Available: ${available.join(', ')}. ` +
          'Change or clear promptConstructor.copilot.family.'
      : `No Copilot models are available, and promptConstructor.copilot.family is pinned to "${pinned}". ` +
          'Install and sign in to the GitHub Copilot Chat extension, then clear that setting.';
  }
  return (
    'No Copilot language models are available. Install the GitHub Copilot Chat extension and sign in, ' +
    'then try again. If you are on a remote or SSH window, it must be installed on the remote host, ' +
    'not just locally.'
  );
}

/**
 * The message a first-time user with neither backend sees. It has to name both
 * routes concretely — this is the moment the tool either explains itself or
 * gets uninstalled.
 */
async function noBackendMessage(): Promise<string> {
  return (
    'No AI backend is available yet. Either:\n\n' +
    '1. Install the GitHub Copilot Chat extension and sign in — no API key needed, ' +
    'and this extension will use it automatically. On a remote or SSH window it must be ' +
    'installed on the remote host, not just locally.\n\n' +
    '2. Or run "Prompt Constructor: Set Anthropic API Key" to use the Anthropic API directly.'
  );
}
