export type ContextAttachmentKind = 'selection' | 'current-file' | 'file';

export interface TextPosition {
  line: number;
  character: number;
}

export interface TextRange {
  start: TextPosition;
  end: TextPosition;
}

export interface ContextAttachment {
  id: string;
  kind: ContextAttachmentKind;
  sourceUri: string;
  displayPath: string;
  languageId: string;
  content: string;
  documentVersion: number;
  range?: TextRange | undefined;
  characterCount: number;
  utf8ByteCount: number;
  stale: boolean;
}

export type AttachmentCapture = Omit<
  ContextAttachment,
  'characterCount' | 'utf8ByteCount' | 'stale'
>;

export type AttachmentSummary = Omit<ContextAttachment, 'content' | 'sourceUri' | 'documentVersion'>;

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

export function textSize(content: string): { characterCount: number; utf8ByteCount: number } {
  return {
    characterCount: Array.from(content).length,
    utf8ByteCount: Buffer.byteLength(content, 'utf8'),
  };
}

function assertPosition(value: TextPosition, field: string): void {
  if (
    !Number.isInteger(value.line) ||
    value.line < 0 ||
    !Number.isInteger(value.character) ||
    value.character < 0
  ) {
    throw new AttachmentError(`${field} must contain non-negative line and character values.`);
  }
}

function sizeError(
  label: string,
  size: { characterCount: number; utf8ByteCount: number },
  maxCharacters: number,
  maxBytes: number,
): AttachmentError {
  return new AttachmentError(
    `${label} is ${size.characterCount.toLocaleString('en-US')} characters / ` +
      `${size.utf8ByteCount.toLocaleString('en-US')} UTF-8 bytes. The limit is ` +
      `${maxCharacters.toLocaleString('en-US')} characters / ${maxBytes.toLocaleString('en-US')} bytes. ` +
      'Select a smaller, relevant section instead.',
  );
}

export function createAttachment(
  capture: AttachmentCapture,
  existing: readonly ContextAttachment[] = [],
): ContextAttachment {
  if (capture.kind !== 'selection' && capture.kind !== 'current-file' && capture.kind !== 'file') {
    throw new AttachmentError('Attachment kind is not supported.');
  }
  if (capture.id === '' || capture.sourceUri === '' || capture.displayPath === '' || capture.languageId === '') {
    throw new AttachmentError('Attachment source metadata is incomplete.');
  }
  if (!Number.isInteger(capture.documentVersion) || capture.documentVersion < 0) {
    throw new AttachmentError('Attachment document version is invalid.');
  }
  if (capture.kind === 'selection' && !capture.range) {
    throw new AttachmentError('A selection attachment needs a source range.');
  }
  if (capture.range) {
    assertPosition(capture.range.start, 'range.start');
    assertPosition(capture.range.end, 'range.end');
  }

  const size = textSize(capture.content);
  const maxCharacters =
    capture.kind === 'selection' ? SELECTION_MAX_CHARACTERS : ATTACHMENT_MAX_CHARACTERS;
  const maxBytes = capture.kind === 'selection' ? SELECTION_MAX_BYTES : ATTACHMENT_MAX_BYTES;
  if (size.characterCount > maxCharacters || size.utf8ByteCount > maxBytes) {
    throw sizeError(
      capture.kind === 'selection' ? 'This selection' : 'This file',
      size,
      maxCharacters,
      maxBytes,
    );
  }

  const others = existing.filter((attachment) => attachment.id !== capture.id);
  const aggregate = others.reduce(
    (total, attachment) => ({
      characterCount: total.characterCount + attachment.characterCount,
      utf8ByteCount: total.utf8ByteCount + attachment.utf8ByteCount,
    }),
    size,
  );
  if (
    aggregate.characterCount > ATTACHMENT_MAX_CHARACTERS ||
    aggregate.utf8ByteCount > ATTACHMENT_MAX_BYTES
  ) {
    throw sizeError(
      'These attachments together',
      aggregate,
      ATTACHMENT_MAX_CHARACTERS,
      ATTACHMENT_MAX_BYTES,
    );
  }

  return { ...capture, ...size, stale: false };
}

export function replaceAttachment(
  attachments: readonly ContextAttachment[],
  attachment: ContextAttachment,
): ContextAttachment[] {
  return [...attachments.filter((candidate) => candidate.id !== attachment.id), attachment];
}

/** Validate a whole picker result before changing state; failure leaves all existing entries intact. */
export function createAttachmentBatch(
  captures: readonly AttachmentCapture[],
  existing: readonly ContextAttachment[] = [],
): ContextAttachment[] {
  let next = [...existing];
  for (const capture of captures) {
    const attachment = createAttachment(capture, next);
    next = replaceAttachment(next, attachment);
  }
  return next;
}

export function attachmentSummary(attachment: ContextAttachment): AttachmentSummary {
  const { content: _content, sourceUri: _sourceUri, documentVersion: _version, ...summary } =
    attachment;
  return summary;
}

export function attachmentFingerprint(attachments: readonly ContextAttachment[]): string {
  if (attachments.length === 0) return '';
  return JSON.stringify(
    attachments.map(({ id, kind, sourceUri, displayPath, languageId, content, range }) => ({
      id,
      kind,
      sourceUri,
      displayPath,
      languageId,
      content,
      range,
    })),
  );
}

export function formatAttachments(attachments: readonly ContextAttachment[]): string {
  if (attachments.length === 0) return '';
  const data = attachments.map(({ kind, displayPath, languageId, range, content }) => ({
    kind,
    source: displayPath,
    languageId,
    ...(range ? { range } : {}),
    content,
  }));
  return JSON.stringify(data, null, 2);
}
