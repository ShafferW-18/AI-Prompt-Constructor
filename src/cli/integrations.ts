import { createHash } from 'node:crypto';
import { lstat, mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { homedir } from 'node:os';

export type IntegrationHost = 'claude' | 'opencode' | 'codex';
export type IntegrationScope = 'project' | 'user';

interface TemplateFile { source: string; destination: string }
interface ManifestEntry { host: IntegrationHost; scope: IntegrationScope; path: string; sha256: string }
interface OwnershipManifest { schemaVersion: 1; entries: ManifestEntry[] }

const TEMPLATES: Record<IntegrationHost, TemplateFile[]> = {
  claude: [{ source: 'claude/promptc/SKILL.md', destination: '.claude/skills/promptc/SKILL.md' }],
  codex: [
    { source: 'codex/promptc/SKILL.md', destination: '.agents/skills/promptc/SKILL.md' },
    { source: 'codex/promptc/agents/openai.yaml', destination: '.agents/skills/promptc/agents/openai.yaml' },
  ],
  opencode: [{ source: 'opencode/promptc-command.md', destination: '.opencode/commands/promptc.md' }],
};

function allowedManifestPaths(host: IntegrationHost, scope: IntegrationScope): Set<string> {
  if (scope === 'project') return new Set(TEMPLATES[host].map((file) => file.destination));
  if (host === 'opencode') return new Set(['.config/opencode/commands/promptc.md']);
  return new Set(TEMPLATES[host].map((file) => file.destination));
}

export function integrationHosts(): IntegrationHost[] {
  return ['claude', 'opencode', 'codex'];
}

function hash(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}

async function templateContent(source: string): Promise<string> {
  const candidates = [resolve(__dirname, '..', 'integrations', source)];
  if (__dirname.endsWith(`${sep}src${sep}cli`)) candidates.push(resolve(__dirname, '..', '..', 'integrations', source));
  for (const candidate of candidates) {
    try { return await readFile(candidate, 'utf8'); }
    catch { /* try source-tree or bundled layout */ }
  }
  throw new Error(`Integration template is missing: ${source}`);
}

function roots(host: IntegrationHost, scope: IntegrationScope, projectRoot: string, home: string): {
  root: string;
  files: TemplateFile[];
  manifest: string;
} {
  if (scope === 'project') {
    return { root: projectRoot, files: TEMPLATES[host], manifest: join(projectRoot, '.promptc', 'integrations.json') };
  }
  if (host === 'claude') {
    return {
      root: home,
      files: [{ source: 'claude/promptc/SKILL.md', destination: '.claude/skills/promptc/SKILL.md' }],
      manifest: join(home, '.config', 'promptc', 'integrations.json'),
    };
  }
  if (host === 'codex') {
    return {
      root: home,
      files: [
        { source: 'codex/promptc/SKILL.md', destination: '.agents/skills/promptc/SKILL.md' },
        { source: 'codex/promptc/agents/openai.yaml', destination: '.agents/skills/promptc/agents/openai.yaml' },
      ],
      manifest: join(home, '.config', 'promptc', 'integrations.json'),
    };
  }
  return {
    root: home,
      files: [
      { source: 'opencode/promptc-command.md', destination: '.config/opencode/commands/promptc.md' },
    ],
    manifest: join(home, '.config', 'promptc', 'integrations.json'),
  };
}

async function existingAncestor(path: string): Promise<string> {
  let current = path;
  while (true) {
    try { await lstat(current); return current; }
    catch {
      const parent = dirname(current);
      if (parent === current) throw new Error(`No existing ancestor for ${path}`);
      current = parent;
    }
  }
}

async function assertSafeDestination(rootInput: string, destination: string): Promise<void> {
  const root = await realpath(rootInput);
  const lexical = resolve(destination);
  if (lexical !== root && !lexical.startsWith(`${root}${sep}`)) throw new Error(`Integration destination escapes its root: ${destination}`);
  const ancestor = await existingAncestor(dirname(lexical));
  const actualAncestor = await realpath(ancestor);
  if (actualAncestor !== root && !actualAncestor.startsWith(`${root}${sep}`)) {
    throw new Error(`Integration destination traverses a symlink outside its root: ${destination}`);
  }
  try {
    if ((await lstat(lexical)).isSymbolicLink()) throw new Error(`Refusing symlinked integration file: ${destination}`);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

async function readManifest(path: string): Promise<OwnershipManifest> {
  try {
    const parsed = JSON.parse(await readFile(path, 'utf8')) as OwnershipManifest;
    if (parsed.schemaVersion !== 1 || !Array.isArray(parsed.entries)) throw new Error(`Integration ownership manifest is invalid: ${path}`);
    const seen = new Set<string>();
    for (const entry of parsed.entries) {
      const raw = entry as unknown as Record<string, unknown>;
      if (Object.keys(raw).sort().join(',') !== 'host,path,scope,sha256' ||
        !integrationHosts().includes(entry.host) || !['project', 'user'].includes(entry.scope) ||
        typeof entry.path !== 'string' || !/^[0-9a-f]{64}$/.test(entry.sha256) ||
        !allowedManifestPaths(entry.host, entry.scope).has(entry.path)) {
        throw new Error(`Integration ownership manifest is invalid: ${path}`);
      }
      const key = `${entry.host}:${entry.scope}:${entry.path}`;
      if (seen.has(key)) throw new Error(`Integration ownership manifest is invalid: duplicate ${key}`);
      seen.add(key);
    }
    return parsed;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { schemaVersion: 1, entries: [] };
    throw error;
  }
}

async function writeManifest(path: string, manifest: OwnershipManifest): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.tmp-${process.pid}-${Date.now()}`;
  await writeFile(temporary, `${JSON.stringify(manifest, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  await rename(temporary, path);
}

export async function installIntegration(options: {
  host: IntegrationHost;
  scope: IntegrationScope;
  projectRoot: string;
  home?: string;
  force?: boolean;
}): Promise<string[]> {
  const home = options.home ?? homedir();
  const config = roots(
    options.host,
    options.scope,
    await realpath(options.projectRoot),
    await realpath(home),
  );
  await assertSafeDestination(config.root, config.manifest);
  const manifest = await readManifest(config.manifest);
  const prepared: Array<{ destination: string; content: string; path: string }> = [];
  for (const file of config.files) {
    const destination = join(config.root, file.destination);
    await assertSafeDestination(config.root, destination);
    const content = await templateContent(file.source);
    try {
      const existing = await readFile(destination, 'utf8');
      const owned = manifest.entries.some((entry) =>
        entry.host === options.host && entry.scope === options.scope &&
        entry.path === relative(config.root, destination).split(sep).join('/') && entry.sha256 === hash(existing));
      if (!owned && !options.force) throw new Error(`Refusing to claim existing integration: ${destination}`);
      if (existing !== content && !options.force) throw new Error(`Refusing to overwrite existing integration: ${destination}`);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    prepared.push({ destination, content, path: relative(config.root, destination).split(sep).join('/') });
  }
  const written: string[] = [];
  const previous = new Map<string, string | undefined>();
  try {
    for (const item of prepared) {
      previous.set(item.destination, await readFile(item.destination, 'utf8').catch(() => undefined));
      await mkdir(dirname(item.destination), { recursive: true });
      await writeFile(item.destination, item.content, 'utf8');
      manifest.entries = manifest.entries.filter((entry) => !(entry.host === options.host && entry.scope === options.scope && entry.path === item.path));
      manifest.entries.push({ host: options.host, scope: options.scope, path: item.path, sha256: hash(item.content) });
      written.push(item.destination);
    }
    await writeManifest(config.manifest, manifest);
  } catch (error) {
    for (const [destination, content] of previous) {
      if (content === undefined) await rm(destination, { force: true });
      else await writeFile(destination, content, 'utf8');
    }
    throw error;
  }
  return written;
}

export async function uninstallIntegration(options: {
  host: IntegrationHost;
  scope: IntegrationScope;
  projectRoot: string;
  home?: string;
}): Promise<string[]> {
  const home = options.home ?? homedir();
  const config = roots(
    options.host,
    options.scope,
    await realpath(options.projectRoot),
    await realpath(home),
  );
  await assertSafeDestination(config.root, config.manifest);
  const manifest = await readManifest(config.manifest);
  const owned = manifest.entries.filter((entry) => entry.host === options.host && entry.scope === options.scope);
  if (owned.length === 0) throw new Error(`No owned ${options.host} integration is installed for ${options.scope} scope.`);
  const verified: string[] = [];
  const allowed = new Set(config.files.map((file) => file.destination));
  for (const entry of owned) {
    if (!allowed.has(entry.path)) throw new Error(`Ownership manifest contains an unexpected integration path: ${entry.path}`);
    const destination = join(config.root, entry.path);
    await assertSafeDestination(config.root, destination);
    const content = await readFile(destination, 'utf8');
    if (hash(content) !== entry.sha256) throw new Error(`Refusing to remove modified integration: ${destination}`);
    verified.push(destination);
  }
  const backups = new Map<string, string>();
  try {
    for (const destination of verified) {
      backups.set(destination, await readFile(destination, 'utf8'));
      await rm(destination);
    }
    manifest.entries = manifest.entries.filter((entry) => !(entry.host === options.host && entry.scope === options.scope));
    await writeManifest(config.manifest, manifest);
  } catch (error) {
    for (const [destination, content] of backups) {
      await mkdir(dirname(destination), { recursive: true });
      await writeFile(destination, content, 'utf8');
    }
    throw error;
  }
  return verified;
}
