import { describe, expect, it } from 'vitest';
import { buildCompletionRequest, compilePrompt } from '../src/core/compile.js';
import { createAttachment } from '../src/core/contextAttachments.js';
import { META_PROMPT_SYSTEM } from '../src/core/recipes.js';
import { resolvePreset } from '../src/core/target.js';
import { CompileError } from '../src/core/providers/types.js';
import { FakeProvider } from './helpers/fakeProvider.js';
import { repoContext, validSpec, validSpecJson } from './helpers/fixtures.js';

const target = resolvePreset('claude-code').target;

async function expectKind(promise: Promise<unknown>, kind: string): Promise<CompileError> {
  try {
    await promise;
    throw new Error(`expected compilePrompt to reject with kind "${kind}"`);
  } catch (e) {
    expect(CompileError.is(e)).toBe(true);
    const err = e as CompileError;
    expect(err.kind).toBe(kind);
    return err;
  }
}

describe('compilePrompt — happy path', () => {
  it('returns a validated spec and rendered markdown', async () => {
    const provider = new FakeProvider({ response: validSpecJson() });
    const out = await compilePrompt({ intent: 'explain the codebase', target }, provider);

    expect(out.spec).toEqual(validSpec());
    expect(out.markdown).toContain(validSpec().role);
    expect(out.providerId).toBe('fake');
    expect(out.modelId).toBe('fake-model-1');
  });

  it('tolerates a fenced response from an unconstrained provider', async () => {
    const provider = new FakeProvider({
      response: '```json\n' + validSpecJson() + '\n```',
      capabilities: { supportsConstrainedDecoding: false },
    });
    const out = await compilePrompt({ intent: 'x', target }, provider);
    expect(out.spec.role).toBe(validSpec().role);
  });
});

describe('compilePrompt — request construction', () => {
  it('sends the byte-stable system prefix unchanged', async () => {
    const provider = new FakeProvider({ response: validSpecJson() });
    await compilePrompt({ intent: 'first intent', target }, provider);
    await compilePrompt(
      { intent: 'a completely different intent', target: resolvePreset('chatgpt').target },
      provider,
    );

    // The cacheable prefix must not vary with intent or target — that is the
    // whole point of the split (research D5).
    expect(provider.requests[0]!.system).toBe(META_PROMPT_SYSTEM);
    expect(provider.requests[1]!.system).toBe(META_PROMPT_SYSTEM);
    expect(provider.requests[0]!.system).toBe(provider.requests[1]!.system);

    // ...while the volatile half genuinely differs.
    expect(provider.requests[0]!.messages[0]!.content).not.toBe(
      provider.requests[1]!.messages[0]!.content,
    );
  });

  it('sends the JSON schema to a provider that supports constrained decoding', async () => {
    const provider = new FakeProvider({
      response: validSpecJson(),
      capabilities: { supportsConstrainedDecoding: true },
    });
    await compilePrompt({ intent: 'x', target }, provider);
    expect(provider.lastRequest?.jsonSchema).toBeDefined();
    expect(provider.lastRequest?.jsonSchema?.name).toBe('prompt_spec');
  });

  it('omits the JSON schema for a provider that does not support it', async () => {
    const provider = new FakeProvider({
      response: validSpecJson(),
      capabilities: { supportsConstrainedDecoding: false },
    });
    await compilePrompt({ intent: 'x', target }, provider);
    expect(provider.lastRequest?.jsonSchema).toBeUndefined();
  });

  it('passes repository context through to the message', async () => {
    const provider = new FakeProvider({ response: validSpecJson() });
    await compilePrompt({ intent: 'x', target, repo: repoContext() }, provider);
    expect(provider.lastRequest?.messages[0]!.content).toContain('ai-prompt-constructor');
  });

  it('uses the same canonical request builder exposed for inspection', async () => {
    const provider = new FakeProvider({ response: validSpecJson() });
    const attachment = createAttachment({
      id: 'current-file',
      kind: 'current-file',
      sourceUri: 'file:///repo/src/a.ts',
      displayPath: 'src/a.ts',
      languageId: 'typescript',
      content: 'export const answer = 42;\n',
      documentVersion: 1,
    });
    const input = { intent: 'review this', target, attachments: [attachment] };
    await compilePrompt(input, provider);
    const inspected = buildCompletionRequest(input, provider.capabilities);
    expect(provider.lastRequest?.system).toBe(inspected.system);
    expect(provider.lastRequest?.messages).toEqual(inspected.messages);
    expect(provider.lastRequest?.jsonSchema).toEqual(inspected.jsonSchema);
    expect(provider.lastRequest?.maxTokens).toBe(inspected.maxTokens);
  });
});

describe('compilePrompt — error taxonomy (SC-006)', () => {
  it('rejects an empty intent without contacting the provider (FR-004)', async () => {
    const provider = new FakeProvider({ response: validSpecJson() });
    await expectKind(compilePrompt({ intent: '', target }, provider), 'empty-intent');
    await expectKind(compilePrompt({ intent: '   \n  ', target }, provider), 'empty-intent');
    expect(provider.lastRequest).toBeUndefined();
  });

  it('reports malformed output when the response is prose', async () => {
    const provider = new FakeProvider({ response: 'Sure! Here is a great prompt for you.' });
    const err = await expectKind(
      compilePrompt({ intent: 'x', target }, provider),
      'malformed-output',
    );
    expect(err.message).toMatch(/no JSON object/);
  });

  it('reports malformed output when the response is truncated', async () => {
    const provider = new FakeProvider({ response: '{"title":"x","role":"y",' });
    const err = await expectKind(
      compilePrompt({ intent: 'x', target }, provider),
      'malformed-output',
    );
    expect(err.message).toMatch(/truncated/);
  });

  it('reports malformed output when the JSON is valid but structurally incomplete', async () => {
    const provider = new FakeProvider({ response: '{"title":"x"}' });
    const err = await expectKind(
      compilePrompt({ intent: 'x', target }, provider),
      'malformed-output',
    );
    expect(err.message).toMatch(/role/);
  });

  it('reports malformed output when sections are empty', async () => {
    const provider = new FakeProvider({ response: validSpecJson({ sections: [] }) });
    const err = await expectKind(
      compilePrompt({ intent: 'x', target }, provider),
      'malformed-output',
    );
    expect(err.message).toMatch(/at least one section/);
  });

  it('propagates a provider CompileError unchanged', async () => {
    const provider = new FakeProvider({
      throws: new CompileError('unauthorized', 'Your API key was rejected.'),
    });
    const err = await expectKind(compilePrompt({ intent: 'x', target }, provider), 'unauthorized');
    expect(err.message).toMatch(/API key/);
  });
});

describe('compilePrompt — timeout', () => {
  /** A provider that never answers — the exact wedged case a user cannot diagnose. */
  class HangingProvider extends FakeProvider {
    override async complete(): Promise<never> {
      return new Promise<never>(() => {
        /* deliberately never settles */
      });
    }
  }

  it('gives up on a provider that never responds', async () => {
    const err = await expectKind(
      compilePrompt({ intent: 'x', target, timeoutMs: 40 }, new HangingProvider()),
      'timeout',
    );
    expect(err.message).toMatch(/did not respond within/);
  });

  it('names the budget so the message is actionable', async () => {
    const err = await expectKind(
      compilePrompt({ intent: 'x', target, timeoutMs: 2000 }, new HangingProvider()),
      'timeout',
    );
    expect(err.message).toContain('2s');
    expect(err.message).toMatch(/timeoutSeconds/);
  });

  it('reports a caller abort as cancelled, never as a timeout', async () => {
    // "You cancelled" and "nobody answered" are different facts and must not
    // be conflated, even though both abort the same signal.
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 20);
    await expectKind(
      compilePrompt(
        { intent: 'x', target, signal: controller.signal, timeoutMs: 5000 },
        new HangingProvider(),
      ),
      'cancelled',
    );
  });

  it('does not time out a fast compile', async () => {
    const provider = new FakeProvider({ response: validSpecJson() });
    const out = await compilePrompt({ intent: 'x', target, timeoutMs: 5000 }, provider);
    expect(out.spec.role).toBe(validSpec().role);
  });

  it('treats timeoutMs 0 as no limit', async () => {
    const provider = new FakeProvider({ response: validSpecJson() });
    await expect(
      compilePrompt({ intent: 'x', target, timeoutMs: 0 }, provider),
    ).resolves.toBeDefined();
  });
});

describe('compilePrompt — stage reporting', () => {
  it('reports stages in order so a hang is attributable', async () => {
    const stages: string[] = [];
    const provider = new FakeProvider({ response: validSpecJson() });
    await compilePrompt({ intent: 'x', target, onStage: (s) => stages.push(s) }, provider);
    expect(stages).toEqual([
      'validating-intent',
      'building-request',
      'awaiting-model',
      'parsing-response',
      'rendering',
    ]);
  });

  it('stops at the stage that failed', async () => {
    const stages: string[] = [];
    const provider = new FakeProvider({ response: 'not json' });
    await expectKind(
      compilePrompt({ intent: 'x', target, onStage: (s) => stages.push(s) }, provider),
      'malformed-output',
    );
    expect(stages).toContain('parsing-response');
    expect(stages).not.toContain('rendering');
  });
});

describe('compilePrompt — cancellation (FR-006)', () => {
  it('rejects before contacting the provider if already aborted', async () => {
    const provider = new FakeProvider({ response: validSpecJson() });
    const controller = new AbortController();
    controller.abort();

    await expectKind(
      compilePrompt({ intent: 'x', target, signal: controller.signal }, provider),
      'cancelled',
    );
    expect(provider.lastRequest).toBeUndefined();
  });

  it('rejects after the provider returns if aborted mid-flight, yielding no partial result', async () => {
    const controller = new AbortController();
    const provider = new FakeProvider({ response: validSpecJson() });
    // Abort while the request is notionally in flight.
    const original = provider.complete.bind(provider);
    provider.complete = async (req) => {
      controller.abort();
      return original(req);
    };

    await expectKind(
      compilePrompt({ intent: 'x', target, signal: controller.signal }, provider),
      'cancelled',
    );
  });
});
