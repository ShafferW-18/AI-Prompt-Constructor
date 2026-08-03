/**
 * Rendered markdown → a block model the webview can turn into DOM.
 *
 * ## Why this exists at all
 *
 * The compiled prompt is the product of this tool and was previously shown as raw
 * source in a monospace block. FR-015 asks for visible structure instead.
 *
 * ## Why it parses our own output rather than the specification
 *
 * Copy must yield exactly what the renderer produced (FR-016). Deriving the
 * display and the clipboard content from one string makes them incapable of
 * disagreeing. Building a display model straight from the `PromptSpec` would mean
 * two renderers with the dialect branch duplicated in both, free to drift.
 *
 * ## Why there is no markdown dependency
 *
 * The vocabulary is closed, because we emit it: `#`/`##`/`###` headings, `- `
 * bullets, `1. ` numbered items, `**strong**`, `---` rules, backtick code spans,
 * and plain lines. A parser for that is smaller than the configuration a general
 * library would need, and — decisively — the test environment has no DOM, so this
 * is the only layer where the logic can be verified at all.
 *
 * ## Why it is safe (FR-017, Principle V)
 *
 * Nothing in this model can express markup. Every `text` field is literal text
 * destined for `textContent`, so a `<context>` delimiter emitted by the anthropic
 * dialect arrives as the nine characters it is, and a model that writes
 * `<img src="...">` into a field produces text rather than a network request.
 * There is no escaping step to get wrong because there is no HTML parsing.
 *
 * ## Known limitation, stated rather than hidden
 *
 * The parser is line-oriented and cannot distinguish a `#` that `render.ts`
 * emitted from a `#` a model wrote inside a field value: a role of `# Boss`
 * displays as a heading. The consequence is cosmetic only — never a security
 * issue, because all text is inert, and never a fidelity issue, because Copy uses
 * the source string. Escaping model text at render time would fix the cosmetics
 * and breach SC-011.
 */

import type { RenderedParts } from './render.js';

/** An inline run of text. `text` is always literal, never markup. */
export type InlineSpan =
  | { kind: 'text'; text: string }
  | { kind: 'strong'; text: string }
  | { kind: 'code'; text: string };

/**
 * A block-level element.
 *
 * Heading levels stop at 3 because `render.ts` emits no deeper. A runtime clamp
 * keeps a stray `####` in model-authored text harmless, and `display.test.ts`
 * asserts the renderer never emits one — so a future renderer change fails the
 * build instead of degrading silently.
 */
export type DisplayBlock =
  | { kind: 'heading'; level: 1 | 2 | 3; spans: InlineSpan[] }
  | { kind: 'paragraph'; spans: InlineSpan[] }
  | { kind: 'bullets'; items: InlineSpan[][] }
  | { kind: 'numbered'; items: InlineSpan[][] }
  | { kind: 'rule' };

/**
 * A prompt split into what you paste and what is addressed to you.
 *
 * Two arrays rather than one with a boundary marker, because FR-018 requires the
 * separation to be unmistakable and a marker inside a flat list makes honouring
 * that the webview's job.
 */
export interface DisplayDocument {
  body: DisplayBlock[];
  /** Empty when the specification has no notes. */
  notes: DisplayBlock[];
}

const HEADING = /^(#{1,6})\s+(.*)$/;
const BULLET = /^[-*]\s+(.*)$/;
const NUMBERED = /^\d+\.\s+(.*)$/;
const RULE = /^(?:-{3,}|\*{3,}|_{3,})$/;
/** `**strong**` or a backtick code span. Non-greedy so the nearest close wins. */
const INLINE = /\*\*([^*]+)\*\*|`([^`]+)`/g;

/**
 * Split a line into inline spans.
 *
 * Unmatched delimiters stay literal: `**oops` is the five characters, not an
 * unterminated emphasis. That matters because the text is model-authored and a
 * stray asterisk must not swallow the rest of a directive.
 */
export function parseInlineSpans(text: string): InlineSpan[] {
  if (text === '') return [];

  const spans: InlineSpan[] = [];
  let cursor = 0;
  INLINE.lastIndex = 0;

  for (let match = INLINE.exec(text); match !== null; match = INLINE.exec(text)) {
    if (match.index > cursor) {
      spans.push({ kind: 'text', text: text.slice(cursor, match.index) });
    }
    if (match[1] !== undefined) {
      spans.push({ kind: 'strong', text: match[1] });
    } else if (match[2] !== undefined) {
      spans.push({ kind: 'code', text: match[2] });
    }
    cursor = INLINE.lastIndex;
  }

  if (cursor < text.length) {
    spans.push({ kind: 'text', text: text.slice(cursor) });
  }
  return spans;
}

function clampLevel(hashes: number): 1 | 2 | 3 {
  if (hashes <= 1) return 1;
  if (hashes === 2) return 2;
  return 3;
}

/**
 * Parse rendered markdown into blocks.
 *
 * Line-oriented, and deliberately so: it keeps the implementation short enough to
 * hold in one's head, and the input is always output we generated.
 */
export function parseDisplayBlocks(markdown: string): DisplayBlock[] {
  const blocks: DisplayBlock[] = [];
  let paragraph: string[] = [];
  let list: { kind: 'bullets' | 'numbered'; items: string[] } | undefined;

  const flushParagraph = (): void => {
    if (paragraph.length === 0) return;
    blocks.push({ kind: 'paragraph', spans: parseInlineSpans(paragraph.join('\n')) });
    paragraph = [];
  };

  const flushList = (): void => {
    if (list === undefined) return;
    blocks.push({ kind: list.kind, items: list.items.map(parseInlineSpans) });
    list = undefined;
  };

  const flush = (): void => {
    flushParagraph();
    flushList();
  };

  for (const raw of markdown.split('\n')) {
    const line = raw.trimEnd();

    if (line.trim() === '') {
      flush();
      continue;
    }

    if (RULE.test(line.trim())) {
      flush();
      blocks.push({ kind: 'rule' });
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      flush();
      blocks.push({
        kind: 'heading',
        level: clampLevel(heading[1]?.length ?? 1),
        spans: parseInlineSpans(heading[2] ?? ''),
      });
      continue;
    }

    const bullet = BULLET.exec(line);
    if (bullet) {
      flushParagraph();
      if (list?.kind !== 'bullets') {
        flushList();
        list = { kind: 'bullets', items: [] };
      }
      list.items.push(bullet[1] ?? '');
      continue;
    }

    const numbered = NUMBERED.exec(line);
    if (numbered) {
      flushParagraph();
      if (list?.kind !== 'numbered') {
        flushList();
        list = { kind: 'numbered', items: [] };
      }
      list.items.push(numbered[1] ?? '');
      continue;
    }

    // Anything else is prose — including a literal `<context>` delimiter, which
    // must survive as text (FR-017).
    flushList();
    paragraph.push(line);
  }

  flush();
  return blocks;
}

/**
 * Parse a rendered prompt into its displayable halves.
 *
 * The notes part arrives with its `---` separator, which is dropped here: the
 * body and notes are now separate regions, so the rule would be a second,
 * redundant divider. Copy is unaffected — it uses the source string, which still
 * contains the separator, so the pasted artifact is byte-identical (FR-016).
 */
export function parseDisplayDocument(parts: RenderedParts): DisplayDocument {
  const notes = parts.notes === undefined ? [] : parseDisplayBlocks(parts.notes);
  if (notes[0]?.kind === 'rule') {
    notes.shift();
  }
  return { body: parseDisplayBlocks(parts.body), notes };
}

/**
 * All literal text in a block, in order.
 *
 * Exists for the round-trip test that proves parsing loses nothing, and is useful
 * to a future adapter that wants a plain-text projection.
 */
export function blockText(block: DisplayBlock): string {
  switch (block.kind) {
    case 'rule':
      return '';
    case 'heading':
    case 'paragraph':
      return block.spans.map((s) => s.text).join('');
    case 'bullets':
    case 'numbered':
      return block.items.map((item) => item.map((s) => s.text).join('')).join('\n');
  }
}
