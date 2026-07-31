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
