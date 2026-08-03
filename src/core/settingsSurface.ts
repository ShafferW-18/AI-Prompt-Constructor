/**
 * Which settings are decisions, which are plumbing, and where a change has to be
 * written to actually take effect.
 *
 * ## Why this is in the core
 *
 * All three things below are data or pure functions. Reading and writing editor
 * configuration needs the host and stays in the adapter; deciding *which scope to
 * write* does not, and it is the part most likely to be wrong (Principle I, VI).
 *
 * ## The problem this exists for
 *
 * Editor configuration resolves across several scopes. A change written to one scope
 * while a higher-precedence scope holds a value **appears to work and does nothing**:
 * the setting reads back as changed, and behaviour does not move. There is no error
 * to catch. `scopeToWrite` exists so that case is decided deliberately and, where it
 * cannot be satisfied, reported instead of attempted (FR-010).
 */

/** How a decision setting is put in front of the operator. */
export type DecisionSurface =
  /** Behind a command, which supplies the picker. */
  | { via: 'command'; command: string }
  /** Rendered directly in the panel — a checkbox or a dropdown. */
  | { via: 'inline' };

export type SettingRole =
  /** Changed while working. Surfaced in the panel. */
  | { role: 'decision'; surface: DecisionSurface }
  /** Set once, if ever. Left in the editor's own settings UI. */
  | { role: 'plumbing' };

export const CHOOSE_BACKEND_COMMAND = 'promptConstructor.chooseBackend';
export const CHOOSE_MODEL_COMMAND = 'promptConstructor.chooseModel';

/**
 * Every setting this extension contributes, classified.
 *
 * A table rather than a predicate, so the classification can be enumerated,
 * asserted against the manifest, and reviewed at a glance. `test/settings-classification.test.ts`
 * fails the build if the manifest and this table disagree — the classification is the
 * thing that drifts as settings are added, so it is the thing to gate (Principle VII).
 *
 * Keys omit the `promptConstructor.` prefix, matching how `config.ts` reads them.
 */
export const SETTING_ROLES: Record<string, SettingRole> = {
  // Decisions — which backend answers, and which model it uses.
  provider: { role: 'decision', surface: { via: 'command', command: CHOOSE_BACKEND_COMMAND } },
  'anthropic.model': {
    role: 'decision',
    surface: { via: 'command', command: CHOOSE_MODEL_COMMAND },
  },
  'localCli.model': {
    role: 'decision',
    surface: { via: 'command', command: CHOOSE_MODEL_COMMAND },
  },
  // Already a checkbox in the panel, and working. Folding it into a picker would be
  // churn, so it is a decision surfaced inline rather than by command.
  'grounding.enabled': { role: 'decision', surface: { via: 'inline' } },

  // Plumbing — set once, if ever.
  'copilot.family': { role: 'plumbing' },
  'localCli.preset': { role: 'plumbing' },
  'localCli.path': { role: 'plumbing' },
  'localCli.command': { role: 'plumbing' },
  'localCli.args': { role: 'plumbing' },
  timeoutSeconds: { role: 'plumbing' },
  'grounding.maxFiles': { role: 'plumbing' },
};

/**
 * Settings that must not exist.
 *
 * `defaultTarget` was inert: the webview restores its remembered target ahead of the
 * configured one, so changing the setting had no observable effect once the panel had
 * been opened once. Recorded here so its removal cannot be undone by accident.
 */
export const REMOVED_SETTINGS: readonly string[] = ['defaultTarget'];

/** Commands that a decision setting relies on existing. */
export function requiredCommands(): string[] {
  const commands = new Set<string>();
  for (const entry of Object.values(SETTING_ROLES)) {
    if (entry.role === 'decision' && entry.surface.via === 'command') {
      commands.add(entry.surface.command);
    }
  }
  return [...commands].sort();
}

// ───────────────────────────────────────────────────────────────── choices ──

/** One entry in a picker: the value written to the setting, and how it reads. */
export interface Choice {
  /** Written to the setting. Empty means "unset", restoring the default. */
  value: string;
  label: string;
  detail?: string;
}

/** A model choice. Empty `value` means "defer to the tool's own default". */
export type ModelOption = Choice;

/**
 * The backends on offer, in the order the automatic preference tries them.
 *
 * Mirrors the `provider` setting's enum. Labels rather than ids, because `copilot`
 * is the setting's historical name for "whatever models your editor exposes" and
 * reading it as a vendor name is exactly the confusion this feature is fixing.
 */
export const BACKEND_OPTIONS: readonly Choice[] = [
  {
    value: 'auto',
    label: 'Automatic',
    detail: 'First available: a local CLI, then the editor’s models, then an API key',
  },
  {
    value: 'local-cli',
    label: 'Local AI CLI',
    detail: 'Only a CLI you have already signed in to — no API key needed',
  },
  {
    value: 'copilot',
    label: 'Editor’s own models',
    detail: 'Only the language models your editor provides — no API key needed',
  },
  {
    value: 'anthropic',
    label: 'Anthropic API',
    detail: 'Only the Anthropic API — requires a stored API key',
  },
];

/** The `provider` value meaning "try them in order" rather than naming one. */
const AUTOMATIC = 'auto';

/**
 * How a backend preference reads to a person.
 *
 * FR-004 requires naming what was tried, and a raw setting value like `local-cli` is
 * exactly the sort of unexplained identifier this feature exists to stop showing.
 * Falls back to the id, because an unrecognised preference is still better named than
 * omitted.
 */
export function backendLabel(id: string): string {
  return BACKEND_OPTIONS.find((option) => option.value === id)?.label ?? id;
}

/**
 * The backends an automatic preference would try, in order.
 *
 * Derived from the same table the picker offers, so a backend added there cannot be
 * left out of the "here is what was tried" message.
 */
export function automaticBackendLabels(): string[] {
  return BACKEND_OPTIONS.filter((option) => option.value !== AUTOMATIC).map((o) => o.label);
}

// ─────────────────────────────────────────────────────────── model options ──

export interface BackendModelSource {
  /** The setting that supplies this backend's model. Each backend has its own. */
  setting: string;
  /** Curated choices. The picker appends the current value and a custom entry. */
  options: ModelOption[];
}

const DEFER: ModelOption = {
  value: '',
  label: 'Use the tool’s own default',
  detail: 'Whatever the backend would pick if this were unset',
};

/**
 * Which setting supplies a backend's model, and what to offer for it.
 *
 * A table keyed by backend id, so the picker never branches on which backend is
 * active (Principle II). A backend absent from this table selects no model, and the
 * model picker says so rather than offering a choice that would be ignored.
 *
 * The lists are curated and static. Fetching a live catalogue would mean a network
 * request to open a panel, which Principle V forbids, and the useful choice here is a
 * tier rather than an exact identifier.
 */
export const BACKEND_MODELS: Record<string, BackendModelSource> = {
  'local-cli': {
    setting: 'localCli.model',
    options: [
      DEFER,
      { value: 'sonnet', label: 'Sonnet', detail: 'Balanced — a good default for this task' },
      { value: 'haiku', label: 'Haiku', detail: 'Cheapest and fastest' },
      { value: 'opus', label: 'Opus', detail: 'Most capable, most expensive' },
    ],
  },
  anthropic: {
    setting: 'anthropic.model',
    options: [
      {
        value: 'claude-sonnet-5',
        label: 'Sonnet 5',
        detail: 'Balanced — the extension default',
      },
      { value: 'claude-haiku-4-5', label: 'Haiku 4.5', detail: 'Cheapest and fastest' },
      { value: 'claude-opus-5', label: 'Opus 5', detail: 'Most capable, most expensive' },
    ],
  },
  copilot: {
    setting: 'copilot.family',
    // No curated tiers: the families on offer depend entirely on which providers the
    // editor has, and enumerating them would mean guessing. Defer, or type one.
    options: [DEFER],
  },
};

export function modelSourceFor(backendId: string): BackendModelSource | undefined {
  return BACKEND_MODELS[backendId];
}

// ────────────────────────────────────────────────────────── scope to write ──

/**
 * Where a configuration value currently has values set.
 *
 * Filled by the adapter from the editor's configuration inspection. Deliberately a
 * plain shape rather than the editor's own type, so this module stays host-free.
 *
 * `global` covers the User scope — including the remote User scope when the extension
 * runs on a remote host, which is the case that motivated this whole feature.
 */
export interface ScopeInspection {
  hasGlobal: boolean;
  hasWorkspace: boolean;
  hasWorkspaceFolder: boolean;
  /** False when no folder is open, so workspace scopes cannot be written. */
  workspaceOpen: boolean;
  /**
   * A language-specific override is present.
   *
   * These take precedence over every scope this extension would write, and are not
   * something a settings picker should be silently editing — so their presence makes
   * a write unsatisfiable rather than merely awkward.
   */
  hasLanguageOverride: boolean;
}

export type WriteTarget =
  | { kind: 'global' }
  | { kind: 'workspace' }
  | { kind: 'workspaceFolder' }
  /** No writable scope would take effect. FR-010 requires reporting, not attempting. */
  | { kind: 'blocked'; reason: string };

/**
 * Decide where to write so the change is actually felt.
 *
 * The rule is "write the highest-precedence scope that already holds a value, else
 * the User scope". Writing User while a Workspace value exists is the silent-no-op
 * this function exists to prevent — the value would read back as changed and nothing
 * would happen.
 */
export function scopeToWrite(inspection: ScopeInspection): WriteTarget {
  if (inspection.hasLanguageOverride) {
    return {
      kind: 'blocked',
      reason:
        'This setting is overridden for a specific language, which takes precedence ' +
        'over the scopes this picker writes. Edit it in the editor’s settings instead.',
    };
  }

  if (inspection.hasWorkspaceFolder) {
    if (!inspection.workspaceOpen) {
      return {
        kind: 'blocked',
        reason:
          'This setting has a folder-scoped value but no folder is open, so the value ' +
          'that would take effect cannot be written.',
      };
    }
    return { kind: 'workspaceFolder' };
  }

  if (inspection.hasWorkspace) {
    if (!inspection.workspaceOpen) {
      return {
        kind: 'blocked',
        reason:
          'This setting has a workspace value but no workspace is open, so the value ' +
          'that would take effect cannot be written.',
      };
    }
    return { kind: 'workspace' };
  }

  return { kind: 'global' };
}

/** Human-readable name for the scope a value resolves from (FR-009). */
export function describeScope(inspection: ScopeInspection): string {
  if (inspection.hasLanguageOverride) return 'a language-specific override';
  if (inspection.hasWorkspaceFolder) return 'this folder';
  if (inspection.hasWorkspace) return 'this workspace';
  if (inspection.hasGlobal) return 'your user settings';
  return 'the default';
}
