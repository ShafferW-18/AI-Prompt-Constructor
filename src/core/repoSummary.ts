import type { RepoContext } from './repo.js';

const LANGUAGE_BY_EXT: Record<string, string> = {
  ts: 'TypeScript', tsx: 'TypeScript', mts: 'TypeScript', cts: 'TypeScript',
  js: 'JavaScript', jsx: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript',
  py: 'Python', rb: 'Ruby', go: 'Go', rs: 'Rust', java: 'Java', kt: 'Kotlin',
  swift: 'Swift', cs: 'C#', php: 'PHP', c: 'C', h: 'C', cpp: 'C++', hpp: 'C++',
  cc: 'C++', sh: 'Shell', bash: 'Shell', sql: 'SQL', css: 'CSS', scss: 'CSS',
  html: 'HTML', vue: 'Vue', svelte: 'Svelte',
};

const NOTABLE = new Set([
  'readme.md', 'readme.rst', 'readme.txt', 'agents.md', 'claude.md', 'contributing.md',
  'architecture.md', 'package.json', 'pnpm-workspace.yaml', 'tsconfig.json', 'pyproject.toml',
  'requirements.txt', 'setup.py', 'pipfile', 'cargo.toml', 'go.mod', 'pom.xml',
  'build.gradle', 'build.gradle.kts', 'gemfile', 'composer.json', 'makefile', 'justfile',
  'dockerfile', 'docker-compose.yml', '.editorconfig', '.eslintrc.json', 'eslint.config.js',
  'vitest.config.ts', 'vitest.config.mts', 'jest.config.js',
]);

const ENTRY_HINTS = [
  /^src\/index\.[cm]?[jt]sx?$/, /^src\/main\.[cm]?[jt]sx?$/, /^src\/app\.[cm]?[jt]sx?$/,
  /^index\.[cm]?[jt]sx?$/, /^main\.py$/, /^app\.py$/, /^src\/main\.rs$/, /^src\/lib\.rs$/,
  /^main\.go$/, /^cmd\/[^/]+\/main\.go$/, /^src\/extension\/extension\.ts$/, /^src\/extension\.ts$/,
];

export const AGENT_DOCS = ['AGENTS.md', 'CLAUDE.md', '.github/copilot-instructions.md'] as const;
export const AGENT_DOC_EXCERPT_CHARS = 1200;

function extensionOf(path: string): string {
  const base = path.slice(path.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
}

export function summarizeRepository(input: {
  rootName: string;
  relativePaths: readonly string[];
  truncated: boolean;
  agentDocExcerpt?: string | undefined;
}): RepoContext {
  const languageCounts = new Map<string, number>();
  const dirs = new Set<string>();
  const notable: string[] = [];
  const entryPoints: string[] = [];
  for (const raw of input.relativePaths) {
    const path = raw.replace(/\\/g, '/');
    const language = LANGUAGE_BY_EXT[extensionOf(path)];
    if (language) languageCounts.set(language, (languageCounts.get(language) ?? 0) + 1);
    const slash = path.indexOf('/');
    if (slash > 0 && !path.startsWith('.')) dirs.add(path.slice(0, slash));
    const base = path.slice(path.lastIndexOf('/') + 1).toLowerCase();
    if (!path.includes('/') && NOTABLE.has(base)) notable.push(path);
    if (ENTRY_HINTS.some((re) => re.test(path))) entryPoints.push(path);
  }
  const context: RepoContext = {
    rootName: input.rootName,
    languages: [...languageCounts.entries()]
      .map(([name, fileCount]) => ({ name, fileCount }))
      .sort((a, b) => b.fileCount - a.fileCount || a.name.localeCompare(b.name)),
    topLevelDirs: [...dirs].sort(), notableFiles: notable.sort(), entryPointGuesses: entryPoints.sort(),
    totalFilesScanned: input.relativePaths.length, truncated: input.truncated,
  };
  if (input.agentDocExcerpt?.trim()) context.agentDocExcerpt = input.agentDocExcerpt;
  return context;
}
