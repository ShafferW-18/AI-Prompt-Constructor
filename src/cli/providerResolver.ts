import { resolveTool } from '../core/cliResolve.js';
import { resolveCliPreset } from '../core/providers/cliPresets.js';
import { LocalCliProvider } from '../core/providers/localCli.js';
import { CompileError } from '../core/providers/types.js';

export function resolveCliProvider(options: {
  presetId: string;
  configuredPath?: string | undefined;
  model?: string | undefined;
  cwd: string;
}): LocalCliProvider {
  const selected = resolveCliPreset(options.presetId);
  if (!selected) throw new CompileError('no-backend', 'The selected local CLI preset is incomplete.');
  const resolved = resolveTool(selected, options.configuredPath ? { configuredPath: options.configuredPath } : {});
  if (resolved.path) {
    return new LocalCliProvider({
      preset: selected,
      executable: resolved.path,
      model: options.model,
      cwd: options.cwd,
    });
  }
  throw new CompileError(
    'no-backend',
    `${selected.label} is unavailable. Looked in ${resolved.searched.length} locations.`,
  );
}
