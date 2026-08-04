import { describe, expect, it } from 'vitest';
import {
  createSavedPrompt,
  deleteSavedPrompt,
  emptyPromptLibrary,
  parsePromptLibrary,
  putSavedPrompt,
  renameSavedPrompt,
  updateSavedPrompt,
} from '../src/core/promptLibrary.js';
import { validSpec } from './helpers/fixtures.js';

const NOW = '2026-08-04T12:00:00.000Z';

function content(name = 'Architecture review') {
  return {
    name,
    spec: validSpec(),
    intent: 'review this architecture',
    target: { surface: 'agentic-cli' as const, dialect: 'anthropic' as const },
    targetPresetId: 'claude-code',
    provenance: { providerLabel: 'Local CLI', modelId: 'sonnet' },
  };
}

describe('saved prompt library', () => {
  it('round-trips a versioned entry through untrusted storage', () => {
    const entry = createSavedPrompt(content(), { id: 'one', now: NOW });
    const stored = putSavedPrompt(emptyPromptLibrary(), entry);

    expect(parsePromptLibrary(JSON.parse(JSON.stringify(stored)))).toEqual({
      library: stored,
      warnings: [],
      writable: true,
    });
  });

  it('keeps valid entries when another entry is malformed', () => {
    const valid = createSavedPrompt(content(), { id: 'one', now: NOW });
    const result = parsePromptLibrary({
      schemaVersion: 1,
      entries: [valid, { ...valid, id: 'bad', spec: { role: '' } }],
    });

    expect(result.library.entries.map((entry) => entry.id)).toEqual(['one']);
    expect(result.warnings).toHaveLength(1);
  });

  it('refuses to make a future version writable', () => {
    const result = parsePromptLibrary({ schemaVersion: 99, entries: [] });
    expect(result.writable).toBe(false);
    expect(result.warnings[0]).toContain('newer schema version 99');
  });

  it('creates, updates, renames, and deletes by stable ID', () => {
    const entry = createSavedPrompt(content(), { id: 'one', now: NOW });
    const library = putSavedPrompt(emptyPromptLibrary(), entry);
    const later = '2026-08-04T13:00:00.000Z';
    const updated = updateSavedPrompt(
      library,
      'one',
      { ...content(), spec: validSpec({ role: 'Edited role' }) },
      later,
    );
    const renamed = renameSavedPrompt(updated, 'one', 'New name', later);
    const removed = deleteSavedPrompt(renamed, 'one');

    expect(updated.entries[0]?.id).toBe('one');
    expect(updated.entries[0]?.spec.role).toBe('Edited role');
    expect(renamed.entries[0]?.name).toBe('New name');
    expect(removed.entries).toEqual([]);
  });

  it('does not mutate for unknown IDs or blank names', () => {
    const entry = createSavedPrompt(content(), { id: 'one', now: NOW });
    const library = putSavedPrompt(emptyPromptLibrary(), entry);
    expect(deleteSavedPrompt(library, 'missing')).toBe(library);
    expect(renameSavedPrompt(library, 'one', ' ', NOW)).toBe(library);
  });
});
