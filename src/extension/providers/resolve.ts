import * as vscode from 'vscode';
import { resolveTool } from '../../core/cliResolve.js';
import { AnthropicProvider } from '../../core/providers/anthropic.js';
import { resolveCliPreset } from '../../core/providers/cliPresets.js';
import { LocalCliProvider } from '../../core/providers/localCli.js';
import { CompileError } from '../../core/providers/types.js';
import type { CompileRemedy, LlmProvider } from '../../core/providers/types.js';
import {
  anthropicEffort,
  anthropicModel,
  copilotFamily,
  localCliCustom,
  localCliPath,
  localCliPreset,
  providerPreference,
} from '../config.js';
import { log } from '../log.js';
import { getApiKey } from '../secrets.js';
import { VsCodeLmProvider } from './vscodeLm.js';

/**
 * Choose a backend.
 *
 * Constitution v1.1.0 Principle IV: at least one credential-free backend is
 * attempted before any credential is requested. Which one is a user
 * preference, not a governance rule — `auto` prefers a local CLI because the
 * user has usually already authenticated it, and it costs nothing to skip when
 * absent (a filesystem check that fails in milliseconds).
 *
 * MUST be called from a user-initiated command: the first editor-model request
 * triggers a consent dialog, which is only permitted in response to a gesture.
 */

/** Why a backend was unavailable, for assembling a useful combined message. */
interface Unavailable {
  backend: string;
  reason: string;
  remedy?: CompileRemedy | undefined;
}

type Attempt = { provider: LlmProvider } | { unavailable: Unavailable };

function isAvailable(a: Attempt): a is { provider: LlmProvider } {
  return 'provider' in a;
}

function tryLocalCli(): Attempt {
  const preset = resolveCliPreset(localCliPreset(), localCliCustom());
  if (!preset) {
    return {
      unavailable: {
        backend: 'Local CLI',
        reason:
          'The preset is set to "custom" but promptConstructor.localCli.command is empty.',
      },
    };
  }

  const configured = localCliPath();
  const resolved = resolveTool(preset, configured ? { configuredPath: configured } : {});
  log(
    `local-cli: preset=${preset.id} foundBy=${resolved.foundBy} ` +
      `path=${resolved.path ?? '(none)'} searched=${resolved.searched.length} locations`,
  );

  if (!resolved.path) {
    return {
      unavailable: {
        backend: 'Local CLI',
        reason: configured
          ? `${preset.label} was not found at the configured path ${configured}.`
          : `${preset.label} (\`${preset.command}\`) was not found. Run "Prompt Constructor: Detect AI CLIs" to see where it looked.`,
      },
    };
  }

  return { provider: new LocalCliProvider({ preset, executable: resolved.path }) };
}

async function tryEditorModels(): Promise<Attempt> {
  const provider = await VsCodeLmProvider.create(copilotFamily());
  if (provider) {
    return { provider };
  }

  const pinned = copilotFamily();
  const available = await VsCodeLmProvider.availableFamilies();
  if (pinned !== '' && available.length > 0) {
    return {
      unavailable: {
        backend: 'Editor models',
        reason: `No model matches the pinned family "${pinned}". Available: ${available.join(', ')}.`,
      },
    };
  }

  const copilotPresent =
    vscode.extensions.getExtension('GitHub.copilot-chat') !== undefined ||
    vscode.extensions.getExtension('GitHub.copilot') !== undefined;

  return {
    unavailable: {
      backend: 'Editor models',
      reason: copilotPresent
        ? 'Copilot is installed but offered no language models. You may not be signed in, or your organization may have disabled Language Model API access for third-party extensions.'
        : 'No language models are available from your editor. Installing GitHub Copilot Chat and signing in would provide them.',
    },
  };
}

async function tryAnthropic(context: vscode.ExtensionContext): Promise<Attempt> {
  const apiKey = await getApiKey(context);
  if (!apiKey) {
    return {
      // No remedy here on purpose: `remedy.command` is always a shell command
      // the user runs in a terminal. Storing a key is an in-editor action, and
      // the panel already offers it as a dedicated button.
      unavailable: {
        backend: 'Anthropic API',
        reason:
          'No API key is stored. Run "Prompt Constructor: Set Anthropic API Key" to add one.',
      },
    };
  }
  return {
    provider: new AnthropicProvider({
      apiKey,
      model: anthropicModel(),
      effort: anthropicEffort(),
    }),
  };
}

export async function resolveProvider(
  context: vscode.ExtensionContext,
): Promise<LlmProvider> {
  const preference = providerPreference();

  // A forced backend is a statement of intent. Substituting silently would
  // leave a user who set "anthropic" unable to notice they got Copilot output.
  if (preference !== 'auto') {
    const attempt =
      preference === 'local-cli'
        ? tryLocalCli()
        : preference === 'copilot'
          ? await tryEditorModels()
          : await tryAnthropic(context);

    if (isAvailable(attempt)) {
      log(`provider: forced ${preference} -> ${attempt.provider.id}`);
      return attempt.provider;
    }

    throw new CompileError(
      'no-backend',
      `${attempt.unavailable.backend} is selected but unavailable.\n\n${attempt.unavailable.reason}\n\n` +
        'Set promptConstructor.provider to "auto" to fall back to another backend.',
      attempt.unavailable.remedy ? { remedy: attempt.unavailable.remedy } : undefined,
    );
  }

  const unavailable: Unavailable[] = [];

  const cli = tryLocalCli();
  if (isAvailable(cli)) {
    log(`provider: auto -> ${cli.provider.id}`);
    return cli.provider;
  }
  unavailable.push(cli.unavailable);

  const editor = await tryEditorModels();
  if (isAvailable(editor)) {
    log(`provider: auto -> ${editor.provider.id}`);
    return editor.provider;
  }
  unavailable.push(editor.unavailable);

  const anthropic = await tryAnthropic(context);
  if (isAvailable(anthropic)) {
    log(`provider: auto -> ${anthropic.provider.id}`);
    return anthropic.provider;
  }
  unavailable.push(anthropic.unavailable);

  // Every route failed. Report all of them — the user needs to know which one
  // is closest to working, not just that nothing worked.
  const detail = unavailable.map((u, i) => `${i + 1}. ${u.backend}: ${u.reason}`).join('\n\n');
  const remedy = unavailable.find((u) => u.remedy)?.remedy;

  throw new CompileError(
    'no-backend',
    `No AI backend is available. Any one of these would work:\n\n${detail}`,
    remedy ? { remedy } : undefined,
  );
}
