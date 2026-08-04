import * as vscode from 'vscode';
import { scanExcludeGlob } from '../core/repo.js';
import type { RepoContext } from '../core/repo.js';
import { groundingEnabled, groundingMaxFiles } from './config.js';
import { AGENT_DOCS, AGENT_DOC_EXCERPT_CHARS, summarizeRepository } from '../core/repoSummary.js';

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

  const excerpt = await readAgentDoc(folder.uri);
  return summarizeRepository({ rootName: folder.name, relativePaths: relative, truncated, agentDocExcerpt: excerpt });
}
