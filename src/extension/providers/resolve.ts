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

/**
 * Is Copilot Chat actually present?
 *
 * Checked rather than assumed, because "not installed" and "installed but
 * offering no models" need completely different advice, and telling someone to
 * install an extension they already have is worse than saying nothing. Note
 * that recent VS Code versions ship Copilot Chat as a built-in, so it can be
 * present without appearing in the user-installed extensions directory.
 */
function copilotChatPresent(): boolean {
  return (
    vscode.extensions.getExtension('GitHub.copilot-chat') !== undefined ||
    vscode.extensions.getExtension('GitHub.copilot') !== undefined
  );
}

/** Advice for "Copilot is here, but handed us no models." */
function copilotPresentButSilent(): string {
  return (
    'GitHub Copilot is installed, but it offered no language models to this extension.\n\n' +
    'Usual causes, in order of likelihood:\n' +
    '1. You are not signed in to Copilot, or the subscription is inactive — check the ' +
    'Copilot status in the Status Bar.\n' +
    '2. Your organization has disabled third-party extension access to Copilot models. ' +
    'Enterprise policies can allow Copilot Chat itself while blocking the Language Model ' +
    'API that other extensions use.\n' +
    '3. Copilot has not finished activating — try once more in a few seconds.\n\n' +
    'If it is an organization policy, use "Prompt Constructor: Set Anthropic API Key" instead.'
  );
}

async function copilotUnavailableMessage(): Promise<string> {
  const pinned = copilotFamily();
  if (pinned !== '') {
    const available = await VsCodeLmProvider.availableFamilies();
    if (available.length > 0) {
      return (
        `No Copilot model matches the pinned family "${pinned}". Available: ${available.join(', ')}. ` +
        'Change or clear promptConstructor.copilot.family.'
      );
    }
    return (
      `promptConstructor.copilot.family is pinned to "${pinned}", and no Copilot models are ` +
      `available at all. Clear that setting first, then: ` +
      (copilotChatPresent() ? copilotPresentButSilent() : copilotNotInstalled())
    );
  }
  return copilotChatPresent() ? copilotPresentButSilent() : copilotNotInstalled();
}

function copilotNotInstalled(): string {
  return (
    'GitHub Copilot does not appear to be installed. Install the GitHub Copilot Chat extension ' +
    'and sign in — no API key is then required. On a remote or SSH window it must be installed ' +
    'on the remote host, not just locally.'
  );
}

/**
 * The message a first-time user with neither backend sees. It has to name the
 * routes concretely — this is the moment the tool either explains itself or
 * gets uninstalled.
 */
async function noBackendMessage(): Promise<string> {
  const copilot = await copilotUnavailableMessage();
  return (
    `${copilot}\n\n` +
    'Alternatively, run "Prompt Constructor: Set Anthropic API Key" to use the Anthropic API directly.'
  );
}
