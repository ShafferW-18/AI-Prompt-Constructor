import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parsePromptSpec, PROMPT_SPEC_JSON_SCHEMA } from '../src/core/schema.js';
import { CompileError } from '../src/core/providers/types.js';
import { validSpec } from './helpers/fixtures.js';

function expectMalformed(value: unknown, matching: RegExp): void {
  try {
    parsePromptSpec(value);
    throw new Error('expected parsePromptSpec to throw, but it returned');
  } catch (e) {
    expect(CompileError.is(e)).toBe(true);
    const err = e as CompileError;
    expect(err.kind).toBe('malformed-output');
    // The message must name the offending field so the user gets a cause,
    // not a generic failure (SC-006).
    expect(err.message).toMatch(matching);
  }
}

describe('parsePromptSpec — accepts conforming input', () => {
  it('round-trips a valid spec', () => {
    const spec = validSpec();
    expect(parsePromptSpec(JSON.parse(JSON.stringify(spec)))).toEqual(spec);
  });

  it('defaults omitted optional arrays to empty', () => {
    const spec = validSpec();
    const raw = JSON.parse(JSON.stringify(spec)) as Record<string, unknown>;
    delete raw.context;
    delete raw.constraints;
    delete raw.notes;
    const parsed = parsePromptSpec(raw);
    expect(parsed.context).toEqual([]);
    expect(parsed.constraints).toEqual([]);
    expect(parsed.notes).toEqual([]);
  });

  it('accepts an empty tone', () => {
    const spec = validSpec();
    spec.outputFormat.tone = '';
    expect(parsePromptSpec(JSON.parse(JSON.stringify(spec))).outputFormat.tone).toBe('');
  });
});

describe('parsePromptSpec — SC-002 structural completeness', () => {
  it('rejects a non-object', () => {
    expectMalformed('a string', /not a JSON object/);
    expectMalformed(null, /not a JSON object/);
    expectMalformed([1, 2], /not a JSON object/);
  });

  it.each(['role', 'task', 'objective', 'title'])('rejects a missing %s', (field) => {
    const raw = JSON.parse(JSON.stringify(validSpec())) as Record<string, unknown>;
    delete raw[field];
    expectMalformed(raw, new RegExp(field));
  });

  it.each(['role', 'task', 'objective'])('rejects a whitespace-only %s', (field) => {
    const raw = JSON.parse(JSON.stringify(validSpec())) as Record<string, unknown>;
    raw[field] = '   ';
    expectMalformed(raw, new RegExp(`"${field}" must not be empty`));
  });

  it('rejects zero sections', () => {
    expectMalformed(
      JSON.parse(JSON.stringify(validSpec({ sections: [] }))),
      /at least one section/,
    );
  });

  it('rejects a section with no directives', () => {
    const spec = validSpec();
    spec.sections[0]!.directives = [];
    expectMalformed(JSON.parse(JSON.stringify(spec)), /at least one directive/);
  });

  it('rejects an empty outputFormat.medium', () => {
    const spec = validSpec();
    spec.outputFormat.medium = '';
    expectMalformed(JSON.parse(JSON.stringify(spec)), /outputFormat\.medium/);
  });

  it('rejects a non-string inside a string array', () => {
    const raw = JSON.parse(JSON.stringify(validSpec())) as Record<string, unknown>;
    raw.context = ['ok', 42];
    expectMalformed(raw, /context\[1\]/);
  });

  it('rejects a note missing a body', () => {
    const raw = JSON.parse(JSON.stringify(validSpec())) as Record<string, unknown>;
    raw.notes = [{ label: 'Only a label' }];
    expectMalformed(raw, /notes\[0\]\.body/);
  });
});

describe('PROMPT_SPEC_JSON_SCHEMA stays in sync with the published contract', () => {
  const contract = JSON.parse(
    readFileSync(
      join(process.cwd(), 'specs/001-prompt-compiler/contracts/prompt-spec.schema.json'),
      'utf8',
    ),
  ) as Record<string, any>;

  it('declares the same required top-level fields', () => {
    expect([...PROMPT_SPEC_JSON_SCHEMA.required].sort()).toEqual([...contract.required].sort());
  });

  it('declares the same top-level properties', () => {
    expect(Object.keys(PROMPT_SPEC_JSON_SCHEMA.properties).sort()).toEqual(
      Object.keys(contract.properties).sort(),
    );
  });

  it('declares the same outputFormat properties', () => {
    expect(Object.keys(PROMPT_SPEC_JSON_SCHEMA.properties.outputFormat.properties).sort()).toEqual(
      Object.keys(contract.properties.outputFormat.properties).sort(),
    );
  });

  it('avoids keywords outside the constrained-decoding subset', () => {
    // minItems/minLength/minimum etc. are rejected or silently dropped by
    // schema-constrained decoding; cardinality lives in the validator instead.
    const serialized = JSON.stringify(PROMPT_SPEC_JSON_SCHEMA);
    for (const kw of ['minItems', 'maxItems', 'minLength', 'maxLength', 'minimum', 'maximum']) {
      expect(serialized).not.toContain(kw);
    }
  });
});
