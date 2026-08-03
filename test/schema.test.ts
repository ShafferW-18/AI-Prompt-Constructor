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

/**
 * Feature 003 additions.
 *
 * The validator now guards two boundaries. Model output arrives from a provider;
 * an edited specification arrives from the panel. FR-005 requires the *rules* to
 * be identical, which is guaranteed structurally here by it being the same
 * function — these tests exist to keep the two framings from drifting apart, and
 * to pin the structured field path FR-006 depends on.
 */
describe('parsePromptSpec — operator edits (feature 003)', () => {
  function failureFor(value: unknown, options?: { subject?: string }): CompileError {
    try {
      parsePromptSpec(value, options);
      throw new Error('expected parsePromptSpec to throw, but it returned');
    } catch (e) {
      if (!CompileError.is(e)) throw e;
      return e;
    }
  }

  it('carries the offending field path as data, not only in prose', () => {
    // FR-006: the panel highlights the input the operator broke. Recovering this
    // path by parsing our own English message back apart would be string surgery.
    expect(failureFor(validSpec({ role: '   ' })).field).toBe('role');
    expect(failureFor(validSpec({ title: '' })).field).toBe('title');
  });

  it('names a nested path precisely enough to highlight one directive', () => {
    const spec = validSpec();
    const broken = {
      ...spec,
      sections: [spec.sections[0], { heading: 'Second', directives: ['ok', 42] }],
    };
    // Index 1 of section 1 — not merely "sections". This is the precision the
    // panel needs to highlight one input rather than the whole editor.
    expect(failureFor(broken).field).toBe('sections[1].directives[1]');
  });

  it('tolerates a blank entry inside an array, by design', () => {
    // Feature 001 requires the mandatory scalars to be non-empty and requires at
    // least one directive per section, but does NOT require each directive to be
    // non-blank. Left that way deliberately: a blank directive renders as an
    // empty bullet, which is visible and cosmetic, and failing a 43s compile over
    // one is the wrong trade. Pinned here so the leniency is a decision on record
    // rather than an oversight someone later "fixes" without noticing the cost.
    const spec = validSpec({ sections: [{ heading: 'Only', directives: ['real', ''] }] });
    expect(parsePromptSpec(spec).sections[0]?.directives).toEqual(['real', '']);
    expect(parsePromptSpec(validSpec({ context: [''] })).context).toEqual(['']);
  });

  it('attributes an emptied section list to sections', () => {
    expect(failureFor(validSpec({ sections: [] })).field).toBe('sections');
  });

  it('attributes a section left with no directives to that section', () => {
    const broken = validSpec({ sections: [{ heading: 'Only', directives: [] }] });
    expect(failureFor(broken).field).toBe('sections[0].directives');
  });

  it('leaves field undefined when no single field is at fault', () => {
    // "the response was not a JSON object" is not attributable to a path, and
    // inventing one would make the panel highlight something arbitrary.
    expect(failureFor('not an object').field).toBeUndefined();
    expect(failureFor([]).field).toBeUndefined();
  });

  it('reframes the failure for an operator without changing the rule', () => {
    const modelFailure = failureFor(validSpec({ role: '' }));
    const editFailure = failureFor(validSpec({ role: '' }), { subject: 'That edit is no good' });

    expect(modelFailure.message).toMatch(/^The model returned output/);
    expect(editFailure.message).toMatch(/^That edit is no good/);

    // Same rule, same kind, same field — only the framing differs.
    expect(editFailure.kind).toBe(modelFailure.kind);
    expect(editFailure.field).toBe(modelFailure.field);
    expect(editFailure.message.split(': ').slice(1).join(': ')).toBe(
      modelFailure.message.split(': ').slice(1).join(': '),
    );
  });

  it('defaults to the model framing, so no existing caller changes', () => {
    expect(failureFor(validSpec({ task: '' })).message).toMatch(
      /^The model returned output that is not a usable prompt specification/,
    );
  });

  it('accepts an edited specification that is still structurally valid', () => {
    const edited = validSpec({ role: 'You are a Principal Engineer.' });
    expect(parsePromptSpec(edited, { subject: 'irrelevant' })).toEqual(edited);
  });

  it('survives hostile input that no webview would legitimately send', () => {
    // The webview is a trust boundary (contracts/panel-protocol.contract.md § 1),
    // so these must fail cleanly as CompileError rather than crash.
    for (const hostile of [null, undefined, 42, 'string', [], () => {}, new Date()]) {
      expect(failureFor(hostile).kind).toBe('malformed-output');
    }
  });

  it('is not confused by a prototype-polluting key', () => {
    const parsed = JSON.parse('{"__proto__": {"polluted": true}}') as Record<string, unknown>;
    const hostile = { ...validSpec(), ...parsed };
    // Whatever else happens, nothing leaks onto Object.prototype.
    const result = parsePromptSpec(hostile) as unknown as Record<string, unknown>;
    expect(result.polluted).toBeUndefined();
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});
