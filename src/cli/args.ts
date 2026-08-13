export type CliCommand = 'compile' | 'inspect' | 'request' | 'finalize' | 'render' | 'validate' | 'targets' | 'providers' | 'integrations' | 'help';
export type OutputFormat = 'markdown' | 'json' | 'spec';

export interface CliOptions {
  command: CliCommand;
  values: string[];
  target: string;
  cliPreset: string;
  cliPath?: string | undefined;
  model?: string | undefined;
  root: string;
  ground: boolean;
  attachments: string[];
  gitDiff?: 'staged' | 'unstaged' | 'both' | undefined;
  timeoutSeconds: number;
  format: OutputFormat;
  output?: string | undefined;
  stdin: boolean;
  intentFile?: string | undefined;
  scope: 'project' | 'user';
  force: boolean;
}

export class UsageError extends Error {}

function value(args: string[], index: number, flag: string): string {
  const found = args[index + 1];
  if (!found || found.startsWith('--')) throw new UsageError(`${flag} requires a value.`);
  return found;
}

export function parseArgs(args: string[], cwd = process.cwd()): CliOptions {
  const command = (args[0] ?? 'help') as CliCommand;
  if (!['compile', 'inspect', 'request', 'finalize', 'render', 'validate', 'targets', 'providers', 'integrations', 'help'].includes(command)) {
    throw new UsageError(`Unknown command: ${command}`);
  }
  const options: CliOptions = {
    command, values: [], target: 'claude-code', cliPreset: 'claude-code', root: cwd,
    ground: true, attachments: [], timeoutSeconds: 120, format: 'markdown', stdin: false,
    scope: 'project', force: false,
  };
  for (let i = 1; i < args.length; i += 1) {
    const arg = args[i]!;
    if (!arg.startsWith('--')) { options.values.push(arg); continue; }
    if (arg === '--no-ground') { options.ground = false; continue; }
    if (arg === '--ground') { options.ground = true; continue; }
    if (arg === '--stdin') { options.stdin = true; continue; }
    if (arg === '--force') { options.force = true; continue; }
    const next = value(args, i, arg); i += 1;
    switch (arg) {
      case '--target': options.target = next; break;
      case '--cli-preset': options.cliPreset = next; break;
      case '--cli-path': options.cliPath = next; break;
      case '--model': options.model = next; break;
      case '--root': options.root = next; break;
      case '--attach': options.attachments.push(next); break;
      case '--git-diff':
        if (!['staged', 'unstaged', 'both'].includes(next)) throw new UsageError('--git-diff must be staged, unstaged, or both.');
        options.gitDiff = next as CliOptions['gitDiff']; break;
      case '--timeout': {
        const seconds = Number(next);
        if (!Number.isFinite(seconds) || seconds < 0 || seconds > 900) throw new UsageError('--timeout must be between 0 and 900 seconds.');
        options.timeoutSeconds = Math.floor(seconds); break;
      }
      case '--format':
        if (!['markdown', 'json', 'spec'].includes(next)) throw new UsageError('--format must be markdown, json, or spec.');
        options.format = next as OutputFormat; break;
      case '--output': options.output = next; break;
      case '--intent-file': options.intentFile = next; break;
      case '--scope':
        if (next !== 'project' && next !== 'user') throw new UsageError('--scope must be project or user.');
        options.scope = next; break;
      default: throw new UsageError(`Unknown option: ${arg}`);
    }
  }
  const intentSources = Number(options.values.length > 0) + Number(options.stdin) + Number(options.intentFile !== undefined);
  if ((command === 'compile' || command === 'inspect' || command === 'request') && intentSources > 1) {
    throw new UsageError('Choose exactly one intent source: positional text, --stdin, or --intent-file.');
  }
  return options;
}

export const HELP = `AI Prompt Constructor CLI

Usage:
  promptc compile [intent] [options]
  promptc inspect [intent] [options]
  promptc request [intent] [options]
  promptc finalize [response.json] [--format markdown|json|spec]
  promptc render <spec.json> --target <preset>
  promptc validate <spec.json>
  promptc targets
  promptc providers
  promptc integrations list
  promptc integrations install <claude|opencode|codex> [--scope project|user]
  promptc integrations uninstall <claude|opencode|codex> [--scope project|user]

Options:
  --target <preset>              Destination preset (default: claude-code)
  --cli-preset <id>             claude-code, codex, or opencode
  --cli-path <path>             Explicit model CLI executable
  --model <id>                  Model passed to the local AI CLI
  --root <directory>            Repository root (default: current directory)
  --ground / --no-ground        Enable or disable repository grounding
  --attach <file>               Attach a file; repeatable
  --git-diff <scope>            staged, unstaged, or both
  --stdin                       Read intent from stdin
  --intent-file <file>          Read intent from a file
  --timeout <seconds>           0 disables timeout (default: 120)
  --format <format>             markdown, json, or spec
  --output <file>               Write result to a file instead of stdout`;
