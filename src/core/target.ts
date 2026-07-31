/**
 * Compilation targets, modelled as two orthogonal axes.
 *
 * Constitution Principle II: no vendor name may appear in engine control flow.
 * Branch on `Surface` or `Dialect`; never on a preset id. Supporting a newly
 * released AI tool must be a new row in TARGET_PRESETS and nothing else — that
 * property is what SC-008 measures.
 */

/** What the consuming tool can actually do. Drives prompt *content*. */
export type Surface = 'agentic-cli' | 'ide-chat' | 'web-chat' | 'api';

/** The structural idiom the consuming model responds to best. Drives prompt *form*. */
export type Dialect = 'anthropic' | 'openai' | 'google' | 'generic';

export interface Target {
  surface: Surface;
  dialect: Dialect;
}

export interface TargetPreset {
  id: string;
  label: string;
  blurb: string;
  target: Target;
}

/** Capability profile resolved from a Surface. This is what the engine branches on. */
export interface SurfaceProfile {
  readsFiles: boolean;
  runsCommands: boolean;
  seesEditorContext: boolean;
  needsPastedContext: boolean;
  /** Injected verbatim into the meta-prompt. */
  guidance: string;
}

/** Idiom profile resolved from a Dialect. */
export interface DialectProfile {
  sectionStyle: 'xml' | 'markdown';
  /** Injected verbatim into the meta-prompt. */
  guidance: string;
}

const SURFACE_PROFILES: Record<Surface, SurfaceProfile> = {
  'agentic-cli': {
    readsFiles: true,
    runsCommands: true,
    seesEditorContext: false,
    needsPastedContext: false,
    guidance: [
      'The target tool can read and write files in the repository and run shell commands.',
      'Reference real file and directory paths directly; do not paste file contents into the prompt.',
      'Instruct it to verify its own work where verification is cheap (run the tests, re-read the changed file).',
      'Because it can take action, the prompt MUST state scope boundaries and a stop condition —',
      'what is out of scope, and what "done" looks like. An agentic tool without boundaries expands scope.',
    ].join(' '),
  },
  'ide-chat': {
    readsFiles: false,
    runsCommands: false,
    seesEditorContext: true,
    needsPastedContext: false,
    guidance: [
      'The target tool sees the currently open file and the current selection, but has limited reach',
      'into the wider repository and cannot run commands.',
      'Refer to the open editor context rather than pasting it, but do not assume the tool can open',
      'arbitrary other files. Keep the requested output focused enough to act on inside an editor panel.',
    ].join(' '),
  },
  'web-chat': {
    readsFiles: false,
    runsCommands: false,
    seesEditorContext: false,
    needsPastedContext: true,
    guidance: [
      'The target tool has no access to the repository, the filesystem, or the editor. It sees only',
      'the message it is given.',
      'Never instruct it to "read" or "open" a path — it cannot. Instead, the prompt should state',
      'plainly which files or artifacts the human must attach or paste, and be fully self-contained',
      'once they have done so.',
    ].join(' '),
  },
  api: {
    readsFiles: false,
    runsCommands: false,
    seesEditorContext: false,
    needsPastedContext: true,
    guidance: [
      'The prompt will be sent programmatically and the response parsed by software, not read by a human.',
      'Omit conversational framing, greetings, and preamble entirely.',
      'The output format section MUST be exact and machine-parseable, and MUST state that no prose',
      'may appear outside the specified structure.',
    ].join(' '),
  },
};

const DIALECT_PROFILES: Record<Dialect, DialectProfile> = {
  anthropic: {
    sectionStyle: 'xml',
    guidance: [
      'Write for a Claude model. Supplied context reads well inside XML-style tags, which delimit',
      'given material unambiguously from instructions. Role framing is effective. Do not add',
      '"think step by step" — reasoning is native and the instruction wastes tokens.',
    ].join(' '),
  },
  openai: {
    sectionStyle: 'markdown',
    guidance: [
      'Write for a GPT-family model. Prefer explicit markdown headers and numbered steps over prose',
      'paragraphs. Be literal and specific: state requirements as enumerated items rather than',
      'leaving them implied.',
    ].join(' '),
  },
  google: {
    sectionStyle: 'markdown',
    guidance: [
      'Write for a Gemini-family model. Prefer clear markdown headers and explicit enumerated structure.',
      'State the desired output shape concretely rather than describing it abstractly.',
    ].join(' '),
  },
  generic: {
    sectionStyle: 'markdown',
    guidance: [
      'Write for an unspecified model. Use plain, widely-understood markdown structure and avoid',
      'any vendor-specific formatting convention.',
    ].join(' '),
  },
};

/**
 * The launch preset set. Adding an AI tool means adding a row here — and,
 * per SC-008, changing nothing else.
 */
export const TARGET_PRESETS: readonly TargetPreset[] = [
  {
    id: 'claude-code',
    label: 'Claude Code',
    blurb: 'Agentic CLI with repository and shell access.',
    target: { surface: 'agentic-cli', dialect: 'anthropic' },
  },
  {
    id: 'codex',
    label: 'Codex',
    blurb: 'Agentic coding tool with repository access.',
    target: { surface: 'agentic-cli', dialect: 'openai' },
  },
  {
    id: 'cursor-agent',
    label: 'Cursor (Agent)',
    blurb: 'Agent mode with repository and shell access.',
    target: { surface: 'agentic-cli', dialect: 'anthropic' },
  },
  {
    id: 'copilot-chat',
    label: 'Copilot Chat',
    blurb: 'In-editor chat; sees the open file and selection.',
    target: { surface: 'ide-chat', dialect: 'openai' },
  },
  {
    id: 'claude-ai',
    label: 'Claude (web)',
    blurb: 'Browser chat; you paste the context yourself.',
    target: { surface: 'web-chat', dialect: 'anthropic' },
  },
  {
    id: 'chatgpt',
    label: 'ChatGPT',
    blurb: 'Browser chat; you paste the context yourself.',
    target: { surface: 'web-chat', dialect: 'openai' },
  },
  {
    id: 'gemini',
    label: 'Gemini',
    blurb: 'Browser chat; you paste the context yourself.',
    target: { surface: 'web-chat', dialect: 'google' },
  },
  {
    id: 'generic-api',
    label: 'Generic API',
    blurb: 'Programmatic caller; output must be machine-parseable.',
    target: { surface: 'api', dialect: 'generic' },
  },
] as const;

/** The preset used when a configured default does not resolve. */
export const DEFAULT_PRESET_ID = 'claude-code';

export function findPreset(id: string): TargetPreset | undefined {
  return TARGET_PRESETS.find((p) => p.id === id);
}

/**
 * Resolve a preset id to a preset, falling back to the default rather than
 * throwing — a stale `defaultTarget` setting must not break the panel.
 */
export function resolvePreset(id: string | undefined): TargetPreset {
  const found = id ? findPreset(id) : undefined;
  if (found) {
    return found;
  }
  const fallback = findPreset(DEFAULT_PRESET_ID);
  if (!fallback) {
    // Unreachable unless TARGET_PRESETS is edited inconsistently; surfacing it
    // loudly beats returning a fabricated preset.
    throw new Error(`Default preset "${DEFAULT_PRESET_ID}" missing from TARGET_PRESETS`);
  }
  return fallback;
}

export function surfaceProfile(surface: Surface): SurfaceProfile {
  return SURFACE_PROFILES[surface];
}

export function dialectProfile(dialect: Dialect): DialectProfile {
  return DIALECT_PROFILES[dialect];
}
