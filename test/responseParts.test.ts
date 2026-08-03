import { describe, expect, it } from 'vitest';
import {
  noTextMessage,
  summarizeParts,
  tallyParts,
} from '../src/core/providers/responseParts.js';
import type { AttemptReport } from '../src/core/providers/responseParts.js';

/**
 * "Copilot returned an empty response."
 *
 * Reported from the field, and a dead end: it named a symptom, offered no next step,
 * and was frequently not even true. The editor's `text` view of a response is the part
 * stream with every non-text part filtered out, so a model answering in reasoning or
 * tool-call parts produced an empty string from a response that was never empty.
 *
 * The follow-up report was more specific and more interesting: vendor `copilotcli`,
 * family `claude-sonnet-4.5`, **zero parts in zero seconds**. A provider that accepts
 * the request and does not answer. So these tests care about two things — that the
 * message names what actually happened, and that it never claims a cause it cannot
 * observe. Assertions are on the distinctions a reader must act on rather than exact
 * prose, so rewording does not break them.
 */

function attempt(over: Partial<AttemptReport> = {}): AttemptReport {
  return { model: 'copilotcli/claude-sonnet-4.5', kinds: [], ...over };
}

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

describe('noTextMessage — the failure has to be actionable', () => {
  const LABEL = 'Editor model (copilotcli)';

  it('names the backend, so a three-backend setup is attributable', () => {
    expect(noTextMessage(LABEL, [attempt()])).toContain(LABEL);
  });

  it('names the model, which is the thing the reader can change', () => {
    // "Copilot failed" is not actionable. "copilotcli/claude-sonnet-4.5 failed" is.
    expect(noTextMessage(LABEL, [attempt()])).toContain('copilotcli/claude-sonnet-4.5');
  });

  it('distinguishes no parts at all from parts without text', () => {
    // The actions differ, and the original message covered both with one sentence.
    const nothing = noTextMessage(LABEL, [attempt({ kinds: [] })]);
    const unreadable = noTextMessage(LABEL, [attempt({ kinds: ['tool-call'] })]);

    expect(nothing).not.toBe(unreadable);
    expect(nothing).toMatch(/no parts at all/i);
    expect(unreadable).toMatch(/no text/i);
  });

  it('never tells the reader to retry a provider that will fail identically', () => {
    // The observed case returns zero parts instantly, every time. An earlier version
    // of this message suggested retrying, which is advice to wait twice.
    for (const kinds of [[], ['tool-call'], ['ThinkingPart']]) {
      expect(noTextMessage(LABEL, [attempt({ kinds })])).not.toMatch(/retry|retrying|try again/i);
    }
  });

  it('does not assert a cause it cannot observe', () => {
    // This message used to claim the request was "filtered or dropped before the model
    // answered it". The field report showed that was wrong — the provider simply did
    // not answer. Naming what happened beats explaining why.
    expect(noTextMessage(LABEL, [attempt()])).not.toMatch(/filtered|censored|blocked/i);
  });

  it('reports every model tried when more than one was', () => {
    const message = noTextMessage(LABEL, [
      attempt({ model: 'copilotcli/claude-sonnet-4.5', kinds: [] }),
      attempt({ model: 'copilot/gpt-4o', kinds: ['tool-call', 'tool-call'] }),
    ]);

    expect(message).toContain('copilotcli/claude-sonnet-4.5');
    expect(message).toContain('copilot/gpt-4o');
    expect(message).toContain('tool-call ×2');
    expect(message).toContain('2 models');
  });

  it('carries a thrown error through instead of calling it an empty response', () => {
    const message = noTextMessage(LABEL, [attempt({ error: 'model is rate limited' })]);

    expect(message).toContain('model is rate limited');
    expect(message).not.toMatch(/no parts at all/i);
  });

  it('names a setting the reader can actually change, in every case', () => {
    // Without this the message is an observation rather than an instruction.
    const cases: AttemptReport[][] = [
      [attempt()],
      [attempt({ kinds: ['data'] })],
      [attempt({ error: 'boom' })],
      [attempt(), attempt({ model: 'copilot/gpt-4o' })],
    ];
    for (const attempts of cases) {
      expect(noTextMessage(LABEL, attempts)).toContain('promptConstructor.copilot.family');
    }
  });

  it('agrees with itself about singular and plural parts', () => {
    expect(noTextMessage(LABEL, [attempt({ kinds: ['data'] })])).toContain('1 response part ');
    expect(noTextMessage(LABEL, [attempt({ kinds: ['data', 'data'] })])).toContain(
      '2 response parts ',
    );
  });

  it('never blames the operator for a model-selection problem', () => {
    // A model that emits no text is not a badly phrased request, and the wording
    // should not imply the operator's intent was at fault.
    for (const kinds of [[], ['tool-call'], ['ThinkingPart']]) {
      expect(noTextMessage(LABEL, [attempt({ kinds })])).not.toMatch(/your (intent|prompt|request) /i);
    }
  });

  it('says something coherent when no model was tried at all', () => {
    // Should not be reachable, but an empty list must not render as a dangling
    // sentence about zero models.
    expect(noTextMessage(LABEL, [])).toContain(LABEL);
    expect(noTextMessage(LABEL, [])).not.toContain('undefined');
  });
});
