import { parsePromptSpec } from './schema.js';
import type { PromptSpec } from './schema.js';
import type { Target } from './target.js';

export const PROMPT_LIBRARY_SCHEMA_VERSION = 1;

export interface PromptProvenance {
  providerLabel: string;
  modelId: string;
}

export interface SavedPrompt {
  id: string;
  name: string;
  spec: PromptSpec;
  intent: string;
  target: Target;
  targetPresetId: string;
  createdAt: string;
  updatedAt: string;
  provenance?: PromptProvenance | undefined;
}

export interface PromptLibrary {
  schemaVersion: typeof PROMPT_LIBRARY_SCHEMA_VERSION;
  entries: SavedPrompt[];
}

export interface LibraryReadResult {
  library: PromptLibrary;
  warnings: string[];
  writable: boolean;
}

export interface SavedPromptContent {
  name: string;
  spec: PromptSpec;
  intent: string;
  target: Target;
  targetPresetId: string;
  provenance?: PromptProvenance | undefined;
}

const SURFACES = ['agentic-cli', 'ide-chat', 'web-chat', 'api'] as const;
const DIALECTS = ['anthropic', 'openai', 'google', 'generic'] as const;

export function emptyPromptLibrary(): PromptLibrary {
  return { schemaVersion: PROMPT_LIBRARY_SCHEMA_VERSION, entries: [] };
}

function filled(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${field} must be a non-empty string`);
  }
  return value;
}

function timestamp(value: unknown, field: string): string {
  const text = filled(value, field);
  if (!Number.isFinite(Date.parse(text))) {
    throw new Error(`${field} must be an ISO timestamp`);
  }
  return text;
}

function target(value: unknown): Target {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('target must be an object');
  }
  const raw = value as Record<string, unknown>;
  if (!SURFACES.includes(raw.surface as Target['surface'])) {
    throw new Error('target.surface is not supported');
  }
  if (!DIALECTS.includes(raw.dialect as Target['dialect'])) {
    throw new Error('target.dialect is not supported');
  }
  return { surface: raw.surface as Target['surface'], dialect: raw.dialect as Target['dialect'] };
}

function provenance(value: unknown): PromptProvenance | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('provenance must be an object');
  }
  const raw = value as Record<string, unknown>;
  return {
    providerLabel: filled(raw.providerLabel, 'provenance.providerLabel'),
    modelId: filled(raw.modelId, 'provenance.modelId'),
  };
}

function parseEntry(value: unknown): SavedPrompt {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('entry must be an object');
  }
  const raw = value as Record<string, unknown>;
  const createdAt = timestamp(raw.createdAt, 'createdAt');
  const updatedAt = timestamp(raw.updatedAt, 'updatedAt');
  if (Date.parse(updatedAt) < Date.parse(createdAt)) {
    throw new Error('updatedAt must not precede createdAt');
  }

  return {
    id: filled(raw.id, 'id'),
    name: filled(raw.name, 'name'),
    spec: parsePromptSpec(raw.spec, { subject: 'Saved prompt is unusable' }),
    intent: typeof raw.intent === 'string' ? raw.intent : (() => { throw new Error('intent must be a string'); })(),
    target: target(raw.target),
    targetPresetId: filled(raw.targetPresetId, 'targetPresetId'),
    createdAt,
    updatedAt,
    ...(raw.provenance === undefined ? {} : { provenance: provenance(raw.provenance) }),
  };
}

/** Parse untrusted persisted data without allowing one bad entry to hide the rest. */
export function parsePromptLibrary(value: unknown): LibraryReadResult {
  if (value === undefined) {
    return { library: emptyPromptLibrary(), warnings: [], writable: true };
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return {
      library: emptyPromptLibrary(),
      warnings: ['The saved prompt library was not an object and could not be read.'],
      writable: true,
    };
  }

  const raw = value as Record<string, unknown>;
  if (typeof raw.schemaVersion === 'number' && raw.schemaVersion > PROMPT_LIBRARY_SCHEMA_VERSION) {
    return {
      library: emptyPromptLibrary(),
      warnings: [`Saved prompts use newer schema version ${raw.schemaVersion}; this extension will not overwrite them.`],
      writable: false,
    };
  }
  if (raw.schemaVersion !== PROMPT_LIBRARY_SCHEMA_VERSION || !Array.isArray(raw.entries)) {
    return {
      library: emptyPromptLibrary(),
      warnings: ['The saved prompt library has an unsupported or malformed format.'],
      writable: true,
    };
  }

  const entries: SavedPrompt[] = [];
  const warnings: string[] = [];
  const ids = new Set<string>();
  raw.entries.forEach((candidate, index) => {
    try {
      const entry = parseEntry(candidate);
      if (ids.has(entry.id)) throw new Error(`duplicate id "${entry.id}"`);
      ids.add(entry.id);
      entries.push(entry);
    } catch (error) {
      warnings.push(`Saved prompt ${index + 1} was skipped: ${error instanceof Error ? error.message : String(error)}.`);
    }
  });

  entries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return { library: { schemaVersion: PROMPT_LIBRARY_SCHEMA_VERSION, entries }, warnings, writable: true };
}

export function createSavedPrompt(
  content: SavedPromptContent,
  identity: { id: string; now: string },
): SavedPrompt {
  const name = content.name.trim();
  if (name === '') throw new Error('A saved prompt needs a name.');
  return {
    ...content,
    name,
    spec: parsePromptSpec(content.spec, { subject: 'Saved prompt is unusable' }),
    id: filled(identity.id, 'id'),
    createdAt: timestamp(identity.now, 'now'),
    updatedAt: identity.now,
  };
}

export function putSavedPrompt(library: PromptLibrary, entry: SavedPrompt): PromptLibrary {
  const without = library.entries.filter((candidate) => candidate.id !== entry.id);
  return { ...library, entries: [entry, ...without] };
}

export function updateSavedPrompt(
  library: PromptLibrary,
  id: string,
  content: Omit<SavedPromptContent, 'name'>,
  now: string,
): PromptLibrary {
  const current = library.entries.find((entry) => entry.id === id);
  if (!current) return library;
  return putSavedPrompt(library, {
    ...current,
    ...content,
    spec: parsePromptSpec(content.spec, { subject: 'Saved prompt is unusable' }),
    updatedAt: timestamp(now, 'now'),
  });
}

export function renameSavedPrompt(
  library: PromptLibrary,
  id: string,
  name: string,
  now: string,
): PromptLibrary {
  const current = library.entries.find((entry) => entry.id === id);
  const clean = name.trim();
  if (!current || clean === '') return library;
  return putSavedPrompt(library, { ...current, name: clean, updatedAt: timestamp(now, 'now') });
}

export function deleteSavedPrompt(library: PromptLibrary, id: string): PromptLibrary {
  const entries = library.entries.filter((entry) => entry.id !== id);
  return entries.length === library.entries.length ? library : { ...library, entries };
}
