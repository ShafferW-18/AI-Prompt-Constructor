/**
 * The intermediate representation: PromptSpec.
 *
 * Constitution Principle III — a model populates this object, and prose is
 * never returned directly. Rendering it to markdown is a separate, pure step.
 *
 * Authoritative copy of the schema lives at
 * specs/001-prompt-compiler/contracts/prompt-spec.schema.json; this module
 * mirrors it. `test/schema.test.ts` asserts the two stay in sync.
 */

import { CompileError } from './providers/types.js';

export interface PromptSection {
  heading: string;
  directives: string[];
}

export interface OutputFormat {
  medium: string;
  structure: string[];
  tone: string;
}

export interface PromptNote {
  label: string;
  body: string;
}

export interface PromptSpec {
  title: string;
  role: string;
  task: string;
  objective: string;
  context: string[];
  sections: PromptSection[];
  outputFormat: OutputFormat;
  constraints: string[];
  notes: PromptNote[];
}

/**
 * JSON Schema passed to backends that support constrained decoding.
 *
 * Deliberately avoids `minItems`, `minLength`, `maxLength`, `minimum`, and
 * `maximum` — those keywords fall outside the subset supported by
 * schema-constrained decoding and would be rejected or silently dropped.
 * Cardinality and non-emptiness are therefore enforced in `parsePromptSpec`
 * below: the schema constrains *shape*, the validator constrains *content*.
 */
export const PROMPT_SPEC_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'title',
    'role',
    'task',
    'objective',
    'context',
    'sections',
    'outputFormat',
    'constraints',
    'notes',
  ],
  properties: {
    title: { type: 'string' },
    role: { type: 'string' },
    task: { type: 'string' },
    objective: { type: 'string' },
    context: { type: 'array', items: { type: 'string' } },
    sections: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['heading', 'directives'],
        properties: {
          heading: { type: 'string' },
          directives: { type: 'array', items: { type: 'string' } },
        },
      },
    },
    outputFormat: {
      type: 'object',
      additionalProperties: false,
      required: ['medium', 'structure', 'tone'],
      properties: {
        medium: { type: 'string' },
        structure: { type: 'array', items: { type: 'string' } },
        tone: { type: 'string' },
      },
    },
    constraints: { type: 'array', items: { type: 'string' } },
    notes: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['label', 'body'],
        properties: {
          label: { type: 'string' },
          body: { type: 'string' },
        },
      },
    },
  },
} as const;

export const PROMPT_SPEC_SCHEMA_NAME = 'prompt_spec';

function malformed(detail: string): never {
  throw new CompileError(
    'malformed-output',
    `The model returned output that is not a usable prompt specification: ${detail}`,
  );
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string') {
    malformed(`"${field}" must be a string`);
  }
  return value;
}

/** Non-empty after trimming. Used for the SC-002 mandatory fields. */
function requireFilledString(value: unknown, field: string): string {
  const s = requireString(value, field);
  if (s.trim() === '') {
    malformed(`"${field}" must not be empty`);
  }
  return s;
}

function requireStringArray(value: unknown, field: string): string[] {
  if (!Array.isArray(value)) {
    malformed(`"${field}" must be an array`);
  }
  return value.map((entry, i) => requireString(entry, `${field}[${i}]`));
}

/**
 * Validate an untrusted parsed object into a PromptSpec.
 *
 * Runs on every provider path regardless of `supportsConstrainedDecoding` —
 * constrained decoding lowers the odds of malformed output, it does not remove
 * the obligation to check (Principle III).
 *
 * @throws {CompileError} kind `malformed-output`, naming the offending field.
 */
export function parsePromptSpec(value: unknown): PromptSpec {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    malformed('the response was not a JSON object');
  }
  const raw = value as Record<string, unknown>;

  // SC-002 structural completeness: these five must be present and non-empty
  // or the result is never displayed.
  const title = requireFilledString(raw.title, 'title');
  const role = requireFilledString(raw.role, 'role');
  const task = requireFilledString(raw.task, 'task');
  const objective = requireFilledString(raw.objective, 'objective');

  const context = requireStringArray(raw.context ?? [], 'context');
  const constraints = requireStringArray(raw.constraints ?? [], 'constraints');

  if (!Array.isArray(raw.sections)) {
    malformed('"sections" must be an array');
  }
  if (raw.sections.length === 0) {
    malformed('"sections" must contain at least one section');
  }
  const sections: PromptSection[] = raw.sections.map((entry, i) => {
    if (typeof entry !== 'object' || entry === null) {
      malformed(`"sections[${i}]" must be an object`);
    }
    const s = entry as Record<string, unknown>;
    const directives = requireStringArray(s.directives ?? [], `sections[${i}].directives`);
    if (directives.length === 0) {
      malformed(`"sections[${i}].directives" must contain at least one directive`);
    }
    return {
      heading: requireFilledString(s.heading, `sections[${i}].heading`),
      directives,
    };
  });

  if (typeof raw.outputFormat !== 'object' || raw.outputFormat === null) {
    malformed('"outputFormat" must be an object');
  }
  const of = raw.outputFormat as Record<string, unknown>;
  const outputFormat: OutputFormat = {
    medium: requireFilledString(of.medium, 'outputFormat.medium'),
    structure: requireStringArray(of.structure ?? [], 'outputFormat.structure'),
    tone: requireString(of.tone ?? '', 'outputFormat.tone'),
  };

  const notesRaw = raw.notes ?? [];
  if (!Array.isArray(notesRaw)) {
    malformed('"notes" must be an array');
  }
  const notes: PromptNote[] = notesRaw.map((entry, i) => {
    if (typeof entry !== 'object' || entry === null) {
      malformed(`"notes[${i}]" must be an object`);
    }
    const n = entry as Record<string, unknown>;
    return {
      label: requireFilledString(n.label, `notes[${i}].label`),
      body: requireFilledString(n.body, `notes[${i}].body`),
    };
  });

  return { title, role, task, objective, context, sections, outputFormat, constraints, notes };
}
