import * as vscode from 'vscode';
import { resolveFirstAvailable, resolveTool } from '../../core/cliResolve.js';
import { AnthropicProvider } from '../../core/providers/anthropic.js';
import { CLI_PRESETS, resolveCliPreset } from '../../core/providers/cliPresets.js';
import { LocalCliProvider } from '../../core/providers/localCli.js';
import {
  automaticBackendLabels,
  backendLabel,
  modelSourceFor,
} from '../../core/settingsSurface.js';
import type { BackendState } from '../../core/panelState.js';
import { CompileError } from '../../core/providers/types.js';
import type { CompileRemedy, LlmProvider } from '../../core/providers/types.js';
import {
  anthropicModel,
  copilotFamily,
  localCliCustom,
  localCliModel,
  localCliPath,
  localCliPreset,
  providerPreference,
  rawSetting,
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

/**
 * @param allowOtherPresets Try any installed tool when the configured one is
 * missing. True only under automatic preference — a forced backend must never
 * be silently substituted.
 */
function tryLocalCli(allowOtherPresets: boolean): Attempt {
  const selected = resolveCliPreset(localCliPreset(), localCliCustom());
  if (!selected) {
    return {
      unavailable: {
        backend: 'Local CLI',
        reason:
          'The preset is set to "custom" but promptConstructor.localCli.command is empty.',
      },
    };
  }

  const configured = localCliPath();
  const resolved = resolveTool(selected, configured ? { configuredPath: configured } : {});
  log(
    `local-cli: preset=${selected.id} foundBy=${resolved.foundBy} ` +
      `path=${resolved.path ?? '(none)'} searched=${resolved.searched.length} locations`,
  );

  if (resolved.path) {
    return {
      provider: new LocalCliProvider({
        preset: selected,
        executable: resolved.path,
        model: localCliModel(),
      }),
    };
  }

  if (!allowOtherPresets) {
    return {
      unavailable: {
        backend: 'Local CLI',
        reason: configured
          ? `${selected.label} was not found at the configured path ${configured}.`
          : `${selected.label} (\`${selected.command}\`) was not found. Run "Prompt Constructor: Detect AI CLIs" to see where it looked.`,
      },
    };
  }

  // The configured tool is missing, but another may be installed. Someone who
  // has Codex and not Claude Code should not have to find a setting first.
  // The configured path belongs to the selected preset only, so it is not
  // carried over here.
  const others = CLI_PRESETS.filter((p) => p.id !== selected.id);
  const { found, attempts } = resolveFirstAvailable(others);

  if (found?.path) {
    log(`local-cli: ${selected.id} missing, falling back to ${found.preset.id}`);
    return {
      provider: new LocalCliProvider({
        preset: found.preset,
        executable: found.path,
        model: localCliModel(),
      }),
    };
  }

  const tried = [selected, ...attempts.map((a) => a.preset)]
    .map((p) => `\`${p.command}\``)
    .join(', ');

  return {
    unavailable: {
      backend: 'Local CLI',
      reason: `No AI command-line tool was found. Looked for ${tried}. Run "Prompt Constructor: Detect AI CLIs" to see every location searched.`,
    },
  };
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
    }),
  };
}

/**
 * Describe what would compile next, without throwing.
 *
 * `resolveProvider` throws when nothing can answer, which is right for a compile and
 * wrong for a display — the panel must show "nothing can answer, here is what was
 * tried" rather than fail to render (FR-004). So this wraps it and converts the
 * failure into a state.
 *
 * The model is looked up from the backend table rather than branched on, so a backend
 * that selects no model simply has no entry (Principle II).
 */
export async function describeBackend(
  context: vscode.ExtensionContext,
): Promise<BackendState> {
  const automatic = providerPreference() === 'auto';
  try {
    const provider = await resolveProvider(context);
    const source = modelSourceFor(provider.id);
    const configured = source ? rawSetting(source.setting) : '';
    return {
      kind: 'ready',
      display: {
        backendId: provider.id,
        label: provider.label,
        // Empty means the backend defers to the tool's own choice, which is a
        // meaningful state and must not read as blank.
        model: configured === '' ? undefined : configured,
        selectsModel: source !== undefined,
        resolvedAutomatically: automatic,
      },
    };
  } catch (e) {
    const message = CompileError.is(e)
      ? e.message
      : e instanceof Error
        ? e.message
        : String(e);
    return {
      kind: 'unavailable',
      message,
      // Labels, not setting values: naming `local-cli` at an operator is the habit
      // this feature is breaking. Both come from the same table the picker offers.
      tried: automatic ? automaticBackendLabels() : [backendLabel(providerPreference())],
    };
  }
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
        ? tryLocalCli(false)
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

  const cli = tryLocalCli(true);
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
