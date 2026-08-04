import type { GitDiffAttachmentCapture } from './contextAttachments.js';
import { AttachmentError } from './contextAttachments.js';

export interface GitDiffInput {
  repositoryUri: string;
  repositoryLabel: string;
  scope: 'staged' | 'unstaged';
  patch: string;
  headCommit?: string | undefined;
  changedFileCount: number;
}

export function gitDiffCapture(input: GitDiffInput): GitDiffAttachmentCapture {
  if (input.patch.trim() === '' || input.changedFileCount < 1) {
    throw new AttachmentError(`No ${input.scope} changes are available.`);
  }
  return {
    id: `git-diff:${input.repositoryUri}:${input.scope}`,
    kind: 'git-diff',
    displayPath: input.repositoryLabel,
    content: input.patch,
    repositoryUri: input.repositoryUri,
    repositoryLabel: input.repositoryLabel,
    scope: input.scope,
    ...(input.headCommit ? { headCommit: input.headCommit } : {}),
    changedFileCount: input.changedFileCount,
  };
}
