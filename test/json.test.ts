import { describe, expect, it } from 'vitest';
import { extractJson } from '../src/core/json.js';
import { CompileError } from '../src/core/providers/types.js';

describe('extractJson', () => {
  it('parses bare JSON', () => {
    expect(extractJson('{"a":1}')).toEqual({ a: 1 });
  });

  it('parses JSON with surrounding whitespace', () => {
    expect(extractJson('\n\n  {"a":1}  \n')).toEqual({ a: 1 });
  });

  it('parses a ```json fenced block', () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });

  it('parses a bare ``` fenced block', () => {
    expect(extractJson('```\n{"a":1}\n```')).toEqual({ a: 1 });
  });

  it('parses JSON preceded by prose', () => {
    expect(extractJson('Here is your specification:\n\n{"a":1}')).toEqual({ a: 1 });
  });

  it('parses JSON followed by prose', () => {
    expect(extractJson('{"a":1}\n\nLet me know if you want changes!')).toEqual({ a: 1 });
  });

  it('parses JSON wrapped in prose on both sides', () => {
    expect(extractJson('Sure thing.\n{"a":1}\nHope that helps.')).toEqual({ a: 1 });
  });

  it('is not confused by braces inside string values', () => {
    expect(extractJson('prose {"a":"a } brace","b":2} trailing')).toEqual({
      a: 'a } brace',
      b: 2,
    });
  });

  it('is not confused by escaped quotes inside strings', () => {
    expect(extractJson(String.raw`{"a":"he said \"hi\" }"}`)).toEqual({ a: 'he said "hi" }' });
  });

  it('handles nested objects', () => {
    expect(extractJson('x {"a":{"b":{"c":1}}} y')).toEqual({ a: { b: { c: 1 } } });
  });

  it('rejects output containing no JSON object', () => {
    try {
      extractJson('I cannot help with that request.');
      throw new Error('expected a throw');
    } catch (e) {
      expect(CompileError.is(e)).toBe(true);
      expect((e as CompileError).kind).toBe('malformed-output');
      expect((e as CompileError).message).toMatch(/no JSON object/);
    }
  });

  it('rejects truncated JSON and says so', () => {
    try {
      extractJson('{"a":1,"b":{"c":');
      throw new Error('expected a throw');
    } catch (e) {
      expect(CompileError.is(e)).toBe(true);
      expect((e as CompileError).kind).toBe('malformed-output');
      // Truncation is a distinct, actionable cause: retry, or raise max_tokens.
      expect((e as CompileError).message).toMatch(/truncated/);
    }
  });

  it('rejects a balanced but syntactically invalid object', () => {
    try {
      extractJson('prose {"a": } more');
      throw new Error('expected a throw');
    } catch (e) {
      expect(CompileError.is(e)).toBe(true);
      expect((e as CompileError).kind).toBe('malformed-output');
    }
  });
});
