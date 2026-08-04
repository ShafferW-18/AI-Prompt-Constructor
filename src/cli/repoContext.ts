import { lstat, readdir, readFile, realpath } from 'node:fs/promises';
import { basename, dirname, relative, resolve, sep } from 'node:path';
import { AGENT_DOCS, AGENT_DOC_EXCERPT_CHARS, summarizeRepository } from '../core/repoSummary.js';
import type { RepoContext } from '../core/repo.js';

const EXCLUDED_NAMES = new Set([
  'node_modules', '.git', 'dist', 'out', 'build', 'target', 'vendor', '.venv', 'venv',
  '__pycache__', 'coverage', '.next', '.nuxt', '.gradle',
]);

export async function canonicalRoot(path: string): Promise<string> {
  const root = await realpath(resolve(path));
  if (!(await lstat(root)).isDirectory()) throw new Error(`Repository root is not a directory: ${path}`);
  return root;
}

export function resolveWithinRoot(root: string, path: string): string {
  const candidate = resolve(root, path);
  if (candidate !== root && !candidate.startsWith(`${root}${sep}`)) {
    throw new Error(`Path escapes repository root: ${path}`);
  }
  return candidate;
}

function contains(root: string, candidate: string): boolean {
  return candidate === root || candidate.startsWith(`${root}${sep}`);
}

export async function resolveReadableWithinRoot(root: string, path: string): Promise<string> {
  const lexical = resolveWithinRoot(root, path);
  const actual = await realpath(lexical);
  if (!contains(root, actual)) throw new Error(`Path resolves outside repository root: ${path}`);
  return actual;
}

export async function resolveWritableWithinRoot(root: string, path: string): Promise<string> {
  const lexical = resolveWithinRoot(root, path);
  const parent = await realpath(dirname(lexical));
  if (!contains(root, parent)) throw new Error(`Output path resolves outside repository root: ${path}`);
  try {
    const stat = await lstat(lexical);
    if (stat.isSymbolicLink()) {
      const actual = await realpath(lexical).catch(() => undefined);
      if (!actual || !contains(root, actual)) throw new Error(`Output path resolves outside repository root: ${path}`);
    } else {
      const actual = await realpath(lexical);
      if (!contains(root, actual)) throw new Error(`Output path resolves outside repository root: ${path}`);
    }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== 'ENOENT') throw error;
  }
  return lexical;
}

async function agentExcerpt(root: string): Promise<string | undefined> {
  for (const name of AGENT_DOCS) {
    try {
      const text = (await readFile(await resolveReadableWithinRoot(root, name), 'utf8')).trim();
      if (!text) continue;
      return text.length > AGENT_DOC_EXCERPT_CHARS
        ? `${name}:\n${text.slice(0, AGENT_DOC_EXCERPT_CHARS)}\n…(truncated)`
        : `${name}:\n${text}`;
    } catch { /* try next */ }
  }
  return undefined;
}

export async function collectNodeRepoContext(rootInput: string, maxFiles = 5000): Promise<RepoContext> {
  const root = await canonicalRoot(rootInput);
  const paths: string[] = [];
  let truncated = false;
  async function walk(directory: string): Promise<void> {
    if (truncated) return;
    const entries = (await readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (paths.length >= maxFiles) { truncated = true; return; }
      if (EXCLUDED_NAMES.has(entry.name) || entry.name.endsWith('.min.js')) continue;
      if (entry.name === 'worktrees' && directory.endsWith(`${sep}.claude`)) continue;
      const full = resolve(directory, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) await walk(full);
      else if (entry.isFile()) paths.push(relative(root, full).split(sep).join('/'));
    }
  }
  if (maxFiles > 0) await walk(root);
  return summarizeRepository({
    rootName: basename(root), relativePaths: paths, truncated,
    agentDocExcerpt: await agentExcerpt(root),
  });
}
