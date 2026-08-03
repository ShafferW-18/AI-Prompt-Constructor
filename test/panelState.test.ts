import { describe, expect, it } from 'vitest';
import {
  createPanelState,
  hasEdits,
  reduce,
} from '../src/core/panelState.js';
import type {
  CompileOutcome,
  InboundMessage,
  OutboundMessage,
  PanelEffect,
  PanelState,
} from '../src/core/panelState.js';
import { renderPrompt } from '../src/core/render.js';
import { resolvePreset } from '../src/core/target.js';
import { validSpec } from './helpers/fixtures.js';

/**
 * The panel protocol, driven directly.
 *
 * This is the coverage the adapter never had. `src/extension/panel.ts` imports
 * `vscode` and cannot run here, which is why the state logic moved into the core
 * (research D15) — and why these tests can drive it with plain objects, including
 * payloads no real webview would send.
 */

const INTENT = 'explain this codebase to a new team member';

function initial(overrides: Partial<PanelState> = {}): PanelState {
  return {
    ...createPanelState({
      presets: [{ id: 'claude-code', label: 'Claude Code', blurb: 'Agentic CLI.' }],
      defaultTargetId: 'claude-code',
      grounding: true,
      intent: INTENT,
    }),
    ...overrides,
  };
}

function outcome(over: Partial<CompileOutcome> = {}): CompileOutcome {
  return {
    spec: validSpec(),
    intent: INTENT,
    targetId: 'claude-code',
    providerLabel: 'Claude Code CLI',
    modelId: 'claude-opus-5',
    groundedNote: ' · grounded (42 files)',
    ...over,
  };
}

/** State with a compiled prompt already retained. */
function compiled(over: Partial<CompileOutcome> = {}): PanelState {
  return reduce(initial(), { type: 'compileSucceeded', outcome: outcome(over) }).state;
}

function run(state: PanelState, ...messages: InboundMessage[]): {
  state: PanelState;
  outbound: OutboundMessage[];
  effects: PanelEffect[];
} {
  let current = state;
  const outbound: OutboundMessage[] = [];
  const effects: PanelEffect[] = [];
  for (const message of messages) {
    const t = reduce(current, message);
    current = t.state;
    outbound.push(...t.outbound);
    effects.push(...t.effects);
  }
  return { state: current, outbound, effects };
}

function kinds(effects: PanelEffect[]): string[] {
  return effects.map((e) => e.kind);
}

function types(outbound: OutboundMessage[]): string[] {
  return outbound.map((m) => m.type);
}

describe('FR-001 — the specification is retained', () => {
  it('keeps the spec, the target it was compiled for, and the rendering', () => {
    const state = compiled();
    const target = resolvePreset('claude-code').target;

    expect(state.retained?.spec).toEqual(validSpec());
    expect(state.retained?.compiledTarget).toEqual(target);
    expect(state.retained?.renderedTarget).toEqual(target);
    expect(state.retained?.markdown).toBe(renderPrompt(validSpec(), target));
    expect(state.busy).toBe(false);
  });

  it('emits the rendering, its display blocks, and the spec for the editor', () => {
    const { outbound } = run(initial(), { type: 'compileSucceeded', outcome: outcome() });
    const result = outbound.find((m) => m.type === 'result');

    expect(result).toBeDefined();
    expect(result?.type === 'result' && result.display.body.length).toBeGreaterThan(0);
    expect(result?.type === 'result' && result.display.notes.length).toBeGreaterThan(0);
    expect(result?.type === 'result' && result.spec).toEqual(validSpec());
    expect(result?.type === 'result' && result.status).toContain('Claude Code');
    expect(result?.type === 'result' && result.status).toContain('claude-opus-5');
  });

  it('attributes the result to the target that produced it, not the current selection', () => {
    // The operator can move the dropdown while a 43s compile is in flight. Showing
    // a prompt captioned with a target that did not produce it is the exact
    // mislabelling US2 exists to remove.
    const mid = run(initial(), { type: 'retarget', targetId: 'gemini' }).state;
    const after = reduce(mid, { type: 'compileSucceeded', outcome: outcome() }).state;

    expect(after.retained?.compiledTarget).toEqual(resolvePreset('claude-code').target);
  });
});

describe('FR-004 to FR-006 — editing', () => {
  it('re-renders a valid edit with no model request', () => {
    const edited = validSpec({ role: 'You are a Principal Engineer.' });
    const { state, outbound, effects } = run(compiled(), { type: 'editSpec', spec: edited });

    expect(types(outbound)).toEqual(['rerendered']);
    // The whole point: nothing asks a backend for anything.
    expect(effects).toEqual([]);
    expect(state.retained?.spec).toEqual(edited);
    expect(state.retained?.markdown).toContain('Principal Engineer');
  });

  it('rejects an invalid edit and keeps the last valid rendering', () => {
    const before = compiled();
    const { state, outbound } = run(before, {
      type: 'editSpec',
      spec: validSpec({ role: '   ' }),
    });

    const rejected = outbound.find((m) => m.type === 'editRejected');
    expect(rejected?.type === 'editRejected' && rejected.field).toBe('role');
    expect(rejected?.type === 'editRejected' && rejected.message).toMatch(/^That edit/);

    // Untouched: no partial prompt is ever displayed.
    expect(state.retained?.spec).toEqual(before.retained?.spec);
    expect(state.retained?.markdown).toBe(before.retained?.markdown);
  });

  it('refuses to remove the last section, naming the field', () => {
    const { outbound } = run(compiled(), { type: 'editSpec', spec: validSpec({ sections: [] }) });
    const rejected = outbound.find((m) => m.type === 'editRejected');

    expect(rejected?.type === 'editRejected' && rejected.field).toBe('sections');
  });

  it('refuses a section left with no directives, naming that section', () => {
    const broken = validSpec({ sections: [{ heading: 'Only', directives: [] }] });
    const { outbound } = run(compiled(), { type: 'editSpec', spec: broken });
    const rejected = outbound.find((m) => m.type === 'editRejected');

    expect(rejected?.type === 'editRejected' && rejected.field).toBe('sections[0].directives');
  });

  it('recovers without a recompile once the field is refilled', () => {
    const { state, effects } = run(
      compiled(),
      { type: 'editSpec', spec: validSpec({ role: '' }) },
      { type: 'editSpec', spec: validSpec({ role: 'You are a Staff Engineer.' }) },
    );

    expect(effects).toEqual([]);
    expect(state.retained?.spec.role).toBe('You are a Staff Engineer.');
  });

  it('ignores an edit when nothing has been compiled', () => {
    const { state, outbound, effects } = run(initial(), { type: 'editSpec', spec: validSpec() });

    expect(state.retained).toBeUndefined();
    expect(outbound).toEqual([]);
    expect(effects).toEqual([]);
  });

  it('survives hostile payloads no webview would legitimately send', () => {
    // The webview is a trust boundary (contracts/panel-protocol.contract.md § 1).
    const hostile: unknown[] = [null, undefined, 42, 'text', [], { }, () => {}, new Date()];

    for (const spec of hostile) {
      const { state, outbound } = run(compiled(), { type: 'editSpec', spec });
      expect(types(outbound)).toEqual(['editRejected']);
      // And the retained prompt is never disturbed by a bad message.
      expect(state.retained?.markdown).toBe(compiled().retained?.markdown);
    }
  });

  it('is not fooled by a prototype-polluting payload', () => {
    const parsed = JSON.parse('{"__proto__":{"polluted":true}}') as Record<string, unknown>;
    run(compiled(), { type: 'editSpec', spec: { ...validSpec(), ...parsed } });

    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe('FR-008 — edits are not discarded silently', () => {
  it('does not warn when there is nothing to lose', () => {
    const { effects } = run(compiled(), { type: 'compile' });
    expect(kinds(effects)).toEqual(['start-compile']);
  });

  it('asks before a recompile replaces edited work', () => {
    const edited = run(compiled(), {
      type: 'editSpec',
      spec: validSpec({ role: 'Edited.' }),
    }).state;

    const { effects } = run(edited, { type: 'compile' });
    expect(kinds(effects)).toEqual(['confirm-replace']);
  });

  it('proceeds or aborts according to the answer', () => {
    const edited = run(compiled(), {
      type: 'editSpec',
      spec: validSpec({ role: 'Edited.' }),
    }).state;

    expect(kinds(run(edited, { type: 'replaceAnswer', proceed: true }).effects)).toEqual([
      'start-compile',
    ]);
    expect(run(edited, { type: 'replaceAnswer', proceed: false }).effects).toEqual([]);
  });

  it('stops counting an edit that was undone', () => {
    // Derived, not flagged: warning over an edit the operator already reverted
    // trains them to dismiss the dialog.
    const state = run(
      compiled(),
      { type: 'editSpec', spec: validSpec({ role: 'Edited.' }) },
      { type: 'editSpec', spec: validSpec() },
    ).state;

    expect(hasEdits(state)).toBe(false);
    expect(kinds(run(state, { type: 'compile' }).effects)).toEqual(['start-compile']);
  });

  it('reports no edits before anything is compiled', () => {
    expect(hasEdits(initial())).toBe(false);
  });
});

describe('FR-010 to FR-013 — target and intent changes', () => {
  it('re-renders for free across a dialect change on the same surface', () => {
    const { state, outbound, effects } = run(compiled(), { type: 'retarget', targetId: 'codex' });

    expect(effects).toEqual([]);
    const rerendered = outbound.find((m) => m.type === 'rerendered');
    expect(rerendered).toBeDefined();
    // Markdown dialect form, and the openai rendering differs from anthropic.
    expect(state.retained?.markdown).toContain('# Role');
    expect(state.retained?.markdown).not.toContain('<context>');
    // The compiled target must not move — staleness is judged against what shaped
    // the content, not the dialect it is formatted in.
    expect(state.retained?.compiledTarget).toEqual(resolvePreset('claude-code').target);
    expect(state.retained?.renderedTarget).toEqual(resolvePreset('codex').target);
    expect(state.stale).toBeUndefined();
  });

  it('leaves the rendering alone when the target is identical in both axes', () => {
    const before = compiled();
    const { state, outbound } = run(before, { type: 'retarget', targetId: 'cursor-agent' });

    expect(state.retained?.markdown).toBe(before.retained?.markdown);
    // The label still follows the selection, so the status is re-emitted.
    const rerendered = outbound.find((m) => m.type === 'rerendered');
    expect(rerendered?.type === 'rerendered' && rerendered.status).toContain('Claude Code');
  });

  it('marks stale across a surface change and does not re-render', () => {
    const before = compiled();
    const { state, outbound, effects } = run(before, { type: 'retarget', targetId: 'claude-ai' });

    expect(effects).toEqual([]);
    expect(types(outbound)).toEqual(['stale']);
    expect(state.stale?.reason).toBe('surface-changed');
    // The prompt on screen is unchanged: re-rendering it would tell a browser chat
    // to read files from disk.
    expect(state.retained?.markdown).toBe(before.retained?.markdown);
  });

  it('explains a surface change in capability terms', () => {
    const { state } = run(compiled(), { type: 'retarget', targetId: 'claude-ai' });

    expect(state.stale?.detail).toContain('read repository files');
    expect(state.stale?.detail).toContain('sees only the message it is given');
    expect(state.stale?.detail).not.toMatch(/claude|gemini|codex/i);
  });

  it('marks stale when the intent changes', () => {
    const { state, outbound } = run(compiled(), {
      type: 'intentChanged',
      intent: 'something else entirely',
    });

    expect(types(outbound)).toEqual(['stale']);
    expect(state.stale?.reason).toBe('intent-changed');
  });

  it('does not mark stale for surrounding whitespace alone', () => {
    const { state, outbound } = run(compiled(), { type: 'intentChanged', intent: `  ${INTENT}  ` });

    expect(state.stale).toBeUndefined();
    expect(types(outbound)).toContain('rerendered');
  });

  it('clears staleness when a compile completes', () => {
    const stale = run(compiled(), { type: 'retarget', targetId: 'claude-ai' }).state;
    expect(stale.stale).toBeDefined();

    const { state, outbound } = run(stale, {
      type: 'compileSucceeded',
      outcome: outcome({ targetId: 'claude-ai' }),
    });

    expect(state.stale).toBeUndefined();
    expect(types(outbound)).toContain('staleCleared');
  });

  it('ignores a target change before anything is compiled', () => {
    const { state, outbound } = run(initial(), { type: 'retarget', targetId: 'gemini' });

    expect(state.targetId).toBe('gemini');
    expect(outbound).toEqual([]);
  });

  it('falls back to the default rather than throwing on an unknown target id', () => {
    const { state } = run(initial(), { type: 'retarget', targetId: 'not-a-preset' });
    expect(state.targetId).toBe('claude-code');
  });
});

describe('FR-016 — Copy yields the renderer output', () => {
  it('copies the retained markdown, reflecting edits', () => {
    const edited = run(compiled(), {
      type: 'editSpec',
      spec: validSpec({ role: 'Edited role.' }),
    }).state;

    const { effects } = run(edited, { type: 'copy' });
    expect(effects).toHaveLength(1);
    expect(effects[0]?.kind === 'copy' && effects[0].text).toContain('Edited role.');
    expect(effects[0]?.kind === 'copy' && effects[0].text).toBe(edited.retained?.markdown);
  });

  it('copies the same text in either view', () => {
    const rendered = compiled();
    const source = run(rendered, { type: 'setView', view: 'source' }).state;

    const a = run(rendered, { type: 'copy' }).effects[0];
    const b = run(source, { type: 'copy' }).effects[0];

    expect(a?.kind === 'copy' && b?.kind === 'copy' && a.text === b.text).toBe(true);
  });

  it('is a no-op with nothing compiled, rather than clearing the clipboard', () => {
    expect(run(initial(), { type: 'copy' }).effects).toEqual([]);
  });

  it('ignores any text the webview attaches to a copy request', () => {
    // `copy` means "the prompt". If the webview could name its own text, a bug
    // there would put the wrong thing on the clipboard and FR-016 would hold only
    // by the webview's good behaviour.
    const state = compiled();
    const { effects } = run(state, { type: 'copy', text: 'not the prompt' } as never);

    expect(effects[0]?.kind === 'copy' && effects[0].text).toBe(state.retained?.markdown);
  });

  it('copies a remedy command through a separate message', () => {
    // The sign-in command from a CompileError.remedy is not the prompt, so it
    // needs its own route rather than overloading copy.
    const { effects } = run(compiled(), { type: 'copyText', text: 'claude' });

    expect(effects).toEqual([{ kind: 'copy', text: 'claude' }]);
  });

  it('does not copy empty text', () => {
    expect(run(compiled(), { type: 'copyText', text: '' }).effects).toEqual([]);
  });

  it('copies a remedy command even before anything is compiled', () => {
    // The commonest case: the first compile failed with "not signed in", so there
    // is no prompt yet and the command is the only thing worth copying.
    const { effects } = run(initial(), { type: 'copyText', text: 'codex login' });
    expect(effects).toEqual([{ kind: 'copy', text: 'codex login' }]);
  });
});

describe('FR-019 and FR-020 — progress', () => {
  it('reports each stage with its label', () => {
    const { state, outbound } = run(
      initial(),
      { type: 'compile' },
      { type: 'stage', stage: 'scanning-workspace' },
      { type: 'stage', stage: 'awaiting-model' },
    );

    const stages = outbound.filter((m) => m.type === 'stage');
    expect(stages).toHaveLength(2);
    expect(stages[0]?.type === 'stage' && stages[0].label).toBe('Reading the workspace');
    expect(stages[1]?.type === 'stage' && stages[1].label).toBe('Waiting on the model');
    expect(state.stage).toBe('awaiting-model');
  });

  it('keeps the last stage after a failure, so a stall stays attributable', () => {
    const { state } = run(
      initial(),
      { type: 'compile' },
      { type: 'stage', stage: 'awaiting-model' },
      { type: 'compileFailed', kind: 'timeout', message: 'no response in 120s' },
    );

    expect(state.stage).toBe('awaiting-model');
    expect(state.busy).toBe(false);
  });

  it('clears the stage on success', () => {
    const { state } = run(
      initial(),
      { type: 'compile' },
      { type: 'stage', stage: 'rendering' },
      { type: 'compileSucceeded', outcome: outcome() },
    );

    expect(state.stage).toBeUndefined();
  });
});

describe('failure and cancellation reporting', () => {
  it('offers a key only for the two causes a key can fix', () => {
    for (const kind of ['no-backend', 'unauthorized'] as const) {
      const { outbound } = run(initial(), { type: 'compileFailed', kind, message: 'x' });
      const error = outbound.find((m) => m.type === 'error');
      expect(error?.type === 'error' && error.offerKey, kind).toBe(true);
    }
    const { outbound } = run(initial(), { type: 'compileFailed', kind: 'timeout', message: 'x' });
    const error = outbound.find((m) => m.type === 'error');
    expect(error?.type === 'error' && error.offerKey).toBe(false);
  });

  it('offers the log for the causes where the staged log is the only clue', () => {
    for (const kind of ['timeout', 'unknown', 'network', 'backend-failed'] as const) {
      const { outbound } = run(initial(), { type: 'compileFailed', kind, message: 'x' });
      const error = outbound.find((m) => m.type === 'error');
      expect(error?.type === 'error' && error.offerLog, kind).toBe(true);
    }
  });

  it('leaves a previous result on screen when cancelled', () => {
    const before = compiled();
    const { state, outbound } = run(before, { type: 'compile' }, { type: 'compileCancelled' });

    expect(types(outbound)).toContain('cancelled');
    expect(state.retained?.markdown).toBe(before.retained?.markdown);
    expect(state.busy).toBe(false);
  });

  it('aborts the in-flight compile on cancel', () => {
    const { state, effects } = run(initial(), { type: 'compile' }, { type: 'cancel' });

    expect(kinds(effects)).toEqual(['start-compile', 'abort-compile']);
    expect(state.busy).toBe(false);
  });
});

describe('pass-through effects and initialisation', () => {
  it('sends the preset list and current selection on ready', () => {
    const { outbound } = run(initial(), { type: 'ready' });
    const init = outbound.find((m) => m.type === 'init');

    expect(init?.type === 'init' && init.presets).toHaveLength(1);
    expect(init?.type === 'init' && init.selectedTargetId).toBe('claude-code');
    expect(init?.type === 'init' && init.intent).toBe(INTENT);
    expect(init?.type === 'init' && init.view).toBe('rendered');
  });

  it.each([
    ['showLog', 'show-log'],
    ['addKey', 'prompt-for-key'],
    ['viewContext', 'show-collected-context'],
  ] as const)('%s asks the adapter to %s', (message, effect) => {
    expect(kinds(run(initial(), { type: message }).effects)).toEqual([effect]);
  });

  it('records the grounding toggle without side effects', () => {
    const { state, effects } = run(initial(), { type: 'groundingChanged', grounding: false });
    expect(state.grounding).toBe(false);
    expect(effects).toEqual([]);
  });

  it('passes the current grounding and intent to the compile it starts', () => {
    const { effects } = run(
      initial(),
      { type: 'groundingChanged', grounding: false },
      { type: 'intentChanged', intent: 'a new request' },
      { type: 'compile' },
    );

    const start = effects.find((e) => e.kind === 'start-compile');
    expect(start?.kind === 'start-compile' && start.grounding).toBe(false);
    expect(start?.kind === 'start-compile' && start.intent).toBe('a new request');
  });
});

describe('purity', () => {
  it('never mutates the state it was given', () => {
    const before = compiled();
    const snapshot = JSON.parse(JSON.stringify(before)) as unknown;

    run(
      before,
      { type: 'editSpec', spec: validSpec({ role: 'Edited.' }) },
      { type: 'retarget', targetId: 'codex' },
      { type: 'intentChanged', intent: 'different' },
      { type: 'setView', view: 'source' },
      { type: 'compile' },
    );

    expect(JSON.parse(JSON.stringify(before))).toEqual(snapshot);
  });

  it('produces the same transition for the same input', () => {
    const state = compiled();
    const a = reduce(state, { type: 'retarget', targetId: 'codex' });
    const b = reduce(state, { type: 'retarget', targetId: 'codex' });

    expect(b).toEqual(a);
  });
});
