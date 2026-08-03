import * as vscode from 'vscode';
import { scanExcludeGlob } from '../core/repo.js';
import type { RepoContext } from '../core/repo.js';
import { groundingEnabled, groundingMaxFiles } from './config.js';

/**
 * Workspace collection.
 *
 * This is the capability that justifies an editor extension over a browser tab:
 * SC-004 requires that at least 90% of paths cited in a compiled prompt
 * actually exist. Without it the compiler hedges — offering "package.json,
 * pyproject.toml, Cargo.toml, go.mod, etc." because it genuinely cannot know.
 *
 * Collection reads names and paths only, never file contents, with one
 * exception: a short excerpt of an agent-instruction file. It runs on every
 * compile, so it has to stay cheap against the SC-003 latency budget.
 */

/**
 * What the scan skips.
 *
 * The list and the glob that expresses it are pure, and live in `src/core/repo.ts`
 * where a test can reach them — this constant was previously assembled here and
 * was wrong for two features, because nothing without an editor host could see it
 * (Principle VI). See `scanExcludeGlob` for what went wrong and why the braces
 * matter.
 */
const EXCLUDE = scanExcludeGlob();

const LANGUAGE_BY_EXT: Record<string, string> = {
  ts: 'TypeScript',
  tsx: 'TypeScript',
  mts: 'TypeScript',
  cts: 'TypeScript',
  js: 'JavaScript',
  jsx: 'JavaScript',
  mjs: 'JavaScript',
  cjs: 'JavaScript',
  py: 'Python',
  rb: 'Ruby',
  go: 'Go',
  rs: 'Rust',
  java: 'Java',
  kt: 'Kotlin',
  swift: 'Swift',
  cs: 'C#',
  php: 'PHP',
  c: 'C',
  h: 'C',
  cpp: 'C++',
  hpp: 'C++',
  cc: 'C++',
  sh: 'Shell',
  bash: 'Shell',
  sql: 'SQL',
  css: 'CSS',
  scss: 'CSS',
  html: 'HTML',
  vue: 'Vue',
  svelte: 'Svelte',
};

/** Files worth naming explicitly: they tell the target model how to operate. */
const NOTABLE = new Set([
  'readme.md',
  'readme.rst',
  'readme.txt',
  'agents.md',
  'claude.md',
  'contributing.md',
  'architecture.md',
  'package.json',
  'pnpm-workspace.yaml',
  'tsconfig.json',
  'pyproject.toml',
  'requirements.txt',
  'setup.py',
  'pipfile',
  'cargo.toml',
  'go.mod',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
  'gemfile',
  'composer.json',
  'makefile',
  'justfile',
  'dockerfile',
  'docker-compose.yml',
  '.editorconfig',
  '.eslintrc.json',
  'eslint.config.js',
  'vitest.config.ts',
  'vitest.config.mts',
  'jest.config.js',
]);

/** Files whose presence usually marks where execution begins. */
const ENTRY_HINTS = [
  /^src\/index\.[cm]?[jt]sx?$/,
  /^src\/main\.[cm]?[jt]sx?$/,
  /^src\/app\.[cm]?[jt]sx?$/,
  /^index\.[cm]?[jt]sx?$/,
  /^main\.py$/,
  /^app\.py$/,
  /^src\/main\.rs$/,
  /^src\/lib\.rs$/,
  /^main\.go$/,
  /^cmd\/[^/]+\/main\.go$/,
  /^src\/extension\/extension\.ts$/,
  /^src\/extension\.ts$/,
];

const AGENT_DOCS = ['AGENTS.md', 'CLAUDE.md', '.github/copilot-instructions.md'];
const AGENT_DOC_EXCERPT_CHARS = 1200;

function extensionOf(path: string): string {
  const base = path.slice(path.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
}

async function readAgentDoc(root: vscode.Uri): Promise<string | undefined> {
  for (const name of AGENT_DOCS) {
    try {
      const bytes = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(root, name));
      const text = Buffer.from(bytes).toString('utf8').trim();
      if (text === '') {
        continue;
      }
      return text.length > AGENT_DOC_EXCERPT_CHARS
        ? `${name}:\n${text.slice(0, AGENT_DOC_EXCERPT_CHARS)}\n…(truncated)`
        : `${name}:\n${text}`;
    } catch {
      // Absent or unreadable; try the next candidate.
    }
  }
  return undefined;
}

/**
 * Collect facts about the open workspace.
 *
 * Returns undefined when grounding is disabled or no folder is open, so the
 * compiled prompt omits workspace claims rather than inventing them (FR-020).
 */
export async function collectRepoContext(): Promise<RepoContext | undefined> {
  if (!groundingEnabled()) {
    return undefined;
  }

  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) {
    return undefined;
  }

  const maxFiles = groundingMaxFiles();
  if (maxFiles === 0) {
    return undefined;
  }

  // Ask for one extra so we can tell "exactly at the limit" from "truncated".
  const found = await vscode.workspace.findFiles(
    new vscode.RelativePattern(folder, '**/*'),
    EXCLUDE,
    maxFiles + 1,
  );
  const truncated = found.length > maxFiles;
  const files = truncated ? found.slice(0, maxFiles) : found;

  const relative = files.map((uri) =>
    vscode.workspace.asRelativePath(uri, false).replace(/\\/g, '/'),
  );

  const languageCounts = new Map<string, number>();
  const dirs = new Set<string>();
  const notable: string[] = [];
  const entryPoints: string[] = [];

  for (const path of relative) {
    const language = LANGUAGE_BY_EXT[extensionOf(path)];
    if (language) {
      languageCounts.set(language, (languageCounts.get(language) ?? 0) + 1);
    }

    const slash = path.indexOf('/');
    if (slash > 0 && !path.startsWith('.')) {
      dirs.add(path.slice(0, slash));
    }

    const base = path.slice(path.lastIndexOf('/') + 1).toLowerCase();
    if (!path.includes('/') && NOTABLE.has(base)) {
      notable.push(path);
    }

    if (ENTRY_HINTS.some((re) => re.test(path))) {
      entryPoints.push(path);
    }
  }

  const languages = [...languageCounts.entries()]
    .map(([name, fileCount]) => ({ name, fileCount }))
    .sort((a, b) => b.fileCount - a.fileCount || a.name.localeCompare(b.name));

  const context: RepoContext = {
    rootName: folder.name,
    languages,
    topLevelDirs: [...dirs].sort(),
    notableFiles: notable.sort(),
    entryPointGuesses: entryPoints.sort(),
    totalFilesScanned: files.length,
    truncated,
  };

  const excerpt = await readAgentDoc(folder.uri);
  if (excerpt !== undefined) {
    context.agentDocExcerpt = excerpt;
  }

  return context;
}
