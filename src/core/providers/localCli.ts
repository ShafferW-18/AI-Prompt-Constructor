/**
 * Local CLI backend — invoke an already-authenticated AI command-line tool.
 *
 * The credential never enters this process. We start the vendor's own client;
 * it authenticates itself. Reading another tool's stored tokens is prohibited
 * by Constitution v1.1.0 Principle IV and enforced by
 * `test/no-credential-access.test.ts`.
 *
 * Host-agnostic (Constitution I): `node:child_process` is runtime, not editor
 * host, so the planned CLI and MCP adapters inherit this provider.
 */

import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { CompileError } from './types.js';
import type {
  CompletionRequest,
  CompletionResult,
  LlmProvider,
  ProviderCapabilities,
} from './types.js';
import type { CliPreset } from './cliPresets.js';

/** Grace period between SIGTERM and SIGKILL, inside the 2s SC-004 budget. */
const KILL_GRACE_MS = 800;

/** Cap stderr surfaced in an error message. */
const STDERR_EXCERPT = 600;

export interface LocalCliProviderOptions {
  preset: CliPreset;
  /** Absolute, already-resolved executable path. Resolution is the caller's job. */
  executable: string;
  /**
   * Model to ask the tool for. Empty or absent means the tool's own default.
   *
   * Only used when the preset declares a `modelFlag`, so a tool with no model
   * option silently ignores it rather than being handed an argument it would
   * reject.
   */
  model?: string;
  /** Working directory exposed to an agentic CLI. */
  cwd?: string;
}

/**
 * Terminate a child and everything it spawned.
 *
 * Signalling the bare pid is not enough. Agentic CLIs are frequently launchers
 * — a shell wrapper, a runtime, a helper process — and a surviving grandchild
 * keeps a model request open and burns quota after the user pressed Cancel.
 * Spawning detached puts the child in its own process group so a negative pid
 * reaches the whole tree.
 */
function killTree(child: ChildProcess): void {
  const pid = child.pid;
  if (pid === undefined || child.exitCode !== null || child.signalCode !== null) {
    return;
  }

  const signalGroup = (signal: NodeJS.Signals): void => {
    try {
      process.kill(-pid, signal);
    } catch {
      // The group may already be gone, or the platform may not support
      // negative pids. Fall back to the direct child.
      try {
        child.kill(signal);
      } catch {
        // Already dead.
      }
    }
  };

  signalGroup('SIGTERM');
  const escalation = setTimeout(() => signalGroup('SIGKILL'), KILL_GRACE_MS);
  // Do not hold the event loop open waiting to escalate.
  escalation.unref?.();
  child.once('exit', () => clearTimeout(escalation));
}

function excerpt(text: string): string {
  const trimmed = text.trim();
  return trimmed.length > STDERR_EXCERPT
    ? `${trimmed.slice(0, STDERR_EXCERPT)}…`
    : trimmed;
}

export class LocalCliProvider implements LlmProvider {
  readonly id = 'local-cli';
  readonly label: string;
  // A subprocess cannot be constrained to a JSON schema, so the core's
  // fence-tolerant extraction and validation carry the weight — exactly as
  // they do for the editor-model backend.
  readonly capabilities: ProviderCapabilities = { supportsConstrainedDecoding: false };

  private readonly preset: CliPreset;
  private readonly executable: string;
  private readonly model: string | undefined;
  private readonly cwd: string | undefined;

  constructor(options: LocalCliProviderOptions) {
    this.preset = options.preset;
    this.executable = options.executable;
    this.model = options.model;
    this.cwd = options.cwd;
    // "CLI" suffix so the status line does not read "Claude Code · Claude Code"
    // when the compile target happens to share the tool's name.
    this.label = `${options.preset.label} CLI`;
  }

  /** Absolute path of the binary actually invoked, for the status line. */
  get executablePath(): string {
    return this.executable;
  }

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    const prompt = [req.system, ...req.messages.map((m) => m.content)].join('\n\n');

    // Model selection, when the tool supports it and one is configured. Empty
    // means "use whatever the tool would have used", which keeps the zero-config
    // path unchanged.
    const model = this.model?.trim() ?? '';
    const modelArgs =
      model !== '' && this.preset.modelFlag ? [this.preset.modelFlag, model] : [];

    const args =
      this.preset.promptDelivery === 'argv'
        ? [...this.preset.args, ...modelArgs, prompt]
        : [...this.preset.args, ...modelArgs];

    return new Promise<CompletionResult>((resolve, reject) => {
      let child: ChildProcess;
      try {
        child = spawn(this.executable, args, {
          // Own process group, so cancellation can reach grandchildren.
          detached: true,
          stdio: ['pipe', 'pipe', 'pipe'],
          // Inherit the environment: the tool needs it to find its own config
          // and session. We add nothing and remove nothing.
          env: process.env,
          ...(this.cwd ? { cwd: this.cwd } : {}),
        });
      } catch (cause) {
        reject(
          new CompileError(
            'no-backend',
            `Could not start ${this.preset.label} at ${this.executable}.`,
            { cause },
          ),
        );
        return;
      }

      let stdout = '';
      let stderr = '';
      let settled = false;

      const finish = (fn: () => void): void => {
        if (settled) {
          return;
        }
        settled = true;
        req.signal?.removeEventListener('abort', onAbort);
        fn();
      };

      function onAbort(): void {
        killTree(child);
        finish(() => reject(new CompileError('cancelled', 'Compilation was cancelled.')));
      }

      if (req.signal) {
        if (req.signal.aborted) {
          killTree(child);
          finish(() => reject(new CompileError('cancelled', 'Compilation was cancelled.')));
          return;
        }
        req.signal.addEventListener('abort', onAbort, { once: true });
      }

      child.stdout?.setEncoding('utf8');
      child.stderr?.setEncoding('utf8');
      child.stdout?.on('data', (c: string) => (stdout += c));
      child.stderr?.on('data', (c: string) => (stderr += c));

      child.on('error', (cause) => {
        killTree(child);
        finish(() =>
          reject(
            new CompileError(
              'no-backend',
              `${this.preset.label} could not be executed at ${this.executable}.`,
              { cause },
            ),
          ),
        );
      });

      child.on('close', (code, signal) => {
        finish(() => {
          if (signal) {
            // We are the only party who signals this child.
            reject(new CompileError('cancelled', 'Compilation was cancelled.'));
            return;
          }

          if (code === 0) {
            // stderr with a zero exit is success. Many tools log progress
            // there, and treating it as failure would break all of them.
            if (stdout.trim() === '') {
              reject(
                new CompileError(
                  'malformed-output',
                  `${this.preset.label} exited successfully but produced no output.`,
                ),
              );
              return;
            }
            // The binary that answered is the most informative thing we can
            // report — a CLI does not tell us which model it chose.
            resolve({ text: stdout, modelId: this.executable });
            return;
          }

          const looksUnauthenticated = this.preset.authFailurePatterns.some((re) =>
            re.test(stderr),
          );

          if (looksUnauthenticated) {
            reject(
              new CompileError(
                'unauthorized',
                `${this.preset.label} is not signed in. ${excerpt(stderr)}`,
                {
                  remedy: {
                    label: `Run \`${this.preset.signInHint}\` to sign in`,
                    command: this.preset.signInHint,
                  },
                },
              ),
            );
            return;
          }

          // Patterns fail open: an unmatched auth error lands here as a vaguer
          // message, which is acceptable. A wrong classification would not be.
          reject(
            new CompileError(
              'backend-failed',
              `${this.preset.label} exited with code ${code}. ${excerpt(stderr) || '(no output)'}`,
            ),
          );
        });
      });

      // Deliver the prompt and close the stream. Closing is what stops a tool
      // that wants to prompt interactively from hanging forever — after EOF it
      // has nothing left to read. Always close, on every path.
      if (this.preset.promptDelivery === 'stdin') {
        child.stdin?.on('error', () => {
          // EPIPE if the tool exits before reading. The close handler reports
          // the real cause; swallowing here avoids masking it.
        });
        child.stdin?.end(prompt, 'utf8');
      } else {
        child.stdin?.end();
      }
    });
  }
}
