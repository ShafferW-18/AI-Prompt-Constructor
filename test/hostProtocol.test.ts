import { describe, expect, it } from 'vitest';
import { buildCompletionRequest } from '../src/core/compile.js';
import {
  createHostRequest,
  finalizeHostResponse,
  HOST_PROTOCOL_MAX_BYTES,
  parseBoundedJson,
  parseHostResponse,
} from '../src/core/hostProtocol.js';
import { resolvePreset } from '../src/core/target.js';
import { validSpec } from './helpers/fixtures.js';

const preset = resolvePreset('claude-code');

function response(overrides: Record<string, unknown> = {}): unknown {
  const completion = buildCompletionRequest(
    { intent: 'review it', target: preset.target },
    { supportsConstrainedDecoding: true },
  );
  const state = createHostRequest({
    preset,
    completion,
    context: { repositoryIncluded: false, attachments: [] },
  }).finalizeState;
  return {
    schemaVersion: 1,
    kind: 'promptc.host-response',
    state,
    host: { id: 'claude-code', label: 'Claude Code', modelId: 'unknown' },
    spec: validSpec(),
    ...overrides,
  };
}

describe('host request protocol', () => {
  it('creates deterministic IDs from canonical target and completion content', () => {
    const completion = buildCompletionRequest(
      { intent: 'review it', target: preset.target },
      { supportsConstrainedDecoding: true },
    );
    const a = createHostRequest({ preset, completion, context: { repositoryIncluded: false, attachments: [] } });
    const b = createHostRequest({ preset, completion, context: { repositoryIncluded: true, attachments: [] } });
    expect(a.requestId).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(a.requestId).toBe(b.requestId);
    expect(a.completion).toEqual(completion);
    expect(a.completion.jsonSchema).toBeDefined();
  });

  it('changes IDs when request content changes', () => {
    const make = (intent: string) => createHostRequest({
      preset,
      completion: buildCompletionRequest({ intent, target: preset.target }, { supportsConstrainedDecoding: true }),
      context: { repositoryIncluded: false, attachments: [] },
    });
    expect(make('one').requestId).not.toBe(make('two').requestId);
  });

  it('canonicalizes object key order when hashing', () => {
    const completion = buildCompletionRequest(
      { intent: 'same', target: preset.target },
      { supportsConstrainedDecoding: true },
    );
    const reordered = {
      jsonSchema: completion.jsonSchema,
      maxTokens: completion.maxTokens,
      messages: completion.messages,
      system: completion.system,
    };
    const context = { repositoryIncluded: false, attachments: [] };
    expect(createHostRequest({ preset, completion, context }).requestId).toBe(
      createHostRequest({ preset, completion: reordered, context }).requestId,
    );
  });

  it('normalizes omitted undefined fields before hashing and output', () => {
    const completion = buildCompletionRequest(
      { intent: 'same', target: preset.target },
      { supportsConstrainedDecoding: true },
    ) as any;
    completion.optional = undefined;
    const request = createHostRequest({
      preset, completion, context: { repositoryIncluded: false, attachments: [] },
    });
    expect(request.completion).not.toHaveProperty('optional');
    expect(JSON.parse(JSON.stringify(request)).finalizeState.stateDigest).toBe(request.finalizeState.stateDigest);
  });
});

describe('host response finalization', () => {
  it('strictly validates and renders a response', () => {
    const parsed = parseHostResponse(response());
    const finalized = finalizeHostResponse(parsed);
    expect(finalized.compiler.providerId).toBe('host');
    expect(finalized.markdown).toContain(validSpec().role);
  });

  it('rejects unknown fields at every object level', () => {
    expect(() => parseHostResponse(response({ extra: true }))).toThrow(/response.extra/);
    const nested = response() as any;
    nested.spec.sections[0].extra = true;
    expect(() => parseHostResponse(nested)).toThrow(/sections\[0\].extra/);
    const output = response() as any;
    output.spec.outputFormat.extra = true;
    expect(() => parseHostResponse(output)).toThrow(/outputFormat.extra/);
  });

  it('rejects unsupported versions, kinds, targets, and extra host fields', () => {
    expect(() => parseHostResponse(response({ schemaVersion: 2 }))).toThrow(/schemaVersion/);
    expect(() => parseHostResponse(response({ kind: 'other' }))).toThrow(/response.kind/);
    const target = response() as any;
    target.state.targetPresetId = 'unknown';
    expect(() => parseHostResponse(target)).toThrow(/stateDigest/);
    const host = response() as any;
    host.host.extra = true;
    expect(() => parseHostResponse(host)).toThrow(/host.extra/);
  });

  it('rejects altered finalize state and attachment content', () => {
    const changedTarget = response() as any;
    changedTarget.state.targetPresetId = 'chatgpt';
    expect(() => parseHostResponse(changedTarget)).toThrow(/stateDigest/);
    const changedContext = response() as any;
    changedContext.state.context.repositoryIncluded = true;
    expect(() => parseHostResponse(changedContext)).toThrow(/stateDigest/);
    const leaked = response() as any;
    leaked.state.context.attachments.push({
      id: 'file:x', kind: 'file', displayPath: 'x', languageId: 'text',
      characterCount: 1, utf8ByteCount: 1, stale: false, content: 'secret',
    });
    expect(() => parseHostResponse(leaked)).toThrow(/content/);
  });

  it('rejects invalid attachment summary invariants', () => {
    const invalidSelection = response() as any;
    invalidSelection.state.context.attachments.push({
      id: 'selection', kind: 'selection', displayPath: 'x', languageId: 'text',
      characterCount: 1, utf8ByteCount: 1, stale: false,
    });
    expect(() => parseHostResponse(invalidSelection)).toThrow(/range is required/);
  });

  it('rejects oversized stdin before parsing', () => {
    expect(() => parseBoundedJson('x'.repeat(HOST_PROTOCOL_MAX_BYTES + 1))).toThrow(/stdin exceeds/);
  });

  it('requires exactly one JSON value', () => {
    expect(() => parseBoundedJson('{} trailing')).toThrow(/not one JSON value/);
  });
});
