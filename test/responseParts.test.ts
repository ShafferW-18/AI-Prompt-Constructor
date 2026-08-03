import { describe, expect, it } from 'vitest';
import {
  emptyResponseMessage,
  summarizeParts,
  tallyParts,
} from '../src/core/providers/responseParts.js';

/**
 * "Copilot returned an empty response."
 *
 * That message was reported from the field and was a dead end: it named a symptom,
 * offered no next step, and — worse — was often not true. The editor's `text` view of
 * a response is the part stream with every non-text part filtered out, so a model
 * answering in reasoning or tool-call parts produced an empty string from a response
 * that was never empty.
 *
 * These tests are about the message being *actionable*, which is the thing that
 * failed. Assertions are on the distinctions a reader has to act on rather than on
 * exact prose, so rewording does not break them.
 */

describe('tallyParts', () => {
  it('counts nothing as nothing', () => {
    expect(tallyParts([])).toEqual([]);
  });

  it('counts repeats', () => {
    expect(tallyParts(['text', 'text', 'text'])).toEqual([{ kind: 'text', count: 3 }]);
  });

  it('keeps first-seen order rather than sorting', () => {
    // The sequence is diagnostic: where a response stopped is part of the story.
    expect(tallyParts(['tool-call', 'data', 'tool-call'])).toEqual([
      { kind: 'tool-call', count: 2 },
      { kind: 'data', count: 1 },
    ]);
  });
});

describe('summarizeParts', () => {
  it('omits a count of one, and shows it above one', () => {
    expect(summarizeParts(['data'])).toBe('data');
    expect(summarizeParts(['tool-call', 'tool-call'])).toBe('tool-call ×2');
  });

  it('joins kinds in order', () => {
    expect(summarizeParts(['ThinkingPart', 'ThinkingPart', 'data'])).toBe('ThinkingPart ×2, data');
  });
});

describe('emptyResponseMessage — the failure has to be actionable', () => {
  const LABEL = 'Editor model (copilot)';

  it('names the backend, so a three-backend setup is attributable', () => {
    expect(emptyResponseMessage(LABEL, [])).toContain(LABEL);
    expect(emptyResponseMessage(LABEL, ['tool-call'])).toContain(LABEL);
  });

  it('distinguishes "nothing arrived" from "nothing readable arrived"', () => {
    // The old message covered both with one sentence, and the actions differ: one is
    // plausibly transient, the other will fail identically on every retry.
    const nothing = emptyResponseMessage(LABEL, []);
    const unreadable = emptyResponseMessage(LABEL, ['tool-call']);

    expect(nothing).not.toBe(unreadable);
    expect(nothing).toMatch(/nothing at all|without a single part/i);
    expect(unreadable).toMatch(/no text/i);
  });

  it('advises retrying only where retrying could help', () => {
    // A model that answers in reasoning parts will do it again. Telling someone to
    // retry that is telling them to wait twice.
    expect(emptyResponseMessage(LABEL, [])).toMatch(/retry|retrying/i);
    expect(emptyResponseMessage(LABEL, ['ThinkingPart'])).not.toMatch(/retry|retrying/i);
  });

  it('reports what did arrive, so the next bug report is diagnosable', () => {
    const message = emptyResponseMessage(LABEL, ['ThinkingPart', 'ThinkingPart', 'tool-call']);

    expect(message).toContain('ThinkingPart ×2');
    expect(message).toContain('tool-call');
    expect(message).toContain('3');
  });

  it('names a setting the reader can actually change', () => {
    // Without this the message is an observation, not an instruction.
    expect(emptyResponseMessage(LABEL, ['data'])).toContain('promptConstructor.copilot.family');
  });

  it('agrees with itself about singular and plural parts', () => {
    expect(emptyResponseMessage(LABEL, ['data'])).toContain('1 response part ');
    expect(emptyResponseMessage(LABEL, ['data', 'data'])).toContain('2 response parts ');
  });

  it('never blames the operator for a model-selection problem', () => {
    // The wording an operator reads should not imply their intent was at fault; a
    // model that emits no text is not a badly phrased request.
    for (const kinds of [[], ['tool-call'], ['ThinkingPart']]) {
      expect(emptyResponseMessage(LABEL, kinds)).not.toMatch(/your (intent|prompt) /i);
    }
  });
});
