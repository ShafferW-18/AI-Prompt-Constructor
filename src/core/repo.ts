/**
 * Workspace context.
 *
 * The core defines this type; the host fills it. Collection needs editor APIs
 * and therefore lives in `src/extension/repoContext.ts` — keeping the shape
 * here is what lets the engine consume grounding without importing `vscode`
 * (Constitution Principle I).
 *
 * This is the capability that justifies an editor extension over a browser tab:
 * SC-004 requires that at least 90% of paths cited in a compiled prompt
 * actually exist.
 */

export interface LanguageCount {
  name: string;
  fileCount: number;
}

export interface RepoContext {
  rootName: string;
  /** Sorted by fileCount descending. */
  languages: LanguageCount[];
  /** Excludes VCS and dependency directories. */
  topLevelDirs: string[];
  /** README, AGENTS.md, CLAUDE.md, manifests, CI config. */
  notableFiles: string[];
  /** Short excerpt of an agent-instruction file, when one exists. */
  agentDocExcerpt?: string;
  entryPointGuesses: string[];
  totalFilesScanned: number;
  /** True when the configured file limit was reached. */
  truncated: boolean;
}

/**
 * Paths that describe a toolchain rather than a project.
 *
 * Data, and therefore here rather than in the adapter: only the *call* that uses
 * it needs the editor, and the list is what a reader has to be able to audit.
 */
export const EXCLUDED_PATHS: readonly string[] = [
  '**/node_modules/**',
  '**/.git/**',
  '**/dist/**',
  '**/out/**',
  '**/build/**',
  '**/target/**',
  '**/vendor/**',
  '**/.venv/**',
  '**/venv/**',
  '**/__pycache__/**',
  '**/coverage/**',
  '**/.next/**',
  '**/.nuxt/**',
  '**/.gradle/**',
  '**/*.min.js',
  // Agent worktrees are checkouts of the *same* repository, so every file in them
  // is counted twice or more. On this repository they were 506 of 644 files after
  // the fix above, inflating the TypeScript count from 52 to 236 and adding a
  // `.claude` directory to what is presented as project structure. Duplicates are
  // a subtler wrong answer than dependencies but the same kind of wrong answer.
  '**/.claude/worktrees/**',
];

/**
 * The exclusion list as one glob.
 *
 * **The braces are load-bearing**, and this function exists because they were
 * once missing. A file search takes a *single* glob; alternatives within a glob
 * are written `{a,b}`. Joined with commas and nothing else, the list becomes one
 * literal pattern containing commas — which matches no path at all, so every
 * exclusion silently does nothing.
 *
 * The consequence was not subtle. A scan walked `node_modules`, spent its whole
 * file budget on dependencies, and reported the toolchain's languages as the
 * project's: on this repository, 2,043 JavaScript and 1,072 TypeScript files
 * against the 2 and 52 actually present — the answer inverted, and handed to the
 * model as fact. `RepoContext.topLevelDirs` promises to exclude dependency
 * directories, and it was listing `node_modules`.
 *
 * Worth knowing: supplying an explicit exclusion *replaces* the editor's own
 * `files.exclude` and `search.exclude` rather than adding to them, so this list
 * is the only thing between a scan and every vendored file on disk.
 */
export function scanExcludeGlob(patterns: readonly string[] = EXCLUDED_PATHS): string {
  if (patterns.length === 0) return '';
  // A single alternative needs no braces, and wrapping it would still be valid;
  // returned bare so the common case reads as the pattern it is.
  if (patterns.length === 1) return patterns[0];
  return `{${patterns.join(',')}}`;
}

function bullets(items: readonly string[]): string {
  return items.map((i) => `- ${i}`).join('\n');
}

/**
 * Render a RepoContext into the plain-text block handed to the model.
 *
 * Returns an empty string when there is nothing useful to say, so callers can
 * append unconditionally. FR-020: with no workspace, the prompt must omit
 * workspace claims rather than invent them.
 */
export function formatRepoContext(ctx: RepoContext | undefined): string {
  if (!ctx) {
    return '';
  }

  const hasAnything =
    ctx.languages.length > 0 ||
    ctx.topLevelDirs.length > 0 ||
    ctx.notableFiles.length > 0 ||
    ctx.entryPointGuesses.length > 0;

  if (!hasAnything) {
    return '';
  }

  const parts: string[] = [`Workspace root: ${ctx.rootName}`];

  if (ctx.languages.length > 0) {
    const langs = ctx.languages.map((l) => `${l.name} (${l.fileCount} files)`).join(', ');
    parts.push(`Languages present: ${langs}`);
  }
  if (ctx.topLevelDirs.length > 0) {
    parts.push(`Top-level directories:\n${bullets(ctx.topLevelDirs)}`);
  }
  if (ctx.notableFiles.length > 0) {
    parts.push(`Notable files:\n${bullets(ctx.notableFiles)}`);
  }
  if (ctx.entryPointGuesses.length > 0) {
    parts.push(`Probable entry points:\n${bullets(ctx.entryPointGuesses)}`);
  }
  if (ctx.agentDocExcerpt && ctx.agentDocExcerpt.trim() !== '') {
    parts.push(`Existing agent instructions (excerpt):\n${ctx.agentDocExcerpt.trim()}`);
  }

  // Stating truncation matters: a partial picture presented as complete invites
  // the target model to conclude that unlisted things do not exist.
  parts.push(
    ctx.truncated
      ? `NOTE: this scan was truncated at ${ctx.totalFilesScanned} files and is incomplete. ` +
          'Paths listed above are real, but absence from this list does not mean a file does not exist.'
      : `Scanned ${ctx.totalFilesScanned} files; this listing is complete for the scanned scope.`,
  );

  return parts.join('\n\n');
}
