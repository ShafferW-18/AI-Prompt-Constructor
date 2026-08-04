import type { DiagnosticsAttachmentCapture } from './contextAttachments.js';
import { AttachmentError } from './contextAttachments.js';

export type AttachedDiagnosticSeverity = 'error' | 'warning';
export interface DiagnosticRecord {
  uri: string;
  displayPath: string;
  range: { start: { line: number; character: number }; end: { line: number; character: number } };
  severity: AttachedDiagnosticSeverity;
  message: string;
  source?: string | undefined;
  code?: string | number | undefined;
}
export const DIAGNOSTIC_RECORD_LIMIT = 200;

function compare(a: DiagnosticRecord, b: DiagnosticRecord): number {
  return a.displayPath.localeCompare(b.displayPath) || a.range.start.line - b.range.start.line ||
    a.range.start.character - b.range.start.character || a.severity.localeCompare(b.severity) ||
    (a.source ?? '').localeCompare(b.source ?? '') || String(a.code ?? '').localeCompare(String(b.code ?? '')) ||
    a.message.localeCompare(b.message);
}

function format(record: DiagnosticRecord): string {
  const start = `${record.range.start.line + 1}:${record.range.start.character + 1}`;
  const end = `${record.range.end.line + 1}:${record.range.end.character + 1}`;
  const identity = [record.source, record.code].filter((value) => value !== undefined && value !== '').join(' ');
  return `${record.severity.toUpperCase()} ${record.displayPath}:${start}-${end}${identity ? ` [${identity}]` : ''}\n${record.message}`;
}

export function diagnosticsCapture(input: {
  id: string;
  scope: 'current-file' | 'workspace';
  displayPath: string;
  sourceUri?: string | undefined;
  records: readonly DiagnosticRecord[];
}): DiagnosticsAttachmentCapture {
  const sorted = [...input.records].sort(compare);
  if (sorted.length === 0) throw new AttachmentError('No errors or warnings are available in that scope.');
  const included = sorted.slice(0, DIAGNOSTIC_RECORD_LIMIT);
  const omitted = sorted.length - included.length;
  const header = `Included ${included.length} of ${sorted.length} errors and warnings.${omitted ? ` ${omitted} omitted by the record limit.` : ''}`;
  return {
    id: input.id,
    kind: 'diagnostics',
    displayPath: input.displayPath,
    content: `${header}\n\n${included.map(format).join('\n\n')}`,
    scope: input.scope,
    ...(input.sourceUri ? { sourceUri: input.sourceUri } : {}),
    includedCount: included.length,
    availableCount: sorted.length,
    omittedCount: omitted,
  };
}
