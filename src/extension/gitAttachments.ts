import * as vscode from 'vscode';
import { gitDiffCapture } from '../core/gitDiffAttachments.js';
import type { GitDiffAttachmentCapture } from '../core/contextAttachments.js';
import { AttachmentError } from '../core/contextAttachments.js';

interface GitChange { readonly uri: vscode.Uri }
interface GitRepository {
  readonly rootUri: vscode.Uri;
  readonly state: {
    readonly HEAD?: { readonly commit?: string };
    readonly indexChanges: readonly GitChange[];
    readonly workingTreeChanges: readonly GitChange[];
    readonly mergeChanges: readonly GitChange[];
    readonly onDidChange: vscode.Event<void>;
  };
  diff(cached?: boolean): Promise<string>;
}
interface GitApi {
  readonly repositories: readonly GitRepository[];
  readonly onDidOpenRepository: vscode.Event<GitRepository>;
}
interface GitExtension { readonly enabled: boolean; getAPI(version: 1): GitApi }

export interface GitAttachmentSource {
  repositoryUri: string;
  repositoryLabel: string;
  scope: 'staged' | 'unstaged';
  patch: string;
  headCommit?: string | undefined;
  changedFileCount: number;
}

async function api(): Promise<GitApi> {
  const extension = vscode.extensions.getExtension<GitExtension>('vscode.git');
  const exports = extension ? await extension.activate() : undefined;
  if (!exports?.enabled) throw new AttachmentError('VS Code Git support is unavailable or disabled.');
  return exports.getAPI(1);
}

function label(repository: GitRepository): string {
  const folder = vscode.workspace.getWorkspaceFolder(repository.rootUri);
  return folder?.name ?? repository.rootUri.path.split('/').filter(Boolean).at(-1) ?? repository.rootUri.toString();
}

async function chooseRepository(repositories: readonly GitRepository[]): Promise<GitRepository | undefined> {
  if (repositories.length === 0) throw new AttachmentError('No Git repository is open.');
  if (repositories.length === 1) return repositories[0];
  const picked = await vscode.window.showQuickPick(
    repositories.map((repository) => ({ label: label(repository), description: repository.rootUri.fsPath, repository })),
    { title: 'Attach Git diff', placeHolder: 'Choose a repository' },
  );
  return picked?.repository;
}

export async function captureGitDiff(): Promise<GitDiffAttachmentCapture[] | undefined> {
  const git = await api();
  const repository = await chooseRepository(git.repositories);
  if (!repository) return undefined;
  const mode = await vscode.window.showQuickPick(
    [
      { label: 'Staged changes', value: ['staged'] as const, description: `${repository.state.indexChanges.length + repository.state.mergeChanges.length} changed files` },
      { label: 'Unstaged changes', value: ['unstaged'] as const, description: `${repository.state.workingTreeChanges.length + repository.state.mergeChanges.length} changed files; untracked files are excluded` },
      { label: 'Both', value: ['staged', 'unstaged'] as const, description: 'Capture as two separate attachments; untracked files are excluded' },
    ],
    { title: 'Attach Git diff', placeHolder: 'Choose which local changes to capture' },
  );
  if (!mode) return undefined;

  const out: GitDiffAttachmentCapture[] = [];
  for (const scope of mode.value) {
    const staged = scope === 'staged';
    out.push(gitDiffCapture({
      repositoryUri: repository.rootUri.toString(),
      repositoryLabel: label(repository),
      scope,
      patch: await repository.diff(staged),
      headCommit: repository.state.HEAD?.commit,
      changedFileCount: (staged ? repository.state.indexChanges.length : repository.state.workingTreeChanges.length) + repository.state.mergeChanges.length,
    }));
  }
  return out;
}

export async function refreshGitDiff(source: {
  repositoryUri: string;
  scope: 'staged' | 'unstaged';
}): Promise<GitDiffAttachmentCapture> {
  const git = await api();
  const repository = git.repositories.find((candidate) => candidate.rootUri.toString() === source.repositoryUri);
  if (!repository) throw new AttachmentError('That Git repository is no longer open.');
  const staged = source.scope === 'staged';
  return gitDiffCapture({
    repositoryUri: source.repositoryUri,
    repositoryLabel: label(repository),
    scope: source.scope,
    patch: await repository.diff(staged),
    headCommit: repository.state.HEAD?.commit,
    changedFileCount: (staged ? repository.state.indexChanges.length : repository.state.workingTreeChanges.length) + repository.state.mergeChanges.length,
  });
}

export async function subscribeToGitChanges(
  callback: (repositoryUri: string) => void,
): Promise<vscode.Disposable> {
  const git = await api();
  const subscriptions: vscode.Disposable[] = [];
  const subscribe = (repository: GitRepository): void => {
    subscriptions.push(repository.state.onDidChange(() => callback(repository.rootUri.toString())));
  };
  git.repositories.forEach(subscribe);
  subscriptions.push(git.onDidOpenRepository(subscribe));
  return new vscode.Disposable(() => subscriptions.forEach((subscription) => subscription.dispose()));
}
