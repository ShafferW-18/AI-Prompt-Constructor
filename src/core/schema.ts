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

/**
 * Default framing for a validation failure.
 *
 * Overridable because this validator now guards two boundaries, not one. Model
 * output arrives from a provider; an edited specification arrives from the panel.
 * The *rules* must be identical — that is the whole point of reusing this
 * function (feature 003, research D2) — but "the model returned" is simply untrue
 * when the operator is the author.
 */
const MODEL_SUBJECT = 'The model returned output that is not a usable prompt specification';

export interface ParsePromptSpecOptions {
  /** Replaces the leading clause of a failure message. */
  subject?: string;
}

function malformed(subject: string, detail: string, field?: string): never {
  throw new CompileError('malformed-output', `${subject}: ${detail}`, field ? { field } : {});
}

function requireString(subject: string, value: unknown, field: string): string {
  if (typeof value !== 'string') {
    malformed(subject, `"${field}" must be a string`, field);
  }
  return value;
}

/** Non-empty after trimming. Used for the SC-002 mandatory fields. */
function requireFilledString(subject: string, value: unknown, field: string): string {
  const s = requireString(subject, value, field);
  if (s.trim() === '') {
    malformed(subject, `"${field}" must not be empty`, field);
  }
  return s;
}

function requireStringArray(subject: string, value: unknown, field: string): string[] {
  if (!Array.isArray(value)) {
    malformed(subject, `"${field}" must be an array`, field);
  }
  return value.map((entry, i) => requireString(subject, entry, `${field}[${i}]`));
}

/**
 * Validate an untrusted parsed object into a PromptSpec.
 *
 * Runs on every provider path regardless of `supportsConstrainedDecoding` —
 * constrained decoding lowers the odds of malformed output, it does not remove
 * the obligation to check (Principle III).
 *
 * @throws {CompileError} kind `malformed-output`, naming the offending field in
 * the message and carrying its path on `error.field`.
 */
export function parsePromptSpec(
  value: unknown,
  options?: ParsePromptSpecOptions,
): PromptSpec {
  const subject = options?.subject ?? MODEL_SUBJECT;

  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    malformed(subject, 'the response was not a JSON object');
  }
  const raw = value as Record<string, unknown>;

  // SC-002 structural completeness: these five must be present and non-empty
  // or the result is never displayed.
  const title = requireFilledString(subject, raw.title, 'title');
  const role = requireFilledString(subject, raw.role, 'role');
  const task = requireFilledString(subject, raw.task, 'task');
  const objective = requireFilledString(subject, raw.objective, 'objective');

  const context = requireStringArray(subject, raw.context ?? [], 'context');
  const constraints = requireStringArray(subject, raw.constraints ?? [], 'constraints');

  if (!Array.isArray(raw.sections)) {
    malformed(subject, '"sections" must be an array', 'sections');
  }
  if (raw.sections.length === 0) {
    malformed(subject, '"sections" must contain at least one section', 'sections');
  }
  const sections: PromptSection[] = raw.sections.map((entry, i) => {
    if (typeof entry !== 'object' || entry === null) {
      malformed(subject, `"sections[${i}]" must be an object`, `sections[${i}]`);
    }
    const s = entry as Record<string, unknown>;
    const directives = requireStringArray(
      subject,
      s.directives ?? [],
      `sections[${i}].directives`,
    );
    if (directives.length === 0) {
      malformed(
        subject,
        `"sections[${i}].directives" must contain at least one directive`,
        `sections[${i}].directives`,
      );
    }
    return {
      heading: requireFilledString(subject, s.heading, `sections[${i}].heading`),
      directives,
    };
  });

  if (typeof raw.outputFormat !== 'object' || raw.outputFormat === null) {
    malformed(subject, '"outputFormat" must be an object', 'outputFormat');
  }
  const of = raw.outputFormat as Record<string, unknown>;
  const outputFormat: OutputFormat = {
    medium: requireFilledString(subject, of.medium, 'outputFormat.medium'),
    structure: requireStringArray(subject, of.structure ?? [], 'outputFormat.structure'),
    tone: requireString(subject, of.tone ?? '', 'outputFormat.tone'),
  };

  const notesRaw = raw.notes ?? [];
  if (!Array.isArray(notesRaw)) {
    malformed(subject, '"notes" must be an array', 'notes');
  }
  const notes: PromptNote[] = notesRaw.map((entry, i) => {
    if (typeof entry !== 'object' || entry === null) {
      malformed(subject, `"notes[${i}]" must be an object`, `notes[${i}]`);
    }
    const n = entry as Record<string, unknown>;
    return {
      label: requireFilledString(subject, n.label, `notes[${i}].label`),
      body: requireFilledString(subject, n.body, `notes[${i}].body`),
    };
  });

  return { title, role, task, objective, context, sections, outputFormat, constraints, notes };
}

/**
 * Subject used when the operator, not a model, authored the specification.
 *
 * Exported so the panel does not have to invent its own wording and drift from
 * this one.
 */
export const EDIT_SUBJECT = 'That edit leaves the prompt specification unusable';
