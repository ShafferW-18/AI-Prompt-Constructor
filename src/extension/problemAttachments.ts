import * as vscode from 'vscode';
import { diagnosticsCapture } from '../core/diagnosticAttachments.js';
import type { DiagnosticRecord } from '../core/diagnosticAttachments.js';
import type { DiagnosticsAttachmentCapture } from '../core/contextAttachments.js';
import { AttachmentError } from '../core/contextAttachments.js';

function displayPath(uri: vscode.Uri): string {
  const folder = vscode.workspace.getWorkspaceFolder(uri);
  if (!folder) return uri.toString();
  const relative = vscode.workspace.asRelativePath(uri, false).replace(/\\/g, '/');
  return (vscode.workspace.workspaceFolders?.length ?? 0) > 1 ? `${folder.name}/${relative}` : relative;
}

function severity(value: vscode.DiagnosticSeverity): 'error' | 'warning' | undefined {
  if (value === vscode.DiagnosticSeverity.Error) return 'error';
  if (value === vscode.DiagnosticSeverity.Warning) return 'warning';
  return undefined;
}

function records(entries: ReadonlyArray<[vscode.Uri, readonly vscode.Diagnostic[]]>): DiagnosticRecord[] {
  const out: DiagnosticRecord[] = [];
  for (const [uri, diagnostics] of entries) {
    for (const diagnostic of diagnostics) {
      const level = severity(diagnostic.severity);
      if (!level) continue;
      const rawCode = typeof diagnostic.code === 'object' ? diagnostic.code.value : diagnostic.code;
      out.push({
        uri: uri.toString(), displayPath: displayPath(uri),
        range: {
          start: { line: diagnostic.range.start.line, character: diagnostic.range.start.character },
          end: { line: diagnostic.range.end.line, character: diagnostic.range.end.character },
        },
        severity: level, message: diagnostic.message,
        ...(diagnostic.source ? { source: diagnostic.source } : {}),
        ...(rawCode !== undefined ? { code: rawCode } : {}),
      });
    }
  }
  return out;
}

export async function captureProblems(
  lastEditor: vscode.TextEditor | undefined,
): Promise<DiagnosticsAttachmentCapture | undefined> {
  const choice = await vscode.window.showQuickPick(
    [
      { label: 'Current file', scope: 'current-file' as const },
      { label: 'Workspace', scope: 'workspace' as const },
    ],
    { title: 'Attach diagnostics', placeHolder: 'Choose Problems scope' },
  );
  if (!choice) return undefined;
  if (choice.scope === 'current-file') {
    const editor = vscode.window.activeTextEditor ?? lastEditor;
    if (!editor) throw new AttachmentError('Open a text editor before attaching current-file diagnostics.');
    const uri = editor.document.uri;
    return diagnosticsCapture({
      id: `diagnostics:current-file:${uri.toString()}`, scope: 'current-file',
      displayPath: displayPath(uri), sourceUri: uri.toString(),
      records: records([[uri, vscode.languages.getDiagnostics(uri)]]),
    });
  }
  const workspaceEntries = vscode.languages.getDiagnostics().filter(([uri]) => vscode.workspace.getWorkspaceFolder(uri) !== undefined);
  return diagnosticsCapture({
    id: 'diagnostics:workspace', scope: 'workspace', displayPath: 'Workspace',
    records: records(workspaceEntries),
  });
}

export function refreshProblems(attachment: {
  id: string;
  scope: 'current-file' | 'workspace';
  sourceUri?: string | undefined;
}): DiagnosticsAttachmentCapture {
  if (attachment.scope === 'current-file') {
    if (!attachment.sourceUri) throw new AttachmentError('The diagnostic source file is unavailable.');
    const uri = vscode.Uri.parse(attachment.sourceUri);
    return diagnosticsCapture({
      id: attachment.id, scope: 'current-file', displayPath: displayPath(uri), sourceUri: attachment.sourceUri,
      records: records([[uri, vscode.languages.getDiagnostics(uri)]]),
    });
  }
  return diagnosticsCapture({
    id: attachment.id, scope: 'workspace', displayPath: 'Workspace',
    records: records(vscode.languages.getDiagnostics().filter(([uri]) => vscode.workspace.getWorkspaceFolder(uri) !== undefined)),
  });
}
