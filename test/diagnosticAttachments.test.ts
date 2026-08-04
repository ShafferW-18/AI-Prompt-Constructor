import { describe, expect, it } from 'vitest';
import { diagnosticsCapture, DIAGNOSTIC_RECORD_LIMIT } from '../src/core/diagnosticAttachments.js';

function record(path: string, line: number, severity: 'error' | 'warning' = 'error') {
  return { uri: `file:///repo/${path}`, displayPath: path, range: { start: { line, character: 1 }, end: { line, character: 3 } }, severity, message: `message ${line}`, source: 'ts', code: 2322 };
}

describe('diagnostics attachment model', () => {
  it('sorts and formats deterministic one-based ranges', () => {
    const capture = diagnosticsCapture({ id: 'diagnostics:workspace', scope: 'workspace', displayPath: 'Workspace', records: [record('b.ts', 4, 'warning'), record('a.ts', 1)] });
    expect(capture.content.indexOf('a.ts:2:2-2:4')).toBeLessThan(capture.content.indexOf('b.ts:5:2-5:4'));
    expect(capture.content).toContain('[ts 2322]');
  });
  it('caps records and states omissions', () => {
    const records = Array.from({ length: DIAGNOSTIC_RECORD_LIMIT + 3 }, (_, i) => record(`f${i}.ts`, i));
    const capture = diagnosticsCapture({ id: 'diagnostics:workspace', scope: 'workspace', displayPath: 'Workspace', records });
    expect(capture.includedCount).toBe(DIAGNOSTIC_RECORD_LIMIT);
    expect(capture.omittedCount).toBe(3);
    expect(capture.content).toContain('3 omitted');
  });
  it('rejects an empty scope', () => {
    expect(() => diagnosticsCapture({ id: 'x', scope: 'workspace', displayPath: 'Workspace', records: [] })).toThrow(/No errors or warnings/);
  });
});
