import * as vscode from 'vscode';
import { AnthropicProvider } from '../../core/providers/anthropic.js';
import { CompileError } from '../../core/providers/types.js';
import type { LlmProvider } from '../../core/providers/types.js';
import { anthropicEffort, anthropicModel, providerPreference } from '../config.js';
import { getApiKey } from '../secrets.js';

/**
 * Choose a backend.
 *
 * Constitution Principle IV: never demand a credential before first value.
 * `auto` therefore prefers the editor's own model access and only falls back to
 * a user-supplied key.
 *
 * US2 (T036–T037) adds the Copilot branch here; the seam is marked below. Until
 * then `auto` resolves to Anthropic when a key exists.
 */
export async function resolveProvider(
  context: vscode.ExtensionContext,
): Promise<LlmProvider> {
  const preference = providerPreference();

  // --- Copilot branch (US2 / T036) lands here, ahead of the Anthropic path ---

  if (preference === 'copilot') {
    throw new CompileError(
      'no-backend',
      'The Copilot backend is not available yet in this build. ' +
        'Set promptConstructor.provider to "anthropic" and add an API key, or wait for the next release.',
    );
  }

  const apiKey = await getApiKey(context);
  if (!apiKey) {
    throw new CompileError(
      'no-backend',
      'No AI backend is configured. Run "Prompt Constructor: Set Anthropic API Key" to add one.',
    );
  }

  return new AnthropicProvider({
    apiKey,
    model: anthropicModel(),
    effort: anthropicEffort(),
  });
}
