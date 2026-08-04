export type ContextAttachmentKind =
  | 'selection'
  | 'current-file'
  | 'file'
  | 'git-diff'
  | 'diagnostics';
export type TextAttachmentKind = 'selection' | 'current-file' | 'file';

export interface TextPosition {
  line: number;
  character: number;
}

export interface TextRange {
  start: TextPosition;
  end: TextPosition;
}

interface AttachmentBase {
  id: string;
  kind: ContextAttachmentKind;
  displayPath: string;
  content: string;
  characterCount: number;
  utf8ByteCount: number;
  stale: boolean;
}

export interface TextAttachment extends AttachmentBase {
  kind: TextAttachmentKind;
  sourceUri: string;
  languageId: string;
  documentVersion: number;
  range?: TextRange | undefined;
}

export interface GitDiffAttachment extends AttachmentBase {
  kind: 'git-diff';
  repositoryUri: string;
  repositoryLabel: string;
  scope: 'staged' | 'unstaged';
  headCommit?: string | undefined;
  changedFileCount: number;
}

export interface DiagnosticsAttachment extends AttachmentBase {
  kind: 'diagnostics';
  scope: 'current-file' | 'workspace';
  sourceUri?: string | undefined;
  includedCount: number;
  availableCount: number;
  omittedCount: number;
}

export type ContextAttachment = TextAttachment | GitDiffAttachment | DiagnosticsAttachment;
export type TextAttachmentCapture = Omit<TextAttachment, 'characterCount' | 'utf8ByteCount' | 'stale'>;
export type GitDiffAttachmentCapture = Omit<GitDiffAttachment, 'characterCount' | 'utf8ByteCount' | 'stale'>;
export type DiagnosticsAttachmentCapture = Omit<DiagnosticsAttachment, 'characterCount' | 'utf8ByteCount' | 'stale'>;
export type AttachmentCapture =
  | TextAttachmentCapture
  | GitDiffAttachmentCapture
  | DiagnosticsAttachmentCapture;
type PublicSummary<T> = T extends unknown
  ? Omit<T, 'content' | 'sourceUri' | 'documentVersion' | 'repositoryUri'>
  : never;
export type AttachmentSummary = PublicSummary<ContextAttachment>;

export const SELECTION_MAX_CHARACTERS = 8_000;
export const SELECTION_MAX_BYTES = 32_000;
export const ATTACHMENT_MAX_CHARACTERS = 32_000;
export const ATTACHMENT_MAX_BYTES = 128_000;

export class AttachmentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AttachmentError';
  }
}

export function isTextAttachment(attachment: ContextAttachment): attachment is TextAttachment {
  return attachment.kind === 'selection' || attachment.kind === 'current-file' || attachment.kind === 'file';
}

export function textSize(content: string): { characterCount: number; utf8ByteCount: number } {
  return { characterCount: Array.from(content).length, utf8ByteCount: Buffer.byteLength(content, 'utf8') };
}

function assertPosition(value: TextPosition, field: string): void {
  if (!Number.isInteger(value.line) || value.line < 0 || !Number.isInteger(value.character) || value.character < 0) {
    throw new AttachmentError(`${field} must contain non-negative line and character values.`);
  }
}

function sizeError(label: string, size: { characterCount: number; utf8ByteCount: number }, maxCharacters: number, maxBytes: number): AttachmentError {
  return new AttachmentError(
    `${label} is ${size.characterCount.toLocaleString('en-US')} characters / ` +
      `${size.utf8ByteCount.toLocaleString('en-US')} UTF-8 bytes. The limit is ` +
      `${maxCharacters.toLocaleString('en-US')} characters / ${maxBytes.toLocaleString('en-US')} bytes. ` +
      'Attach a smaller, relevant subset instead.',
  );
}

export function createAttachment(capture: AttachmentCapture, existing: readonly ContextAttachment[] = []): ContextAttachment {
  if (!['selection', 'current-file', 'file', 'git-diff', 'diagnostics'].includes(capture.kind)) {
    throw new AttachmentError('Attachment kind is not supported.');
  }
  if (capture.id === '' || capture.displayPath === '') throw new AttachmentError('Attachment metadata is incomplete.');
  if (isTextCapture(capture)) {
    if (capture.sourceUri === '' || capture.languageId === '' || !Number.isInteger(capture.documentVersion) || capture.documentVersion < 0) {
      throw new AttachmentError('Attachment source metadata is incomplete.');
    }
    if (capture.kind === 'selection' && !capture.range) throw new AttachmentError('A selection attachment needs a source range.');
    if (capture.range) {
      assertPosition(capture.range.start, 'range.start');
      assertPosition(capture.range.end, 'range.end');
    }
  }
  if (capture.kind === 'git-diff' && capture.changedFileCount < 1) {
    throw new AttachmentError('The Git diff contains no changed files.');
  }
  if (capture.kind === 'diagnostics' && capture.includedCount < 1) {
    throw new AttachmentError('No errors or warnings are available in that scope.');
  }

  const size = textSize(capture.content);
  const selection = capture.kind === 'selection';
  const maxCharacters = selection ? SELECTION_MAX_CHARACTERS : ATTACHMENT_MAX_CHARACTERS;
  const maxBytes = selection ? SELECTION_MAX_BYTES : ATTACHMENT_MAX_BYTES;
  if (size.characterCount > maxCharacters || size.utf8ByteCount > maxBytes) {
    const label = capture.kind === 'git-diff' ? 'This Git diff' : capture.kind === 'diagnostics' ? 'These diagnostics' : selection ? 'This selection' : 'This file';
    throw sizeError(label, size, maxCharacters, maxBytes);
  }

  const aggregate = existing.filter((a) => a.id !== capture.id).reduce(
    (total, a) => ({ characterCount: total.characterCount + a.characterCount, utf8ByteCount: total.utf8ByteCount + a.utf8ByteCount }),
    size,
  );
  if (aggregate.characterCount > ATTACHMENT_MAX_CHARACTERS || aggregate.utf8ByteCount > ATTACHMENT_MAX_BYTES) {
    throw sizeError('These attachments together', aggregate, ATTACHMENT_MAX_CHARACTERS, ATTACHMENT_MAX_BYTES);
  }
  return { ...capture, ...size, stale: false } as ContextAttachment;
}

function isTextCapture(capture: AttachmentCapture): capture is TextAttachmentCapture {
  return capture.kind === 'selection' || capture.kind === 'current-file' || capture.kind === 'file';
}

export function replaceAttachment(attachments: readonly ContextAttachment[], attachment: ContextAttachment): ContextAttachment[] {
  return [...attachments.filter((candidate) => candidate.id !== attachment.id), attachment];
}

export function createAttachmentBatch(captures: readonly AttachmentCapture[], existing: readonly ContextAttachment[] = []): ContextAttachment[] {
  let next = [...existing];
  for (const capture of captures) next = replaceAttachment(next, createAttachment(capture, next));
  return next;
}

export function attachmentSummary(attachment: ContextAttachment): AttachmentSummary {
  const {
    content: _content,
    sourceUri: _sourceUri,
    documentVersion: _documentVersion,
    repositoryUri: _repositoryUri,
    ...summary
  } = attachment as ContextAttachment & {
    sourceUri?: string;
    documentVersion?: number;
    repositoryUri?: string;
  };
  return summary as AttachmentSummary;
}

export function attachmentFingerprint(attachments: readonly ContextAttachment[]): string {
  if (attachments.length === 0) return '';
  return JSON.stringify(attachments.map(({ stale: _stale, characterCount: _chars, utf8ByteCount: _bytes, ...stable }) => stable));
}

export function formatAttachments(attachments: readonly ContextAttachment[]): string {
  if (attachments.length === 0) return '';
  return JSON.stringify(attachments.map((attachment) => {
    const base = { kind: attachment.kind, source: attachment.displayPath, content: attachment.content };
    if (isTextAttachment(attachment)) {
      return { ...base, languageId: attachment.languageId, ...(attachment.range ? { range: attachment.range } : {}) };
    }
    if (attachment.kind === 'git-diff') {
      return { ...base, scope: attachment.scope, changedFileCount: attachment.changedFileCount };
    }
    return { ...base, scope: attachment.scope, includedCount: attachment.includedCount, availableCount: attachment.availableCount, omittedCount: attachment.omittedCount };
  }), null, 2);
}
