/**
 * Local AI command-line tools, as data.
 *
 * Constitution Principle II: no branching on preset id anywhere in the spawn
 * path. Supporting a newly released tool is a row in CLI_PRESETS and nothing
 * else — the property SC-007 measures.
 */

/** How a tool receives its prompt. */
export type PromptDelivery =
  /** Write to standard input, then close it. Preferred: no argv length limit. */
  | 'stdin'
  /** Append as the final command-line argument. Subject to argv limits. */
  | 'argv';

export interface CliPreset {
  id: string;
  label: string;
  /** Executable name; resolved to an absolute path at runtime. */
  command: string;
  /** Fixed arguments, before any prompt argument. */
  args: string[];
  promptDelivery: PromptDelivery;
  /**
   * Matched against stderr to tell "not signed in" from a generic failure.
   *
   * These MUST fail open: a pattern that does not match degrades the error to
   * `backend-failed`, which is vaguer but never wrong. A pattern that matches
   * too eagerly would report an authentication problem for an unrelated
   * failure, which is worse than saying nothing.
   */
  authFailurePatterns: RegExp[];
  /** Command to suggest when authentication appears to be the problem. */
  signInHint: string;
  /**
   * Whether this invocation has been confirmed against the real tool.
   *
   * Only `claude-code` has. The others are written from documentation and are
   * surfaced as unverified in the detection report, so a user hitting a
   * problem knows whether they have found a bug or an untested guess.
   */
  verified: boolean;
}

export const CLI_PRESETS: readonly CliPreset[] = [
  {
    id: 'claude-code',
    label: 'Claude Code',
    command: 'claude',
    args: ['-p'],
    promptDelivery: 'stdin',
    // Measured: `echo "..." | claude -p` returns the answer on stdout, exit 0.
    authFailurePatterns: [/not logged in/i, /please run.*login/i, /unauthenticated/i],
    signInHint: 'claude',
    verified: true,
  },
  {
    id: 'codex',
    label: 'Codex',
    command: 'codex',
    args: ['exec'],
    promptDelivery: 'stdin',
    authFailurePatterns: [/not logged in/i, /sign in/i, /unauthorized/i],
    signInHint: 'codex login',
    verified: false,
  },
  {
    id: 'opencode',
    label: 'opencode',
    command: 'opencode',
    args: ['run'],
    // `opencode run [message..]` takes the message as positional arguments.
    // Carries the argv length limitation FR-005 warns about; acceptable
    // because it is the tool's documented interface, not our choice.
    promptDelivery: 'argv',
    authFailurePatterns: [/not authenticated/i, /no credentials/i, /login/i],
    signInHint: 'opencode auth login',
    verified: false,
  },
] as const;

export const DEFAULT_CLI_PRESET_ID = 'claude-code';

/** Marker id meaning "take the command and args from user settings". */
export const CUSTOM_PRESET_ID = 'custom';

export function findCliPreset(id: string): CliPreset | undefined {
  return CLI_PRESETS.find((p) => p.id === id);
}

export interface CustomCliSettings {
  command: string;
  args: string[];
}

/**
 * Resolve a configured preset id into a concrete preset.
 *
 * Returns undefined rather than throwing when `custom` is selected without a
 * command — that is a configuration state to report, not an exception. A
 * stale or unknown id falls back to the default so a bad setting cannot break
 * the panel.
 */
export function resolveCliPreset(
  id: string | undefined,
  custom?: CustomCliSettings | undefined,
): CliPreset | undefined {
  if (id === CUSTOM_PRESET_ID) {
    const command = custom?.command.trim() ?? '';
    if (command === '') {
      return undefined;
    }
    return {
      id: CUSTOM_PRESET_ID,
      label: `Custom (${command})`,
      command,
      args: custom?.args ?? [],
      promptDelivery: 'stdin',
      authFailurePatterns: [/not logged in/i, /unauthorized/i, /authenticate/i],
      signInHint: command,
      verified: false,
    };
  }

  return findCliPreset(id ?? DEFAULT_CLI_PRESET_ID) ?? findCliPreset(DEFAULT_CLI_PRESET_ID);
}
