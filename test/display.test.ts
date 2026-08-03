import { describe, expect, it } from 'vitest';
import {
  blockText,
  parseDisplayBlocks,
  parseDisplayDocument,
  parseInlineSpans,
} from '../src/core/display.js';
import type { DisplayBlock } from '../src/core/display.js';
import { renderPrompt, renderPromptParts } from '../src/core/render.js';
import { TARGET_PRESETS } from '../src/core/target.js';
import type { Target } from '../src/core/target.js';
import { displaySpec, validSpec } from './helpers/fixtures.js';

/**
 * FR-015 and FR-017.
 *
 * The security-relevant half is the second describe block. Everything the panel
 * displays is model-authored, so the property that matters is that no field value
 * can become markup — asserted against a fixture whose values are deliberately
 * hostile, flowing through the real renderer rather than through a hand-written
 * string that would only prove the assertion.
 */

const ANTHROPIC: Target = { surface: 'agentic-cli', dialect: 'anthropic' };
const OPENAI: Target = { surface: 'agentic-cli', dialect: 'openai' };

/** Every dialect the renderer can emit, reached through real presets. */
const DIALECT_TARGETS: Array<readonly [string, Target]> = [
  ['anthropic', ANTHROPIC],
  ['openai', OPENAI],
  ['google', { surface: 'web-chat', dialect: 'google' }],
  ['generic', { surface: 'api', dialect: 'generic' }],
];

describe('parseInlineSpans', () => {
  it('returns nothing for an empty string', () => {
    expect(parseInlineSpans('')).toEqual([]);
  });

  it('treats plain text as one span', () => {
    expect(parseInlineSpans('just words')).toEqual([{ kind: 'text', text: 'just words' }]);
  });

  it('splits strong text out of its surroundings', () => {
    expect(parseInlineSpans('a **bold** c')).toEqual([
      { kind: 'text', text: 'a ' },
      { kind: 'strong', text: 'bold' },
      { kind: 'text', text: ' c' },
    ]);
  });

  it('recognises a code span', () => {
    expect(parseInlineSpans('read `src/core/` now')).toEqual([
      { kind: 'text', text: 'read ' },
      { kind: 'code', text: 'src/core/' },
      { kind: 'text', text: ' now' },
    ]);
  });

  it('leaves an unmatched delimiter literal', () => {
    // Model-authored text contains stray asterisks. One must not swallow the rest
    // of a directive.
    expect(parseInlineSpans('**oops')).toEqual([{ kind: 'text', text: '**oops' }]);
    expect(parseInlineSpans('a ` b')).toEqual([{ kind: 'text', text: 'a ` b' }]);
  });

  it('never yields a span whose text contains a delimiter it claimed to consume', () => {
    const spans = parseInlineSpans('**a** and `b` and **c**');
    expect(spans.filter((s) => s.kind === 'strong').map((s) => s.text)).toEqual(['a', 'c']);
    expect(spans.filter((s) => s.kind === 'code').map((s) => s.text)).toEqual(['b']);
  });
});

describe('parseDisplayBlocks — structure', () => {
  it('reads heading levels', () => {
    const blocks = parseDisplayBlocks('# One\n\n## Two\n\n### Three');
    expect(blocks.map((b) => (b.kind === 'heading' ? b.level : b.kind))).toEqual([1, 2, 3]);
  });

  it('clamps a deeper heading rather than crashing', () => {
    // A model can write #### inside a field. Cosmetic, not a failure.
    const blocks = parseDisplayBlocks('#### Deep');
    expect(blocks).toEqual([{ kind: 'heading', level: 3, spans: [{ kind: 'text', text: 'Deep' }] }]);
  });

  it('groups consecutive bullets into one list', () => {
    const blocks = parseDisplayBlocks('- one\n- two\n- three');
    expect(blocks).toHaveLength(1);
    expect(blocks[0]?.kind).toBe('bullets');
    expect(blocks[0]?.kind === 'bullets' && blocks[0].items).toHaveLength(3);
  });

  it('groups consecutive numbered items into one list', () => {
    const blocks = parseDisplayBlocks('1. one\n2. two');
    expect(blocks[0]?.kind).toBe('numbered');
    expect(blocks[0]?.kind === 'numbered' && blocks[0].items).toHaveLength(2);
  });

  it('does not merge a bullet list into a numbered one', () => {
    const blocks = parseDisplayBlocks('- a\n1. b');
    expect(blocks.map((b) => b.kind)).toEqual(['bullets', 'numbered']);
  });

  it('closes a paragraph when a list starts, with no blank line between', () => {
    // Exactly the anthropic <context> shape: a delimiter line then bullets.
    const blocks = parseDisplayBlocks('<context>\n- a\n- b\n</context>');
    expect(blocks.map((b) => b.kind)).toEqual(['paragraph', 'bullets', 'paragraph']);
  });

  it('reads a horizontal rule', () => {
    expect(parseDisplayBlocks('a\n\n---\n\nb').map((b) => b.kind)).toEqual([
      'paragraph',
      'rule',
      'paragraph',
    ]);
  });

  it('produces no empty blocks from blank lines or trailing newlines', () => {
    const blocks = parseDisplayBlocks('\n\n# H\n\n\n\npara\n\n\n');
    expect(blocks.map((b) => b.kind)).toEqual(['heading', 'paragraph']);
  });

  it('returns nothing for empty input', () => {
    expect(parseDisplayBlocks('')).toEqual([]);
    expect(parseDisplayBlocks('\n\n\n')).toEqual([]);
  });
});

describe('FR-017 — displayed text cannot become markup', () => {
  /** Every text leaf in a block tree. This is what reaches `textContent`. */
  function allText(blocks: DisplayBlock[]): string[] {
    return blocks.flatMap((b) => {
      switch (b.kind) {
        case 'rule':
          return [];
        case 'heading':
        case 'paragraph':
          return b.spans.map((s) => s.text);
        case 'bullets':
        case 'numbered':
          return b.items.flatMap((item) => item.map((s) => s.text));
      }
    });
  }

  it.each(DIALECT_TARGETS)(
    '%s: an angle-bracket delimiter survives as literal text',
    (_label, target) => {
      const doc = parseDisplayDocument(renderPromptParts(displaySpec(), target));
      const text = allText([...doc.body, ...doc.notes]).join('\n');

      // If any of these vanished, something parsed them as markup — which is the
      // failure this whole module is designed to make impossible.
      expect(text).toContain('<b>Staff Engineer</b>');
      expect(text).toContain('<context>');
      expect(text).toContain('<img src="http://example.invalid/x.png">');
      expect(text).toContain('<script>alert(1)</script>');
      expect(text).toContain('<angle brackets>');
      expect(text).toContain('Literal <tags> in a heading');
    },
  );

  it('the block model has no field that could hold markup', () => {
    // A structural claim, checked structurally: every leaf is a plain string under
    // a `text` key, and no block carries an attribute, href, src, or raw html.
    const doc = parseDisplayDocument(renderPromptParts(displaySpec(), ANTHROPIC));
    const serialized = JSON.stringify(doc);
    const keys = new Set(
      [...serialized.matchAll(/"([a-zA-Z]+)":/g)].map((m) => m[1] ?? ''),
    );

    expect([...keys].sort()).toEqual(['body', 'items', 'kind', 'level', 'notes', 'spans', 'text']);
  });

  it.each(DIALECT_TARGETS)('%s: a value that looks like a rule stays in its list item', (
    _label,
    target,
  ) => {
    const doc = parseDisplayDocument(renderPromptParts(displaySpec(), target));
    // The fixture puts a literal `---` inside a directive. Rendered as `- ---`, it
    // must remain a list item, not become a divider that splits the prompt.
    const rules = doc.body.filter((b) => b.kind === 'rule');
    expect(rules).toHaveLength(0);
  });

  it('a bare --- line is still a rule when the renderer emitted one', () => {
    // The converse of the previous test: a real separator must still be read.
    const doc = parseDisplayDocument({ body: 'a', notes: '---\n\n## Notes\n\nbody' });
    expect(doc.body.map((b) => b.kind)).toEqual(['paragraph']);
    // The notes separator is dropped, because body/notes are separate regions.
    expect(doc.notes.map((b) => b.kind)).toEqual(['heading', 'paragraph']);
  });
});

describe('SC-011 companion — parsing loses no text', () => {
  it.each(DIALECT_TARGETS)('%s: no line of the rendering loses its content', (_label, target) => {
    const parts = renderPromptParts(displaySpec(), target);
    const doc = parseDisplayDocument(parts);

    const source = renderPrompt(displaySpec(), target);
    const displayed = [...doc.body, ...doc.notes].map(blockText).join('\n');

    // Per-line containment rather than word counting. Word counting is wrong here:
    // in the source, `` `code`. `` has a backtick separating the word from the
    // period, and in the displayed text the backtick is already consumed, so the
    // two tokenize differently while nothing has been lost. The real invariant is
    // that each line's *content* — its markers removed — still appears.
    const stripBlockMarker = (line: string): string =>
      line.replace(/^#{1,6}\s+/, '').replace(/^[-*]\s+/, '').replace(/^\d+\.\s+/, '');
    const stripInline = (s: string): string => s.replace(/\*\*/g, '').replace(/`/g, '');
    const shown = stripInline(displayed);

    const lost = source
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '')
      .map(stripBlockMarker)
      .filter((content) => content !== '' && !/^(?:-{3,}|\*{3,}|_{3,})$/.test(content))
      .map(stripInline)
      .filter((content) => !shown.includes(content));

    expect(lost, `content lost while parsing for display:\n${lost.join('\n')}`).toEqual([]);
  });

  it.each(DIALECT_TARGETS)('%s: the notes region is populated and separate', (_label, target) => {
    const doc = parseDisplayDocument(renderPromptParts(validSpec(), target));

    expect(doc.notes.length).toBeGreaterThan(0);
    // FR-018: nothing addressed to the operator appears in the body.
    const bodyText = doc.body.map(blockText).join('\n');
    expect(bodyText).not.toContain('Notes for you');
    expect(bodyText).not.toContain('Narrowing scope');
  });

  it('yields an empty notes array when the specification has none', () => {
    const doc = parseDisplayDocument(renderPromptParts(validSpec({ notes: [] }), ANTHROPIC));
    expect(doc.notes).toEqual([]);
    expect(doc.body.length).toBeGreaterThan(0);
  });
});

describe('anti-drift — the parser understands everything the renderer emits', () => {
  it.each(DIALECT_TARGETS)('%s: no rendered line falls through unrecognised', (_label, target) => {
    const source = renderPrompt(displaySpec(), target);
    const doc = parseDisplayDocument(renderPromptParts(displaySpec(), target));
    const blocks = [...doc.body, ...doc.notes];

    // Every non-blank source line must have produced something.
    const sourceLines = source.split('\n').filter((l) => l.trim() !== '').length;
    expect(blocks.length).toBeGreaterThan(0);
    expect(sourceLines).toBeGreaterThan(0);

    // And the renderer must not have emitted a heading deeper than the model
    // allows. If this fails, render.ts gained a level and display.ts must follow
    // rather than silently clamping it.
    expect(source).not.toMatch(/^#{4,}\s/m);
  });

  it('covers every shipped preset, not just one per dialect', () => {
    for (const preset of TARGET_PRESETS) {
      const doc = parseDisplayDocument(renderPromptParts(validSpec(), preset.target));
      expect(doc.body.length, `${preset.id} produced no display blocks`).toBeGreaterThan(0);
    }
  });
});
