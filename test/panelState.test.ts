import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  createPanelState,
  hasEdits,
  reduce,
} from '../src/core/panelState.js';
import type {
  BackendDisplay,
  BackendState,
  CompileOutcome,
  InboundMessage,
  OutboundMessage,
  PanelEffect,
  PanelState,
} from '../src/core/panelState.js';
import { renderPrompt } from '../src/core/render.js';
import { createSavedPrompt, putSavedPrompt, emptyPromptLibrary } from '../src/core/promptLibrary.js';
import { attachmentFingerprint, createAttachment } from '../src/core/contextAttachments.js';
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

describe('feature 005 — saved prompt library', () => {
  const saved = createSavedPrompt(
    {
      name: 'Saved review',
      spec: validSpec({ role: 'Saved role' }),
      intent: 'saved intent',
      target: resolvePreset('chatgpt').target,
      targetPresetId: 'chatgpt',
      provenance: { providerLabel: 'Editor model', modelId: 'gpt' },
    },
    { id: 'saved-1', now: '2026-08-04T12:00:00.000Z' },
  );

  function withLibrary(state: PanelState = compiled()): PanelState {
    return { ...state, library: putSavedPrompt(emptyPromptLibrary(), saved) };
  }

  it('loads a saved prompt locally and restores intent and target', () => {
    const { state, outbound, effects } = run(withLibrary(), {
      type: 'loadPrompt',
      id: 'saved-1',
    });

    expect(effects).toEqual([]);
    expect(types(outbound)).toEqual(['setIntent', 'setTarget', 'result', 'staleCleared', 'library']);
    expect(state.intent).toBe('saved intent');
    expect(state.targetId).toBe('chatgpt');
    expect(state.retained?.spec.role).toBe('Saved role');
    expect(state.loadedPromptId).toBe('saved-1');
  });

  it('asks before loading over edits', () => {
    const edited = run(withLibrary(), {
      type: 'editSpec',
      spec: validSpec({ role: 'Unsaved role' }),
    }).state;
    const { state, effects } = run(edited, { type: 'loadPrompt', id: 'saved-1' });

    expect(kinds(effects)).toEqual(['confirm-load-prompt']);
    expect(state.retained?.spec.role).toBe('Unsaved role');
  });

  it('also protects changed intent and target from replacement', () => {
    const changedIntent = run(withLibrary(), { type: 'intentChanged', intent: 'new intent' }).state;
    expect(kinds(run(changedIntent, { type: 'loadPrompt', id: 'saved-1' }).effects)).toEqual([
      'confirm-load-prompt',
    ]);

    const changedTarget = run(withLibrary(), { type: 'retarget', targetId: 'codex' }).state;
    expect(kinds(run(changedTarget, { type: 'loadPrompt', id: 'saved-1' }).effects)).toEqual([
      'confirm-load-prompt',
    ]);
  });

  it('rejects unsolicited and stale confirmation answers', () => {
    expect(run(withLibrary(), { type: 'loadAnswer', id: 'saved-1', proceed: true }).state.loadedPromptId)
      .toBeUndefined();

    const edited = run(withLibrary(), {
      type: 'editSpec',
      spec: validSpec({ role: 'Unsaved role' }),
    }).state;
    const pending = run(edited, { type: 'loadPrompt', id: 'saved-1' }).state;
    const changedAgain = run(pending, { type: 'intentChanged', intent: 'changed after dialog' }).state;
    const answered = run(changedAgain, { type: 'loadAnswer', id: 'saved-1', proceed: true }).state;
    expect(answered.loadedPromptId).toBeUndefined();
    expect(answered.intent).toBe('changed after dialog');
  });

  it('updates a loaded entry by default and creates explicitly as new', () => {
    const loaded = run(withLibrary(), { type: 'loadPrompt', id: 'saved-1' }).state;
    expect(kinds(run(loaded, { type: 'savePrompt' }).effects)).toEqual(['update-saved-prompt']);
    expect(kinds(run(loaded, { type: 'savePromptAs' }).effects)).toEqual(['save-prompt-as']);
  });

  it('locks library actions until the host reports completion', () => {
    const saving = run(withLibrary(), { type: 'savePromptAs' }).state;
    expect(saving.libraryBusy).toBe(true);
    expect(run(saving, { type: 'loadPrompt', id: 'saved-1' }).effects).toEqual([]);
    expect(run(saving, { type: 'libraryOperationCancelled' }).state.libraryBusy).toBe(false);
  });

  it('saves the target currently rendered after a free retarget', () => {
    const retargeted = run(compiled(), { type: 'retarget', targetId: 'codex' }).state;
    const effect = run(retargeted, { type: 'savePromptAs' }).effects[0];
    expect(effect?.kind === 'save-prompt-as' && effect.content.target).toEqual(
      resolvePreset('codex').target,
    );
  });

  it('requests host-owned rename and delete by known ID only', () => {
    expect(kinds(run(withLibrary(), { type: 'renamePrompt', id: 'saved-1' }).effects)).toEqual([
      'rename-saved-prompt',
    ]);
    expect(kinds(run(withLibrary(), { type: 'deletePrompt', id: 'saved-1' }).effects)).toEqual([
      'delete-saved-prompt',
    ]);
    expect(run(withLibrary(), { type: 'deletePrompt', id: 'hostile' }).effects).toEqual([]);
  });

  it('disables mutations while compiling or when storage is read-only', () => {
    expect(run(withLibrary({ ...compiled(), busy: true }), { type: 'savePrompt' }).effects).toEqual([]);
    expect(
      run(withLibrary({ ...compiled(), libraryWritable: false }), { type: 'deletePrompt', id: 'saved-1' })
        .effects,
    ).toEqual([]);
  });
});

describe('feature 006 — explicit context attachments', () => {
  const attachment = createAttachment({
    id: 'selection',
    kind: 'selection',
    sourceUri: 'file:///repo/src/a.ts',
    displayPath: 'src/a.ts',
    languageId: 'typescript',
    content: 'const answer = 42;',
    documentVersion: 1,
    range: { start: { line: 0, character: 0 }, end: { line: 0, character: 18 } },
  });

  function capture(state: PanelState = initial()): PanelState {
    const requested = run(state, { type: 'attachSelection' }).state;
    return run(requested, {
      type: 'attachmentCaptured',
      requestId: requested.attachmentCaptureId,
      attachment,
    }).state;
  }

  it('requests host capture without accepting webview content', () => {
    expect(kinds(run(initial(), { type: 'attachSelection' }).effects)).toEqual([
      'capture-attachment',
    ]);
    expect(kinds(run(initial(), { type: 'attachCurrentFile' }).effects)).toEqual([
      'capture-attachment',
    ]);
  });

  it('stores host-captured content but sends only summaries to the webview', () => {
    const requested = run(initial(), { type: 'attachSelection' }).state;
    const { state, outbound } = run(requested, {
      type: 'attachmentCaptured',
      requestId: requested.attachmentCaptureId,
      attachment,
    });
    const message = outbound.find((candidate) => candidate.type === 'attachments');
    expect(state.attachments[0]?.content).toBe('const answer = 42;');
    expect(message?.type === 'attachments' && message.entries[0]).not.toHaveProperty('content');
    expect(message?.type === 'attachments' && message.entries[0]?.displayPath).toBe('src/a.ts');
  });

  it('freezes snapshots into compile effects', () => {
    const attached = capture();
    const effect = run(attached, { type: 'compile' }).effects[0];
    expect(effect?.kind === 'start-compile' && effect.attachments).toEqual([attachment]);
    expect(effect?.kind === 'start-compile' && effect.attachments).not.toBe(attached.attachments);
  });

  it('marks source changes stale without changing captured content', () => {
    const attached = capture();
    const { state } = run(attached, {
      type: 'attachmentSourceChanged',
      sourceUri: 'file:///repo/src/a.ts',
      documentVersion: 2,
    });
    expect(state.attachments[0]?.stale).toBe(true);
    expect(state.attachments[0]?.content).toBe(attachment.content);
  });

  it('marks a result stale when attachments change', () => {
    const base = reduce(initial(), {
      type: 'compileSucceeded',
      outcome: outcome({ attachmentFingerprint: '' }),
    }).state;
    const requested = run(base, { type: 'attachSelection' }).state;
    const { state, outbound } = run(requested, {
      type: 'attachmentCaptured',
      requestId: requested.attachmentCaptureId,
      attachment,
    });
    expect(state.stale?.reason).toBe('context-changed');
    expect(types(outbound)).toContain('stale');
  });

  it('clears context staleness when the attachment set returns to the compiled fingerprint', () => {
    const attached = capture();
    const succeeded = reduce(attached, {
      type: 'compileSucceeded',
      outcome: outcome({ attachmentFingerprint: attachmentFingerprint([attachment]) }),
    }).state;
    expect(run(succeeded, { type: 'removeAttachment', id: 'selection' }).state.stale?.reason).toBe(
      'context-changed',
    );
  });

  it('requests canonical inspection with frozen current inputs', () => {
    const attached = capture();
    const effect = run(attached, { type: 'inspectRequest' }).effects[0];
    expect(effect?.kind).toBe('inspect-request');
    expect(effect?.kind === 'inspect-request' && effect.attachments).toEqual([attachment]);
  });

  it('ignores stale and unsolicited host capture results', () => {
    const state = initial();
    expect(
      run(state, { type: 'attachmentCaptured', requestId: 99, attachment }).state.attachments,
    ).toEqual([]);
    const requested = run(state, { type: 'attachSelection' }).state;
    const superseded = run(requested, { type: 'removeAttachment', id: 'selection' }).state;
    expect(
      run(superseded, {
        type: 'attachmentCaptured',
        requestId: requested.attachmentCaptureId,
        attachment,
      }).state.attachments,
    ).toEqual([]);
  });

  it('keeps a compile result stale if attachments changed while it was running', () => {
    const attached = capture();
    const started = run(attached, { type: 'compile' });
    const removed = run(started.state, { type: 'removeAttachment', id: 'selection' }).state;
    const completed = run(removed, {
      type: 'compileSucceeded',
      outcome: outcome({ attachmentFingerprint: attachmentFingerprint([attachment]) }),
    }).state;
    expect(completed.stale?.reason).toBe('context-changed');
  });
});

describe('feature 007 — workflow context', () => {
  it('applies a recipe to empty state without compiling', () => {
    const { state, effects, outbound } = run(initial({ intent: '' }), {
      type: 'applyRecipe',
      id: 'review-changes',
    });
    expect(effects).toEqual([]);
    expect(state.intent).toContain('Git diff');
    expect(types(outbound)).toContain('recipeApplied');
    expect(kinds(effects)).not.toContain('start-compile');
  });

  it('confirms before replacing existing intent and ignores unknown recipes', () => {
    expect(kinds(run(initial(), { type: 'applyRecipe', id: 'debug-problems' }).effects)).toEqual([
      'confirm-apply-recipe',
    ]);
    expect(run(initial(), { type: 'applyRecipe', id: 'unknown' }).effects).toEqual([]);
  });

  it('suggests context but never captures it automatically', () => {
    const { outbound, effects } = run(initial({ intent: '' }), {
      type: 'applyRecipe',
      id: 'debug-problems',
    });
    const applied = outbound.find((message) => message.type === 'recipeApplied');
    expect(applied?.type === 'recipeApplied' && applied.suggestedAttachments).toEqual([
      'diagnostics',
    ]);
    expect(kinds(effects)).not.toContain('capture-diagnostics');
  });

  it('requests Git and diagnostics through host effects', () => {
    expect(kinds(run(initial(), { type: 'attachGitDiff' }).effects)).toEqual([
      'capture-git-diff',
    ]);
    expect(kinds(run(initial(), { type: 'attachDiagnostics' }).effects)).toEqual([
      'capture-diagnostics',
    ]);
  });

  it('marks generated attachments stale from matching host events', () => {
    const git = createAttachment({
      id: 'git-diff:file:///repo:staged', kind: 'git-diff', displayPath: 'repo',
      repositoryUri: 'file:///repo', repositoryLabel: 'repo', scope: 'staged',
      content: 'diff --git a/a b/a', changedFileCount: 1,
    });
    const diagnostics = createAttachment({
      id: 'diagnostics:workspace', kind: 'diagnostics', displayPath: 'Workspace',
      scope: 'workspace', content: 'ERROR a.ts:1:1-1:2\nbad', includedCount: 1,
      availableCount: 1, omittedCount: 0,
    }, [git]);
    const state = { ...initial(), attachments: [git, diagnostics] };
    const afterGit = run(state, { type: 'gitAttachmentSourceChanged', repositoryUri: 'file:///repo' }).state;
    expect(afterGit.attachments[0]?.stale).toBe(true);
    const afterProblems = run(afterGit, {
      type: 'diagnosticsAttachmentSourceChanged',
      uris: ['file:///repo/a.ts'],
      workspaceChanged: true,
    }).state;
    expect(afterProblems.attachments[1]?.stale).toBe(true);
  });
});

describe('FR-007 — edits survive the panel being hidden', () => {
  it('holds the edited specification in host state, not in the webview', () => {
    // This is what makes FR-007 true. `retainContextWhenHidden` keeps the webview
    // DOM alive, but the guarantee cannot rest on that alone: the operator's draft
    // lives in webview memory and the host is the side that owns the data.
    const edited = run(compiled(), {
      type: 'editSpec',
      spec: validSpec({ role: 'Survived hiding.' }),
    }).state;

    expect(edited.retained?.spec.role).toBe('Survived hiding.');
    expect(edited.retained?.markdown).toContain('Survived hiding.');
  });

  it('replays the edited prompt on ready, so a reloaded webview repopulates', () => {
    const edited = run(compiled(), {
      type: 'editSpec',
      spec: validSpec({ role: 'Survived a reload.' }),
    }).state;

    const { outbound } = run(edited, { type: 'ready' });
    const result = outbound.find((m) => m.type === 'result');

    // `backend` joins the replay: a reloaded webview must not come back blank about
    // what would compile next (feature 004, FR-001).
    expect(types(outbound)).toEqual(['init', 'backend', 'library', 'attachments', 'result']);
    // The *edited* spec, not the compiled one — otherwise a reload would silently
    // revert the operator's work.
    expect(result?.type === 'result' && result.spec.role).toBe('Survived a reload.');
    expect(result?.type === 'result' && result.markdown).toContain('Survived a reload.');
  });

  it('sends init and the backend when nothing has been compiled', () => {
    expect(types(run(initial(), { type: 'ready' }).outbound)).toEqual([
      'init',
      'backend',
      'library',
      'attachments',
    ]);
  });

  it('replays staleness too, so a reload does not hide a mismatch', () => {
    const stale = run(compiled(), { type: 'retarget', targetId: 'claude-ai' }).state;
    const { outbound } = run(stale, { type: 'ready' });

    expect(types(outbound)).toEqual([
      'init',
      'backend',
      'library',
      'attachments',
      'result',
      'stale',
    ]);
  });

  it('does not lose the dirty flag across a ready replay', () => {
    const edited = run(compiled(), {
      type: 'editSpec',
      spec: validSpec({ role: 'Edited.' }),
    }).state;
    const afterReady = run(edited, { type: 'ready' }).state;

    expect(hasEdits(afterReady)).toBe(true);
    expect(kinds(run(afterReady, { type: 'compile' }).effects)).toEqual(['confirm-replace']);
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
    ['viewContext', 'inspect-request'],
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

describe('FR-006 — every reportable field is one the editor can mark', () => {
  /**
   * The link this covers is easy to break and invisible when broken.
   *
   * `parsePromptSpec` reports a path; the editor marks the input whose
   * `data-field` matches. If validation gains a path the editor never renders, the
   * operator gets an error naming a field they cannot see and no highlight — which
   * looks like the panel simply ignoring them.
   *
   * So: provoke every distinct failure shape, normalise the indices, and check the
   * editor has a template for each.
   */
  const editorSource = readFileSync(join(process.cwd(), 'media', 'panel.js'), 'utf8');

  /** Every way an operator edit can be rejected, with the path it should report. */
  const breakages: Array<[string, unknown]> = [
    ['title', validSpec({ title: '' })],
    ['role', validSpec({ role: '' })],
    ['task', validSpec({ task: '' })],
    ['objective', validSpec({ objective: '' })],
    ['context[i]', validSpec({ context: [42 as unknown as string] })],
    ['constraints[i]', validSpec({ constraints: [42 as unknown as string] })],
    ['sections', validSpec({ sections: [] })],
    ['sections[i].heading', validSpec({ sections: [{ heading: '', directives: ['a'] }] })],
    ['sections[i].directives', validSpec({ sections: [{ heading: 'H', directives: [] }] })],
    [
      'sections[i].directives[i]',
      validSpec({ sections: [{ heading: 'H', directives: [7 as unknown as string] }] }),
    ],
    ['outputFormat.medium', validSpec({ outputFormat: { medium: '', structure: [], tone: '' } })],
    [
      'outputFormat.structure[i]',
      validSpec({
        outputFormat: { medium: 'M', structure: [1 as unknown as string], tone: '' },
      }),
    ],
    ['notes[i].label', validSpec({ notes: [{ label: '', body: 'b' }] })],
    ['notes[i].body', validSpec({ notes: [{ label: 'l', body: '' }] })],
  ];

  /** The substring the editor must contain to be able to mark that shape. */
  const template: Record<string, string> = {
    title: "'title'",
    role: "'role'",
    task: "'task'",
    objective: "'objective'",
    'context[i]': "'context'",
    'constraints[i]': "'constraints'",
    sections: "'sections'",
    'sections[i].heading': "].heading'",
    'sections[i].directives': "].directives'",
    'sections[i].directives[i]': "].directives'",
    'outputFormat.medium': "'outputFormat.medium'",
    'outputFormat.structure[i]': "'outputFormat.structure'",
    'notes[i].label': "].label'",
    'notes[i].body': "].body'",
  };

  it.each(breakages)('%s is the reported path', (expected, spec) => {
    const { outbound } = run(compiled(), { type: 'editSpec', spec });
    const rejected = outbound.find((m) => m.type === 'editRejected');

    expect(rejected, 'the edit should have been rejected').toBeDefined();
    const field = rejected?.type === 'editRejected' ? rejected.field : undefined;
    // Indices normalised: the shape is what matters, not which entry broke.
    expect(field?.replace(/\[\d+\]/g, '[i]')).toBe(expected);
  });

  it.each(breakages)('%s has a matching data-field in the editor', (expected) => {
    expect(
      editorSource.includes(template[expected] ?? ' '),
      `media/panel.js has no data-field template for ${expected}, so a rejection ` +
        'naming it would highlight nothing and the operator would see an error ' +
        'against a field they cannot find (FR-006).',
    ).toBe(true);
  });

  it('the editor renders a control for every field of the specification', () => {
    // Nine parts, per FR-002. Missing one means it can be neither seen nor edited.
    for (const field of [
      "'title'",
      "'role'",
      "'task'",
      "'objective'",
      "'context'",
      "'sections'",
      "'outputFormat.medium'",
      "'outputFormat.structure'",
      "'outputFormat.tone'",
      "'constraints'",
      "'notes'",
    ]) {
      expect(editorSource.includes(field), `${field} is not editable`).toBe(true);
    }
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

/**
 * FR-001 to FR-005 — what would compile, before it does.
 *
 * The reducer's job here is small but the distinctions are the whole point:
 * "resolving" is not "unavailable", "defers to the tool" is not "no model", and the
 * pre-compile display must not contradict the post-compile status line.
 */
describe('FR-001 to FR-005 — the backend display', () => {
  function ready(over: Partial<BackendDisplay> = {}): BackendState {
    return {
      kind: 'ready',
      display: {
        backendId: 'local-cli',
        label: 'Claude Code CLI',
        model: 'sonnet',
        selectsModel: true,
        resolvedAutomatically: true,
        ...over,
      },
    };
  }

  it('starts out resolving rather than empty or unavailable', () => {
    // Resolution is asynchronous and must never block the panel opening, so the
    // initial state has to be distinguishable from "nothing can answer".
    expect(initial().backend).toEqual({ kind: 'resolving' });
  });

  it('publishes a resolved backend to the webview', () => {
    const { state, outbound } = run(initial(), { type: 'backendResolved', backend: ready() });

    expect(types(outbound)).toEqual(['backend']);
    expect(state.backend).toEqual(ready());
  });

  it('carries the model, and distinguishes deferring from selecting none', () => {
    // Three different states that a naive boolean would collapse.
    const withModel = run(initial(), { type: 'backendResolved', backend: ready() }).state.backend;
    const deferring = run(initial(), {
      type: 'backendResolved',
      backend: ready({ model: undefined, selectsModel: true }),
    }).state.backend;
    const selectsNone = run(initial(), {
      type: 'backendResolved',
      backend: ready({ model: undefined, selectsModel: false }),
    }).state.backend;

    expect(withModel.kind === 'ready' && withModel.display.model).toBe('sonnet');
    expect(deferring.kind === 'ready' && deferring.display.selectsModel).toBe(true);
    expect(deferring.kind === 'ready' && deferring.display.model).toBeUndefined();
    expect(selectsNone.kind === 'ready' && selectsNone.display.selectsModel).toBe(false);
  });

  it('records that an automatic preference was resolved, not merely configured', () => {
    // FR-003: "auto" describes an ordering, not an outcome, so the panel must be able
    // to say which backend that ordering actually landed on.
    const auto = ready({ resolvedAutomatically: true });
    const forced = ready({ resolvedAutomatically: false });
    expect(auto.kind === 'ready' && auto.display.resolvedAutomatically).toBe(true);
    expect(forced.kind === 'ready' && forced.display.resolvedAutomatically).toBe(false);
  });

  it('reports what was tried when nothing can answer', () => {
    const unavailable: BackendState = {
      kind: 'unavailable',
      message: 'No backend is available.',
      tried: ['a local AI CLI', "your editor's models", 'the Anthropic API'],
    };
    const { state, outbound } = run(initial(), { type: 'backendResolved', backend: unavailable });

    expect(types(outbound)).toEqual(['backend']);
    expect(state.backend.kind).toBe('unavailable');
    expect(state.backend.kind === 'unavailable' && state.backend.tried).toHaveLength(3);
  });

  it('replays the backend on ready, so a reloaded webview is not blank', () => {
    const resolved = run(initial(), { type: 'backendResolved', backend: ready() }).state;
    const { outbound } = run(resolved, { type: 'ready' });

    const replayed = outbound.find((m) => m.type === 'backend');
    expect(replayed?.type === 'backend' && replayed.backend).toEqual(ready());
  });

  it('agrees with the status line about which backend served a prompt', () => {
    // FR-005. The pre-compile display and the post-compile status must not contradict
    // each other — they are the same fact stated twice, and a reader will notice.
    const label = 'Claude Code CLI';
    const withBackend = run(initial(), {
      type: 'backendResolved',
      backend: ready({ label }),
    }).state;
    const { outbound } = run(withBackend, {
      type: 'compileSucceeded',
      outcome: outcome({ providerLabel: label }),
    });

    const result = outbound.find((m) => m.type === 'result');
    expect(result?.type === 'result' && result.status).toContain(label);
  });

  it('a compile does not disturb the resolved backend', () => {
    const resolved = run(initial(), { type: 'backendResolved', backend: ready() }).state;
    const after = run(resolved, { type: 'compileSucceeded', outcome: outcome() }).state;

    expect(after.backend).toEqual(ready());
  });
});

/**
 * FR-006 to FR-014 — the pickers, requested but not decided, by the webview.
 *
 * The reducer's whole job here is to turn a payload-free request into an effect that
 * names the setting it applies to. The webview sends no value, no setting key and no
 * scope (panel-protocol obligation 8), so these tests are mostly about what the
 * reducer *supplies* rather than what it passes through.
 */
describe('FR-006 to FR-014 — asking for a picker', () => {
  function readyWith(over: Partial<BackendDisplay> = {}): PanelState {
    return run(initial(), {
      type: 'backendResolved',
      backend: {
        kind: 'ready',
        display: {
          backendId: 'local-cli',
          label: 'Claude Code CLI',
          model: 'sonnet',
          selectsModel: true,
          resolvedAutomatically: true,
          ...over,
        },
      },
    }).state;
  }

  it('asks for the backend picker without deciding anything', () => {
    const { state, outbound, effects } = run(readyWith(), { type: 'chooseBackend' });

    expect(kinds(effects)).toEqual(['choose-backend']);
    // No optimistic update: the panel moves when the configuration change lands, so a
    // dismissed picker leaves the row exactly as it was (FR-012, FR-013).
    expect(outbound).toEqual([]);
    expect(state).toEqual(readyWith());
  });

  it('names the displayed backend when asking for the model picker', () => {
    // The setting to edit is the one belonging to the backend on screen. Re-resolving
    // in the adapter could pick a different one and edit a setting nobody can see.
    const { effects } = run(readyWith(), { type: 'chooseModel' });

    expect(effects).toEqual([{ kind: 'choose-model', backendId: 'local-cli' }]);
  });

  it('names no backend when the resolved one selects no model', () => {
    // Not the same as "no model configured". There is no setting to write, so the
    // picker must report that rather than offer a choice that would be ignored.
    const { effects } = run(readyWith({ selectsModel: false }), { type: 'chooseModel' });

    expect(effects).toEqual([{ kind: 'choose-model', backendId: undefined }]);
  });

  it('names no backend while resolution is still in flight', () => {
    expect(run(initial(), { type: 'chooseModel' }).effects).toEqual([
      { kind: 'choose-model', backendId: undefined },
    ]);
  });

  it('names no backend when nothing can answer', () => {
    const unavailable = run(initial(), {
      type: 'backendResolved',
      backend: { kind: 'unavailable', message: 'Nothing available.', tried: ['a local AI CLI'] },
    }).state;

    expect(run(unavailable, { type: 'chooseModel' }).effects).toEqual([
      { kind: 'choose-model', backendId: undefined },
    ]);
  });

  it('asks for the extension settings and changes nothing (FR-014)', () => {
    const { state, outbound, effects } = run(readyWith(), { type: 'openSettings' });

    expect(kinds(effects)).toEqual(['open-settings']);
    expect(outbound).toEqual([]);
    expect(state).toEqual(readyWith());
  });

  it('does not disturb a compiled prompt by opening a picker', () => {
    // The pickers are orthogonal to the prompt. Losing an edited specification to a
    // settings change would be a far worse defect than the one being fixed.
    const before = compiled();
    const after = run(before, { type: 'chooseBackend' }, { type: 'chooseModel' }, {
      type: 'openSettings',
    }).state;

    expect(after).toEqual(before);
  });
});
