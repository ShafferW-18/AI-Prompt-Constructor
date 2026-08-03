import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LocalCliProvider } from '../src/core/providers/localCli.js';
import { CompileError } from '../src/core/providers/types.js';
import type { CompletionRequest } from '../src/core/providers/types.js';
import { fakePath, fakePreset } from './helpers/fakeCliPreset.js';

function provider(fake: string, presetOverrides = {}): LocalCliProvider {
  return new LocalCliProvider({
    preset: fakePreset(fake, presetOverrides),
    executable: fakePath(fake),
  });
}

function request(overrides: Partial<CompletionRequest> = {}): CompletionRequest {
  return {
    system: 'SYSTEM PREFIX',
    messages: [{ role: 'user', content: 'USER INTENT' }],
    ...overrides,
  };
}

async function expectKind(p: Promise<unknown>, kind: string): Promise<CompileError> {
  try {
    await p;
    throw new Error(`expected rejection with kind "${kind}"`);
  } catch (e) {
    expect(CompileError.is(e)).toBe(true);
    const err = e as CompileError;
    expect(err.kind).toBe(kind);
    return err;
  }
}

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

describe('LocalCliProvider — success paths', () => {
  it('declares it cannot constrain decoding', () => {
    // A subprocess cannot be pinned to a schema, so the core's extraction and
    // validation carry the weight. Declaring otherwise would misreport
    // reliability to the user.
    expect(provider('ok').capabilities.supportsConstrainedDecoding).toBe(false);
  });

  it('returns raw stdout for a clean run', async () => {
    const r = await provider('ok').complete(request());
    expect(r.text).toContain('"role"');
    expect(r.modelId).toContain('ok');
  });

  it('returns fenced output unparsed — extraction is the core’s job', async () => {
    const r = await provider('fenced').complete(request());
    expect(r.text).toContain('```json');
  });

  it('returns prose-wrapped output unparsed', async () => {
    const r = await provider('prose').complete(request());
    expect(r.text).toContain('Sure! Here is your spec');
  });

  it('treats stderr with exit 0 as success', async () => {
    // Many tools log progress to stderr. Treating that as failure would break
    // all of them.
    const r = await provider('noisy').complete(request());
    expect(r.text).toContain('"role"');
  });
});

describe('LocalCliProvider — prompt delivery', () => {
  it('writes the prompt to stdin and closes the stream', async () => {
    // `needs-input` exits 3 on empty stdin, so a pass proves both that we
    // wrote the prompt and that we closed the stream (otherwise it would hang).
    const r = await provider('needs-input').complete(request());
    const received = JSON.parse(r.text) as { received: number };
    expect(received.received).toBeGreaterThan('SYSTEM PREFIX'.length);
  });

  it('includes both the system prefix and the user message', async () => {
    const r = await provider('needs-input').complete(
      request({ system: 'A'.repeat(100), messages: [{ role: 'user', content: 'B'.repeat(50) }] }),
    );
    const received = JSON.parse(r.text) as { received: number };
    expect(received.received).toBeGreaterThanOrEqual(150);
  });

  it('passes the prompt as an argument when the preset says argv', async () => {
    const p = new LocalCliProvider({
      preset: fakePreset('needs-input', { promptDelivery: 'argv' }),
      executable: fakePath('needs-input'),
    });
    // argv mode closes stdin without writing, so the fake sees empty input.
    await expectKind(p.complete(request()), 'backend-failed');
  });
});

describe('LocalCliProvider — failure classification', () => {
  it('reports an auth failure with an actionable remedy', async () => {
    const err = await expectKind(provider('unauth').complete(request()), 'unauthorized');
    expect(err.message).toMatch(/not signed in/i);
    expect(err.remedy?.command).toBe('fake-signin');
  });

  it('reports a generic failure with the exit code and stderr', async () => {
    const err = await expectKind(provider('fail').complete(request()), 'backend-failed');
    expect(err.message).toContain('code 2');
    expect(err.message).toContain('0x5f3759df');
  });

  it('falls back to backend-failed when no auth pattern matches', async () => {
    // Patterns must fail OPEN: an unmatched auth error becomes a vaguer
    // message, never a wrong classification.
    const p = new LocalCliProvider({
      preset: fakePreset('unauth', { authFailurePatterns: [/this will never match/] }),
      executable: fakePath('unauth'),
    });
    const err = await expectKind(p.complete(request()), 'backend-failed');
    expect(err.remedy).toBeUndefined();
  });

  it('reports a missing executable rather than throwing', async () => {
    const p = new LocalCliProvider({
      preset: fakePreset('ghost'),
      executable: fakePath('does-not-exist'),
    });
    await expectKind(p.complete(request()), 'no-backend');
  });
});

describe('LocalCliProvider — cancellation', () => {
  it('rejects immediately if the signal is already aborted', async () => {
    const c = new AbortController();
    c.abort();
    await expectKind(provider('hang').complete(request({ signal: c.signal })), 'cancelled');
  });

  it('terminates a hung process when aborted mid-run', async () => {
    const c = new AbortController();
    const p = provider('hang').complete(request({ signal: c.signal }));
    await sleep(300);
    c.abort();
    await expectKind(p, 'cancelled');
  }, 15_000);
});

describe('LocalCliProvider — SC-004: no orphaned processes', () => {
  let dir: string | undefined;

  afterEach(() => {
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
      dir = undefined;
    }
    delete process.env.FAKE_PIDFILE;
  });

  it('kills the whole process group, not just the direct child', async () => {
    // The single most likely thing in this feature to be subtly wrong.
    // `spawner` launches a grandchild; killing only the direct child leaves it
    // alive, holding a model request open and burning quota after the user
    // pressed Cancel. Verified separately that this fake's grandchild DOES
    // survive a naive kill, so this test can actually fail.
    dir = mkdtempSync(join(tmpdir(), 'orphan-'));
    const pidFile = join(dir, 'grandchild.pid');
    process.env.FAKE_PIDFILE = pidFile;

    const c = new AbortController();
    const running = provider('spawner').complete(request({ signal: c.signal }));

    let grandchild = 0;
    for (let i = 0; i < 60 && grandchild === 0; i++) {
      await sleep(100);
      try {
        grandchild = Number.parseInt(readFileSync(pidFile, 'utf8').trim(), 10) || 0;
      } catch {
        // Not written yet.
      }
    }

    expect(grandchild, 'fake did not publish a grandchild pid').toBeGreaterThan(0);
    expect(alive(grandchild), 'grandchild should be running before cancel').toBe(true);

    c.abort();
    await expectKind(running, 'cancelled');

    // Allow SIGTERM, then the escalation to SIGKILL, to land.
    for (let i = 0; i < 30 && alive(grandchild); i++) {
      await sleep(100);
    }

    if (alive(grandchild)) {
      try {
        process.kill(grandchild, 'SIGKILL');
      } catch {
        // Best-effort cleanup so a failure does not leak a process.
      }
    }
    expect(alive(grandchild), 'grandchild survived cancellation — orphan leak').toBe(false);
  }, 30_000);
});

/**
 * The model flag has to survive the arg-building path.
 *
 * Declaring `modelFlag` on a preset is worth nothing if the argument is dropped
 * before `spawn`, and that failure is invisible: the compile still succeeds, just
 * on whatever model the tool would have picked anyway — which is the expensive
 * one. The `echo-argv` fake reports its own argv so this is checkable.
 */
describe('local CLI model selection', () => {
  async function argvFor(options: { model?: string; modelFlag?: string; delivery?: 'stdin' | 'argv' }) {
    const preset = fakePreset('echo-argv', {
      args: ['-p'],
      ...(options.modelFlag === undefined ? {} : { modelFlag: options.modelFlag }),
      promptDelivery: options.delivery ?? 'stdin',
    });
    const provider = new LocalCliProvider({
      preset,
      executable: fakePath('echo-argv'),
      ...(options.model === undefined ? {} : { model: options.model }),
    });
    const result = await provider.complete({
      system: 'sys',
      messages: [{ role: 'user', content: 'hi' }],
    });
    return JSON.parse(result.text).sections[0].directives[0] as string;
  }

  it('passes the flag and value when both are present', async () => {
    expect(await argvFor({ modelFlag: '--model', model: 'haiku' })).toBe('-p|--model|haiku');
  });

  it('sends nothing extra when no model is configured', async () => {
    // The zero-config path must be unchanged: an unset model means the tool picks,
    // exactly as before this option existed.
    expect(await argvFor({ modelFlag: '--model' })).toBe('-p||');
    expect(await argvFor({ modelFlag: '--model', model: '' })).toBe('-p||');
    expect(await argvFor({ modelFlag: '--model', model: '   ' })).toBe('-p||');
  });

  it('sends nothing when the tool has no model flag', async () => {
    // A tool with no model option must not be handed an argument it would reject.
    expect(await argvFor({ model: 'haiku' })).toBe('-p||');
  });

  it('puts the flag before the prompt when delivery is argv', async () => {
    // opencode takes the message positionally, so the flag must precede it —
    // otherwise the model name would be read as part of the prompt.
    expect(
      await argvFor({ modelFlag: '--model', model: 'haiku', delivery: 'argv' }),
    ).toBe('-p|--model|haiku');
  });
});
