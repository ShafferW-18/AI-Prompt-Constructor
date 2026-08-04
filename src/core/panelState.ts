/**
 * The panel's state transitions, as a pure function.
 *
 * ## Why this is in the core
 *
 * `src/extension/panel.ts` imports `vscode`, which does not exist in the test
 * environment, so **nothing placed there can be unit tested** — which is why the
 * existing adapter has no test file. Feature 003 adds substantially more state
 * than the panel holds today: a retained specification, the specification as
 * compiled, the target compiled against versus rendered for, and enough history
 * that a bad edit leaves the last good rendering on screen. Left in the adapter,
 * all of it would be permanently unverifiable, against Principle VI.
 *
 * So the state lives here and the adapter shrinks to performing effects.
 *
 * ## Effects are returned, never performed
 *
 * A reducer that called `vscode.window.showWarningMessage` would import `vscode`
 * into `src/core/` and fail Principle I unconditionally. Returning
 * `{ kind: 'confirm-replace' }` keeps the decision testable and leaves the dialog
 * to the adapter, which is the only thing that should know a dialog exists.
 *
 * A consequence worth naming: confirming a destructive replace is two transitions
 * rather than an `await`. The reducer emits the effect, the adapter asks, and the
 * answer arrives back as an inbound message. More ceremony, and the reason FR-008
 * can be tested at all.
 *
 * ## The webview is a trust boundary
 *
 * Inbound messages are untrusted input. `editSpec` carries `unknown` and is
 * revalidated by `parsePromptSpec` on every message with no fast path, because
 * Principle III requires validation wherever a specification crosses a boundary
 * and this is now one of those boundaries.
 */

import { parseDisplayDocument } from './display.js';
import type { DisplayDocument } from './display.js';
import { emptyPromptLibrary } from './promptLibrary.js';
import type { PromptLibrary, SavedPrompt, SavedPromptContent } from './promptLibrary.js';
import {
  attachmentFingerprint,
  attachmentSummary,
  isTextAttachment,
  replaceAttachment,
} from './contextAttachments.js';
import type {
  AttachmentSummary,
  ContextAttachment,
  TextAttachment,
  TextAttachmentKind,
  GitDiffAttachment,
  DiagnosticsAttachment,
} from './contextAttachments.js';
import { findWorkflowRecipe, WORKFLOW_RECIPES } from './workflowRecipes.js';
import type { WorkflowRecipeId } from './workflowRecipes.js';
import { renderPromptParts } from './render.js';
import { EDIT_SUBJECT, parsePromptSpec } from './schema.js';
import type { PromptSpec } from './schema.js';
import { explainStaleness, freshness } from './staleness.js';
import type { StaleReason } from './staleness.js';
import { PANEL_STAGE_ORDER, stageLabel } from './stageLabel.js';
import type { PanelStage } from './stageLabel.js';
import { TARGET_PRESETS, resolvePreset } from './target.js';
import type { Target } from './target.js';
import { CompileError } from './providers/types.js';
import type { CompileErrorKind, CompileRemedy } from './providers/types.js';

/** Which projection of the prompt the operator is looking at. */
export type OutputView = 'rendered' | 'source';

/**
 * What would compile the next prompt.
 *
 * Held so the panel can answer "which backend will answer, and with which model?"
 * *before* a compile rather than after one — the current state requires waiting a
 * median of 43.3s on the local CLI path to find out (feature 004, US1).
 */
export interface BackendDisplay {
  /** Backend id, so the model picker can look up what to offer without branching. */
  backendId: string;
  /** e.g. "Claude Code CLI". */
  label: string;
  /** The model it would use, or undefined when it defers to the tool's own choice. */
  model: string | undefined;
  /**
   * Whether this backend selects a model at all.
   *
   * Distinct from `model === undefined`, which means "selects one, but defers". A
   * backend that selects none must not be offered a model picker whose result would
   * be ignored.
   */
  selectsModel: boolean;
  /** True when the preference was automatic and this is the resolved outcome. */
  resolvedAutomatically: boolean;
}

export type BackendState =
  /** Resolution has not finished. Never blocks the panel opening (SC-007). */
  | { kind: 'resolving' }
  | { kind: 'ready'; display: BackendDisplay }
  /** Nothing can answer. FR-004 requires saying what was tried. */
  | { kind: 'unavailable'; message: string; tried: string[] };

/**
 * The backend whose model setting a picker would edit, if any.
 *
 * Three cases collapse to `undefined`, and all three should: resolution has not
 * finished, nothing can answer, or the resolved backend selects no model. In none of
 * them is there a model setting to write, so the picker reports rather than offers.
 */
export function modelBackendId(backend: BackendState): string | undefined {
  if (backend.kind !== 'ready') return undefined;
  return backend.display.selectsModel ? backend.display.backendId : undefined;
}

/**
 * A compiled prompt and everything needed to reason about it afterwards.
 *
 * `compiledTarget` and `renderedTarget` are separate, and the distinction is
 * load-bearing. A free re-render advances `renderedTarget` and leaves
 * `compiledTarget` alone, because staleness must keep being judged against the
 * target whose *guidance shaped the content*, not the dialect the text happens to
 * be formatted in. Collapsing them would make a same-surface re-render look like a
 * fresh compile, and a later surface change would then be measured from the wrong
 * baseline.
 */
export interface RetainedPrompt {
  /** Current specification: as compiled, or as edited since. */
  spec: PromptSpec;
  /** As the model produced it. Kept only to answer "has this been edited?". */
  compiledSpec: PromptSpec;
  compiledIntent: string;
  compiledTarget: Target;
  renderedTarget: Target;
  /** Exact renderer output. What Copy places on the clipboard (FR-016). */
  markdown: string;
  display: DisplayDocument;
  providerLabel: string;
  modelId: string;
  /** Trailing status detail, e.g. grounding summary. */
  groundedNote: string;
  attachmentFingerprint: string;
}

export interface PanelState {
  /** Supplied by the host, which is the only layer that knows the preset list. */
  presets: PresetSummary[];
  intent: string;
  targetId: string;
  grounding: boolean;
  view: OutputView;
  busy: boolean;
  /** What would compile next. Resolved asynchronously by the adapter. */
  backend: BackendState;
  stage: PanelStage | undefined;
  retained: RetainedPrompt | undefined;
  stale: { reason: StaleReason; detail: string } | undefined;
  library: PromptLibrary;
  libraryWritable: boolean;
  libraryWarnings: string[];
  loadedPromptId: string | undefined;
  libraryBusy: boolean;
  pendingLoad: { id: string; fingerprint: string } | undefined;
  attachments: ContextAttachment[];
  attachmentCaptureId: number;
  pendingRecipe: { id: WorkflowRecipeId; fingerprint: string } | undefined;
}

export interface CompileOutcome {
  spec: PromptSpec;
  intent: string;
  targetId: string;
  providerLabel: string;
  modelId: string;
  groundedNote: string;
  attachmentFingerprint?: string | undefined;
}

export type InboundMessage =
  | { type: 'ready' }
  | { type: 'compile' }
  | { type: 'cancel' }
  | { type: 'copy' }
  /**
   * Copy something that is not the prompt — the sign-in command a `remedy`
   * suggests. Separate from `copy` because `copy` deliberately ignores any text
   * the webview sends and uses the retained markdown, which is what makes FR-016
   * hold; routing a remedy through it would put the prompt on the clipboard.
   */
  | { type: 'copyText'; text: string }
  | { type: 'viewContext' }
  | { type: 'attachSelection' }
  | { type: 'attachCurrentFile' }
  | { type: 'attachFiles' }
  | { type: 'attachGitDiff' }
  | { type: 'attachDiagnostics' }
  | { type: 'refreshAttachment'; id: string }
  | { type: 'removeAttachment'; id: string }
  | { type: 'inspectRequest' }
  | { type: 'attachmentCaptured'; requestId: number; attachment: ContextAttachment }
  | { type: 'attachmentsCaptured'; requestId: number; attachments: ContextAttachment[] }
  | { type: 'attachmentSourceChanged'; sourceUri: string; documentVersion: number }
  | { type: 'gitAttachmentSourceChanged'; repositoryUri: string }
  | { type: 'diagnosticsAttachmentSourceChanged'; uris: string[]; workspaceChanged: boolean }
  | { type: 'attachmentFailed'; requestId: number; message: string }
  | { type: 'applyRecipe'; id: string }
  | { type: 'recipeAnswer'; id: string; proceed: boolean }
  | { type: 'showLog' }
  | { type: 'addKey' }
  | { type: 'intentChanged'; intent: string }
  | { type: 'groundingChanged'; grounding: boolean }
  | { type: 'retarget'; targetId: string }
  | { type: 'setView'; view: OutputView }
  | { type: 'editSpec'; spec: unknown }
  /** The operator's answer to a `confirm-replace` effect. */
  | { type: 'replaceAnswer'; proceed: boolean }
  /** Change what compiles, or reach the rest of the settings (004 US2, US3). */
  | { type: 'chooseBackend' }
  | { type: 'chooseModel' }
  | { type: 'openSettings' }
  | { type: 'savePrompt' }
  | { type: 'savePromptAs' }
  | { type: 'loadPrompt'; id: string }
  | { type: 'renamePrompt'; id: string }
  | { type: 'deletePrompt'; id: string }
  | { type: 'loadAnswer'; id: string; proceed: boolean }
  | {
      type: 'libraryChanged';
      library: PromptLibrary;
      loadedPromptId?: string | undefined;
      message?: string | undefined;
    }
  | { type: 'libraryFailed'; message: string }
  | { type: 'libraryOperationCancelled' }
  /** Adapter events. The compile itself is async and lives in the adapter. */
  | { type: 'backendResolved'; backend: BackendState }
  | { type: 'stage'; stage: PanelStage }
  | { type: 'compileSucceeded'; outcome: CompileOutcome }
  | { type: 'compileFailed'; kind: CompileErrorKind; message: string; remedy?: CompileRemedy }
  | { type: 'compileCancelled' };

export interface PresetSummary {
  id: string;
  label: string;
  blurb: string;
}

export type OutboundMessage =
  | {
      type: 'init';
      presets: PresetSummary[];
      selectedTargetId: string;
      grounding: boolean;
      intent: string;
      view: OutputView;
      /**
       * The compile pipeline, in order, with labels.
       *
       * Sent so the progress display can lay out the whole sequence and show
       * position within it, without the webview holding a copy of the stage
       * vocabulary that could drift from the engine's (FR-021).
       */
      stages: Array<{ id: PanelStage; label: string }>;
      recipes: Array<{
        id: WorkflowRecipeId;
        label: string;
        description: string;
        suggestedAttachments: string[];
      }>;
    }
  | { type: 'compiling' }
  | { type: 'backend'; backend: BackendState }
  | { type: 'stage'; stage: PanelStage; label: string }
  | {
      type: 'result';
      markdown: string;
      display: DisplayDocument;
      spec: PromptSpec;
      status: string;
      /** Hover detail: target axes, backend, and full model identifier. */
      statusDetail: string;
    }
  | {
      type: 'rerendered';
      markdown: string;
      display: DisplayDocument;
      status: string;
      statusDetail: string;
      targetId: string;
    }
  | { type: 'stale'; reason: StaleReason; detail: string }
  | { type: 'staleCleared' }
  | { type: 'editRejected'; message: string; field: string | undefined }
  | { type: 'view'; view: OutputView }
  | { type: 'cancelled' }
  | {
      type: 'library';
      entries: Array<{ id: string; name: string; updatedAt: string }>;
      loadedPromptId: string | undefined;
      writable: boolean;
      warnings: string[];
      busy: boolean;
    }
  | { type: 'libraryNotice'; message: string; error: boolean }
  | { type: 'setIntent'; intent: string }
  | { type: 'setTarget'; targetId: string }
  | { type: 'attachments'; entries: AttachmentSummary[] }
  | { type: 'attachmentNotice'; message: string; error: boolean }
  | { type: 'requestInspection'; content: string }
  | { type: 'recipeApplied'; id: WorkflowRecipeId; suggestedAttachments: string[] }
  | {
      type: 'error';
      kind: CompileErrorKind;
      message: string;
      offerKey: boolean;
      offerLog: boolean;
      remedy: CompileRemedy | null;
    };

export type PanelEffect =
  | {
      kind: 'start-compile';
      intent: string;
      targetId: string;
      grounding: boolean;
      attachments: readonly ContextAttachment[];
    }
  | { kind: 'abort-compile' }
  | { kind: 'copy'; text: string }
  | { kind: 'show-log' }
  | { kind: 'prompt-for-key' }
  | { kind: 'show-collected-context' }
  | {
      kind: 'capture-attachment';
      requestId: number;
      attachmentKind: TextAttachmentKind;
      refresh: TextAttachment | undefined;
    }
  | { kind: 'capture-files'; requestId: number }
  | { kind: 'capture-git-diff'; requestId: number; refresh: GitDiffAttachment | undefined }
  | { kind: 'capture-diagnostics'; requestId: number; refresh: DiagnosticsAttachment | undefined }
  | {
      kind: 'inspect-request';
      intent: string;
      targetId: string;
      grounding: boolean;
      attachments: readonly ContextAttachment[];
    }
  /** Ask before a recompile discards hand-made edits (FR-008). */
  | { kind: 'confirm-replace' }
  /** Open the editor's own picker for the compiling backend (004 FR-006). */
  | { kind: 'choose-backend' }
  /**
   * Open the model picker for the backend currently shown.
   *
   * The id is carried rather than re-resolved so the picker edits the setting for the
   * backend the panel is *displaying*. `undefined` means the active backend selects no
   * model — or none is resolved yet — and the picker says so instead of offering a
   * choice that would be ignored (004 FR-007).
   */
  | { kind: 'choose-model'; backendId: string | undefined }
  /** Open the editor's settings, filtered to this extension (004 FR-014). */
  | { kind: 'open-settings' }
  | { kind: 'save-prompt-as'; content: SavedPromptContent; suggestedName: string }
  | { kind: 'update-saved-prompt'; id: string; content: Omit<SavedPromptContent, 'name'> }
  | { kind: 'rename-saved-prompt'; id: string; currentName: string }
  | { kind: 'delete-saved-prompt'; id: string; name: string }
  | { kind: 'confirm-load-prompt'; id: string; name: string }
  | { kind: 'confirm-apply-recipe'; id: WorkflowRecipeId; label: string };

export interface PanelTransition {
  state: PanelState;
  outbound: OutboundMessage[];
  effects: PanelEffect[];
}

export interface PanelInit {
  presets: PresetSummary[];
  grounding: boolean;
  intent: string;
  library?: PromptLibrary;
  libraryWritable?: boolean;
  libraryWarnings?: string[];
}

/**
 * The starting state.
 *
 * The initial target is the built-in fallback, not a configured one. There used to be a
 * `defaultTarget` setting, and it was inert: the webview restores its remembered target
 * ahead of whatever the host sends, so once the panel had been opened once the setting
 * had no observable effect. Two mechanisms for one decision, with the documented one
 * losing — so the remembered target is now the only mechanism, and this is what it
 * falls back to when nothing is remembered (004 FR-016).
 */
export function createPanelState(init: PanelInit): PanelState {
  return {
    presets: init.presets,
    intent: init.intent,
    targetId: resolvePreset(undefined).id,
    grounding: init.grounding,
    view: 'rendered',
    busy: false,
    backend: { kind: 'resolving' },
    stage: undefined,
    retained: undefined,
    stale: undefined,
    library: init.library ?? emptyPromptLibrary(),
    libraryWritable: init.libraryWritable ?? true,
    libraryWarnings: init.libraryWarnings ?? [],
    loadedPromptId: undefined,
    libraryBusy: false,
    pendingLoad: undefined,
    attachments: [],
    attachmentCaptureId: 0,
    pendingRecipe: undefined,
  };
}

function attachmentsMessage(state: PanelState): OutboundMessage {
  return { type: 'attachments', entries: state.attachments.map(attachmentSummary) };
}

function libraryMessage(state: PanelState): OutboundMessage {
  return {
    type: 'library',
    entries: state.library.entries.map(({ id, name, updatedAt }) => ({ id, name, updatedAt })),
    loadedPromptId: state.loadedPromptId,
    writable: state.libraryWritable,
    warnings: state.libraryWarnings,
    busy: state.libraryBusy,
  };
}

function replacementFingerprint(state: PanelState): string {
  return JSON.stringify({
    spec: state.retained?.spec,
    intent: state.intent,
    targetId: state.targetId,
  });
}

function hasWorkToReplace(state: PanelState): boolean {
  const retained = state.retained;
  if (!retained) return false;
  const selected = resolvePreset(state.targetId).target;
  return (
    hasEdits(state) ||
    state.intent !== retained.compiledIntent ||
    selected.surface !== retained.compiledTarget.surface ||
    selected.dialect !== retained.compiledTarget.dialect
  );
}

/**
 * Whether the retained specification differs from what the model produced.
 *
 * Derived rather than stored, so an edit that is typed and then undone correctly
 * stops counting — and does not trigger FR-008's warning over nothing. Structural
 * comparison via JSON is adequate because a `PromptSpec` is plain data with a
 * fixed key order produced by `parsePromptSpec`.
 */
export function hasEdits(state: PanelState): boolean {
  const r = state.retained;
  if (r === undefined) return false;
  return JSON.stringify(r.spec) !== JSON.stringify(r.compiledSpec);
}

function render(spec: PromptSpec, target: Target): { markdown: string; display: DisplayDocument } {
  const parts = renderPromptParts(spec, target);
  return {
    markdown: parts.notes === undefined ? parts.body : `${parts.body}\n\n${parts.notes}`,
    display: parseDisplayDocument(parts),
  };
}

/**
 * Shorten a model identifier for inline display.
 *
 * A hosted backend reports something like `claude-sonnet-5`, which is exactly
 * what belongs inline. The local CLI backend reports its resolved binary path,
 * which is genuinely useful — but inline it reads as noise and pushed the status
 * line past the point of being scannable. The full value goes in the tooltip.
 */
function displayModel(modelId: string): string {
  const slash = modelId.lastIndexOf('/');
  return slash === -1 ? modelId : modelId.slice(slash + 1);
}

/**
 * The status line, with each fact labelled.
 *
 * Previously this joined four unlike facts with identical separators — target,
 * backend, model, grounding — which made a destination read as a backend and
 * invited the reasonable conclusion that the target dropdown selected which AI
 * compiled the prompt. "For X · via Y" makes the two axes unmistakable: X is
 * where the prompt is going, Y is what produced it.
 */
function statusFor(state: PanelState, retained: RetainedPrompt): string {
  const preset = resolvePreset(state.targetId);
  const model = displayModel(retained.modelId);
  const via = model === retained.providerLabel ? retained.providerLabel : `${retained.providerLabel} (${model})`;
  return `For ${preset.label} · via ${via}${retained.groundedNote}`;
}

/**
 * Hover detail: the parts too long to sit inline, spelled out.
 *
 * Exists so shortening the model identifier above loses nothing — the resolved
 * binary path is the single most useful piece of evidence when someone is
 * working out which of three backends actually answered.
 */
function statusDetailFor(state: PanelState, retained: RetainedPrompt): string {
  const preset = resolvePreset(state.targetId);
  return [
    `Compiled for ${preset.label} (${preset.target.surface} · ${preset.target.dialect})`,
    `Compiled by ${retained.providerLabel}`,
    `Model: ${retained.modelId}`,
  ].join('\n');
}

function noChange(state: PanelState): PanelTransition {
  return { state, outbound: [], effects: [] };
}

/**
 * Apply one inbound message.
 *
 * Pure: no I/O, no clock, no randomness. Everything the editor must do comes back
 * as an effect.
 */
export function reduce(state: PanelState, message: InboundMessage): PanelTransition {
  switch (message.type) {
    case 'ready': {
      const outbound: OutboundMessage[] = [
        {
          type: 'init',
          presets: state.presets,
          selectedTargetId: state.targetId,
          grounding: state.grounding,
          intent: state.intent,
          view: state.view,
          stages: PANEL_STAGE_ORDER.map((id) => ({ id, label: stageLabel(id) })),
          recipes: WORKFLOW_RECIPES.map(({ id, label, description, suggestedAttachments }) => ({
            id, label, description, suggestedAttachments,
          })),
        },
      ];

      // FR-007. `retainContextWhenHidden` keeps the webview alive across hiding,
      // so this is normally redundant — but the editor holds the operator's draft
      // in webview memory, and if the host ever discards and reloads the webview
      // that draft is gone while the retained specification is not. Replaying the
      // result repopulates the editor from the side that actually owns the data.
      outbound.push({ type: 'backend', backend: state.backend });
      outbound.push(libraryMessage(state));
      outbound.push(attachmentsMessage(state));

      if (state.retained !== undefined) {
        outbound.push({
          type: 'result',
          markdown: state.retained.markdown,
          display: state.retained.display,
          spec: state.retained.spec,
          status: statusFor(state, state.retained),
          statusDetail: statusDetailFor(state, state.retained),
        });
        if (state.stale !== undefined) {
          outbound.push({
            type: 'stale',
            reason: state.stale.reason,
            detail: state.stale.detail,
          });
        }
      }

      return { state, outbound, effects: [] };
    }

    case 'compile': {
      // FR-008: a 43s compile silently discarding hand-made edits is the worst
      // outcome available here, so ask first — but only when there is something
      // to lose. Warning on every compile would train the operator to dismiss it.
      if (hasEdits(state)) {
        return { state, outbound: [], effects: [{ kind: 'confirm-replace' }] };
      }
      return startCompile(state);
    }

    case 'replaceAnswer':
      return message.proceed ? startCompile(state) : noChange(state);

    case 'cancel':
      return {
        state: { ...state, busy: false, stage: undefined },
        outbound: [],
        effects: [{ kind: 'abort-compile' }],
      };

    case 'copy': {
      // FR-016: always the exact renderer output, in either view. A no-op with
      // nothing compiled, rather than an empty write that destroys the operator's
      // existing clipboard contents.
      const text = state.retained?.markdown;
      return text === undefined || text === ''
        ? noChange(state)
        : { state, outbound: [], effects: [{ kind: 'copy', text }] };
    }

    case 'copyText':
      return message.text === ''
        ? noChange(state)
        : { state, outbound: [], effects: [{ kind: 'copy', text: message.text }] };

    case 'viewContext':
      return {
        state,
        outbound: [],
        effects: [
          {
            kind: 'inspect-request',
            intent: state.intent,
            targetId: state.targetId,
            grounding: state.grounding,
            attachments: [...state.attachments],
          },
        ],
      };

    case 'inspectRequest':
      return {
        state,
        outbound: [],
        effects: [
          {
            kind: 'inspect-request',
            intent: state.intent,
            targetId: state.targetId,
            grounding: state.grounding,
            attachments: [...state.attachments],
          },
        ],
      };

    case 'attachSelection': {
      const requestId = state.attachmentCaptureId + 1;
      return {
        state: { ...state, attachmentCaptureId: requestId },
        outbound: [],
        effects: [
          { kind: 'capture-attachment', requestId, attachmentKind: 'selection', refresh: undefined },
        ],
      };
    }

    case 'attachCurrentFile': {
      const requestId = state.attachmentCaptureId + 1;
      return {
        state: { ...state, attachmentCaptureId: requestId },
        outbound: [],
        effects: [
          { kind: 'capture-attachment', requestId, attachmentKind: 'current-file', refresh: undefined },
        ],
      };
    }

    case 'attachFiles': {
      const requestId = state.attachmentCaptureId + 1;
      return {
        state: { ...state, attachmentCaptureId: requestId },
        outbound: [],
        effects: [{ kind: 'capture-files', requestId }],
      };
    }

    case 'attachGitDiff': {
      const requestId = state.attachmentCaptureId + 1;
      return { state: { ...state, attachmentCaptureId: requestId }, outbound: [], effects: [{ kind: 'capture-git-diff', requestId, refresh: undefined }] };
    }

    case 'attachDiagnostics': {
      const requestId = state.attachmentCaptureId + 1;
      return { state: { ...state, attachmentCaptureId: requestId }, outbound: [], effects: [{ kind: 'capture-diagnostics', requestId, refresh: undefined }] };
    }

    case 'refreshAttachment': {
      const current = state.attachments.find((attachment) => attachment.id === message.id);
      const requestId = state.attachmentCaptureId + 1;
      if (!current) return noChange(state);
      if (isTextAttachment(current)) return {
            state: { ...state, attachmentCaptureId: requestId },
            outbound: [],
            effects: [
              { kind: 'capture-attachment', requestId, attachmentKind: current.kind, refresh: current },
            ],
          };
      return {
        state: { ...state, attachmentCaptureId: requestId }, outbound: [],
        effects: [current.kind === 'git-diff'
          ? { kind: 'capture-git-diff', requestId, refresh: current }
          : { kind: 'capture-diagnostics', requestId, refresh: current }],
      };
    }

    case 'removeAttachment': {
      const attachments = state.attachments.filter((attachment) => attachment.id !== message.id);
      if (attachments.length === state.attachments.length) {
        return noChange({ ...state, attachmentCaptureId: state.attachmentCaptureId + 1 });
      }
      return attachmentChange({
        ...state,
        attachments,
        attachmentCaptureId: state.attachmentCaptureId + 1,
      });
    }

    case 'attachmentCaptured': {
      if (message.requestId !== state.attachmentCaptureId) return noChange(state);
      const attachments = replaceAttachment(state.attachments, message.attachment);
      return attachmentChange({ ...state, attachments });
    }

    case 'attachmentsCaptured': {
      if (message.requestId !== state.attachmentCaptureId) return noChange(state);
      return attachmentChange({ ...state, attachments: message.attachments });
    }

    case 'attachmentSourceChanged': {
      let changed = false;
      const attachments = state.attachments.map((attachment) => {
        if (
          isTextAttachment(attachment) &&
          attachment.sourceUri === message.sourceUri &&
          attachment.documentVersion !== message.documentVersion &&
          !attachment.stale
        ) {
          changed = true;
          return { ...attachment, stale: true };
        }
        return attachment;
      });
      if (!changed) return noChange(state);
      const next = { ...state, attachments };
      return { state: next, outbound: [attachmentsMessage(next)], effects: [] };
    }

    case 'gitAttachmentSourceChanged': {
      const attachments = state.attachments.map((attachment) =>
        attachment.kind === 'git-diff' && attachment.repositoryUri === message.repositoryUri
          ? { ...attachment, stale: true }
          : attachment,
      );
      const next = { ...state, attachments };
      return { state: next, outbound: [attachmentsMessage(next)], effects: [] };
    }

    case 'diagnosticsAttachmentSourceChanged': {
      const changed = new Set(message.uris);
      const attachments = state.attachments.map((attachment) =>
        attachment.kind === 'diagnostics' &&
        ((attachment.scope === 'workspace' && message.workspaceChanged) ||
          (attachment.sourceUri && changed.has(attachment.sourceUri)))
          ? { ...attachment, stale: true }
          : attachment,
      );
      const next = { ...state, attachments };
      return { state: next, outbound: [attachmentsMessage(next)], effects: [] };
    }

    case 'applyRecipe': {
      const recipe = findWorkflowRecipe(message.id);
      if (!recipe) return noChange(state);
      const fingerprint = replacementFingerprint(state);
      if (state.intent.trim() !== '' || state.retained !== undefined) {
        return {
          state: { ...state, pendingRecipe: { id: recipe.id, fingerprint } }, outbound: [],
          effects: [{ kind: 'confirm-apply-recipe', id: recipe.id, label: recipe.label }],
        };
      }
      return applyRecipe(state, recipe.id);
    }

    case 'recipeAnswer': {
      const pending = state.pendingRecipe;
      const cleared = { ...state, pendingRecipe: undefined };
      if (!message.proceed || !pending || pending.id !== message.id || pending.fingerprint !== replacementFingerprint(state)) {
        return noChange(cleared);
      }
      return applyRecipe(cleared, pending.id);
    }

    case 'attachmentFailed':
      if (message.requestId !== state.attachmentCaptureId) return noChange(state);
      return {
        state,
        outbound: [{ type: 'attachmentNotice', message: message.message, error: true }],
        effects: [],
      };

    case 'showLog':
      return { state, outbound: [], effects: [{ kind: 'show-log' }] };

    case 'addKey':
      return { state, outbound: [], effects: [{ kind: 'prompt-for-key' }] };

    case 'groundingChanged':
      return noChange({ ...state, grounding: message.grounding });

    case 'setView':
      return {
        state: { ...state, view: message.view },
        outbound: [{ type: 'view', view: message.view }],
        effects: [],
      };

    case 'intentChanged':
      return withFreshness({ ...state, intent: message.intent });

    case 'retarget':
      return withFreshness({ ...state, targetId: resolvePreset(message.targetId).id });

    case 'editSpec':
      return applyEdit(state, message.spec);

    case 'backendResolved':
      return {
        state: { ...state, backend: message.backend },
        outbound: [{ type: 'backend', backend: message.backend }],
        effects: [],
      };

    // The three pickers below change no state here. The editor's own picker owns the
    // interaction, and the configuration change comes back as a fresh
    // `backendResolved` — which is also why dismissing one changes nothing (FR-012).
    case 'chooseBackend':
      return { state, outbound: [], effects: [{ kind: 'choose-backend' }] };

    case 'chooseModel':
      return {
        state,
        outbound: [],
        // Which backend's model setting to edit is a state decision, so it is made
        // here rather than in the adapter. A backend that selects no model yields
        // undefined, and the picker reports that instead of offering a dead choice.
        effects: [{ kind: 'choose-model', backendId: modelBackendId(state.backend) }],
      };

    case 'openSettings':
      return { state, outbound: [], effects: [{ kind: 'open-settings' }] };

    case 'savePrompt': {
      if (state.busy || state.libraryBusy || !state.libraryWritable || state.retained === undefined) return noChange(state);
      const content = savedContent(state.retained, state.targetId);
      return state.loadedPromptId === undefined
        ? {
            state: { ...state, libraryBusy: true },
            outbound: [],
            effects: [{ kind: 'save-prompt-as', content: { ...content, name: state.retained.spec.title }, suggestedName: state.retained.spec.title }],
          }
        : {
            state: { ...state, libraryBusy: true },
            outbound: [],
            effects: [{ kind: 'update-saved-prompt', id: state.loadedPromptId, content }],
          };
    }

    case 'savePromptAs': {
      if (state.busy || state.libraryBusy || !state.libraryWritable || state.retained === undefined) return noChange(state);
      const content = savedContent(state.retained, state.targetId);
      return {
        state: { ...state, libraryBusy: true },
        outbound: [],
        effects: [{ kind: 'save-prompt-as', content: { ...content, name: state.retained.spec.title }, suggestedName: state.retained.spec.title }],
      };
    }

    case 'loadPrompt': {
      if (state.busy || state.libraryBusy) return noChange(state);
      const entry = state.library.entries.find((candidate) => candidate.id === message.id);
      if (!entry) return noChange(state);
      return hasWorkToReplace(state)
        ? {
            state: { ...state, pendingLoad: { id: entry.id, fingerprint: replacementFingerprint(state) } },
            outbound: [],
            effects: [{ kind: 'confirm-load-prompt', id: entry.id, name: entry.name }],
          }
        : loadSaved(state, entry);
    }

    case 'loadAnswer': {
      const pending = state.pendingLoad;
      const cleared = { ...state, pendingLoad: undefined };
      if (
        !message.proceed ||
        !pending ||
        pending.id !== message.id ||
        state.busy ||
        state.libraryBusy ||
        pending.fingerprint !== replacementFingerprint(state)
      ) return noChange(cleared);
      const entry = state.library.entries.find((candidate) => candidate.id === message.id);
      return entry ? loadSaved(cleared, entry) : noChange(cleared);
    }

    case 'renamePrompt': {
      if (state.busy || state.libraryBusy || !state.libraryWritable) return noChange(state);
      const entry = state.library.entries.find((candidate) => candidate.id === message.id);
      return entry
        ? { state: { ...state, libraryBusy: true }, outbound: [], effects: [{ kind: 'rename-saved-prompt', id: entry.id, currentName: entry.name }] }
        : noChange(state);
    }

    case 'deletePrompt': {
      if (state.busy || state.libraryBusy || !state.libraryWritable) return noChange(state);
      const entry = state.library.entries.find((candidate) => candidate.id === message.id);
      return entry
        ? { state: { ...state, libraryBusy: true }, outbound: [], effects: [{ kind: 'delete-saved-prompt', id: entry.id, name: entry.name }] }
        : noChange(state);
    }

    case 'libraryChanged': {
      const loadedPromptId = message.loadedPromptId === undefined
        ? state.loadedPromptId && message.library.entries.some((entry) => entry.id === state.loadedPromptId)
          ? state.loadedPromptId
          : undefined
        : message.loadedPromptId;
      const next = { ...state, library: message.library, loadedPromptId, libraryBusy: false };
      return {
        state: next,
        outbound: [
          libraryMessage(next),
          ...(message.message ? [{ type: 'libraryNotice' as const, message: message.message, error: false }] : []),
        ],
        effects: [],
      };
    }

    case 'libraryFailed':
      return {
        state: { ...state, libraryBusy: false },
        outbound: [{ type: 'libraryNotice', message: message.message, error: true }],
        effects: [],
      };

    case 'libraryOperationCancelled': {
      const next = { ...state, libraryBusy: false };
      return { state: next, outbound: [libraryMessage(next)], effects: [] };
    }

    case 'stage':
      return {
        state: { ...state, stage: message.stage },
        outbound: [{ type: 'stage', stage: message.stage, label: stageLabel(message.stage) }],
        effects: [],
      };

    case 'compileSucceeded':
      return retain(state, message.outcome);

    case 'compileFailed':
      return {
        // The last stage reached is deliberately kept, so a stall stays
        // attributable without opening the log (FR-020).
        state: { ...state, busy: false },
        outbound: [
          {
            type: 'error',
            kind: message.kind,
            message: message.message,
            offerKey: message.kind === 'no-backend' || message.kind === 'unauthorized',
            offerLog:
              message.kind === 'timeout' ||
              message.kind === 'unknown' ||
              message.kind === 'network' ||
              message.kind === 'backend-failed',
            remedy: message.remedy ?? null,
          },
        ],
        effects: [],
      };

    case 'compileCancelled':
      // Leaves any previous result on screen and shows no partial output.
      return { state: { ...state, busy: false }, outbound: [{ type: 'cancelled' }], effects: [] };
  }
}

function startCompile(state: PanelState): PanelTransition {
  return {
    state: { ...state, busy: true, stage: undefined },
    outbound: [{ type: 'compiling' }],
    effects: [
      {
        kind: 'start-compile',
        intent: state.intent,
        targetId: state.targetId,
        grounding: state.grounding,
        attachments: [...state.attachments],
      },
    ],
  };
}

function applyRecipe(state: PanelState, id: WorkflowRecipeId): PanelTransition {
  const recipe = findWorkflowRecipe(id);
  if (!recipe) return noChange(state);
  const next = { ...state, intent: recipe.intent, pendingRecipe: undefined };
  const freshness = withFreshness(next);
  return {
    ...freshness,
    outbound: [
      { type: 'setIntent', intent: recipe.intent },
      { type: 'recipeApplied', id: recipe.id, suggestedAttachments: recipe.suggestedAttachments },
      ...freshness.outbound,
    ],
  };
}

function attachmentChange(state: PanelState): PanelTransition {
  const transition = withFreshness(state);
  return {
    ...transition,
    outbound: [attachmentsMessage(transition.state), ...transition.outbound],
  };
}

function savedContent(
  retained: RetainedPrompt,
  targetId: string,
): Omit<SavedPromptContent, 'name'> {
  return {
    spec: retained.spec,
    intent: retained.compiledIntent,
    target: retained.renderedTarget,
    targetPresetId: targetId,
    provenance: { providerLabel: retained.providerLabel, modelId: retained.modelId },
  };
}

function presetForSaved(entry: SavedPrompt): string {
  const hinted = TARGET_PRESETS.find((preset) => preset.id === entry.targetPresetId);
  if (
    hinted &&
    hinted.target.surface === entry.target.surface &&
    hinted.target.dialect === entry.target.dialect
  ) {
    return hinted.id;
  }
  return (
    TARGET_PRESETS.find(
      (preset) =>
        preset.target.surface === entry.target.surface && preset.target.dialect === entry.target.dialect,
    )?.id ?? resolvePreset(undefined).id
  );
}

function loadSaved(state: PanelState, entry: SavedPrompt): PanelTransition {
  const targetId = presetForSaved(entry);
  const { markdown, display } = render(entry.spec, entry.target);
  const retained: RetainedPrompt = {
    spec: entry.spec,
    compiledSpec: entry.spec,
    compiledIntent: entry.intent,
    compiledTarget: entry.target,
    renderedTarget: entry.target,
    markdown,
    display,
    providerLabel: entry.provenance?.providerLabel ?? 'Saved prompt',
    modelId: entry.provenance?.modelId ?? 'local library',
    groundedNote: '',
    attachmentFingerprint: '',
  };
  const next: PanelState = {
    ...state,
    intent: entry.intent,
    targetId,
    retained,
    stale: undefined,
    loadedPromptId: entry.id,
  };
  return {
    state: next,
    outbound: [
      { type: 'setIntent', intent: entry.intent },
      { type: 'setTarget', targetId },
      {
        type: 'result',
        markdown,
        display,
        spec: entry.spec,
        status: `Saved prompt · ${entry.name}`,
        statusDetail: `Loaded locally from Saved prompts\nTarget: ${entry.target.surface} · ${entry.target.dialect}`,
      },
      { type: 'staleCleared' },
      libraryMessage(next),
    ],
    effects: [],
  };
}

/**
 * Store a fresh compile and clear any staleness.
 *
 * The compiled target is recorded from the outcome rather than from current state,
 * because the operator may have changed the dropdown while the compile was in
 * flight. Attributing the result to a target that did not produce it is the exact
 * mislabelling US2 exists to remove.
 */
function retain(state: PanelState, outcome: CompileOutcome): PanelTransition {
  const target = resolvePreset(outcome.targetId).target;
  const { markdown, display } = render(outcome.spec, target);

  const retained: RetainedPrompt = {
    spec: outcome.spec,
    compiledSpec: outcome.spec,
    compiledIntent: outcome.intent,
    compiledTarget: target,
    renderedTarget: target,
    markdown,
    display,
    providerLabel: outcome.providerLabel,
    modelId: outcome.modelId,
    groundedNote: outcome.groundedNote,
    attachmentFingerprint: outcome.attachmentFingerprint ?? '',
  };

  const contextChanged =
    attachmentFingerprint(state.attachments) !== (outcome.attachmentFingerprint ?? '');
  const contextDetail = contextChanged
    ? explainStaleness('context-changed', target, resolvePreset(state.targetId).target)
    : undefined;
  const next: PanelState = {
    ...state,
    busy: false,
    stage: undefined,
    retained,
    stale: contextDetail ? { reason: 'context-changed', detail: contextDetail } : undefined,
    loadedPromptId: undefined,
  };

  return {
    state: next,
    outbound: [
      {
        type: 'result',
        markdown,
        display,
        spec: outcome.spec,
        status: statusFor({ ...next, targetId: outcome.targetId }, retained),
        statusDetail: statusDetailFor({ ...next, targetId: outcome.targetId }, retained),
      },
      { type: 'staleCleared' },
      ...(contextDetail
        ? [{ type: 'stale' as const, reason: 'context-changed' as const, detail: contextDetail }]
        : []),
    ],
    effects: [],
  };
}

/**
 * Recompute freshness after the intent or target changed.
 *
 * The three outcomes are the whole point of `staleness.ts`: re-render when it is
 * free and correct, mark stale when re-rendering would mislead, and do nothing
 * when nothing changed.
 */
function withFreshness(state: PanelState): PanelTransition {
  const retained = state.retained;
  if (retained === undefined) {
    return noChange(state);
  }

  const current = { intent: state.intent, target: resolvePreset(state.targetId).target };
  const verdict = freshness(
    { intent: retained.compiledIntent, target: retained.compiledTarget },
    current,
  );

  if (
    verdict.kind !== 'stale' &&
    attachmentFingerprint(state.attachments) !== retained.attachmentFingerprint
  ) {
    const detail = explainStaleness('context-changed', retained.compiledTarget, current.target);
    return {
      state: { ...state, stale: { reason: 'context-changed', detail } },
      outbound: [{ type: 'stale', reason: 'context-changed', detail }],
      effects: [],
    };
  }

  if (verdict.kind === 'stale') {
    const detail = explainStaleness(verdict.reason, retained.compiledTarget, current.target);
    return {
      state: { ...state, stale: { reason: verdict.reason, detail } },
      outbound: [{ type: 'stale', reason: verdict.reason, detail }],
      effects: [],
    };
  }

  if (verdict.kind === 'current') {
    // Same surface and dialect. The rendering is already right; only the label
    // may have moved, since two presets can share one target.
    const next: PanelState = { ...state, stale: undefined };
    return {
      state: next,
      outbound: [
        {
          type: 'rerendered',
          markdown: retained.markdown,
          display: retained.display,
          status: statusFor(next, retained),
          statusDetail: statusDetailFor(next, retained),
          targetId: next.targetId,
        },
        { type: 'staleCleared' },
      ],
      effects: [],
    };
  }

  // Free re-render: same surface, different dialect. No model request.
  const { markdown, display } = render(retained.spec, current.target);
  const next: PanelState = {
    ...state,
    stale: undefined,
    retained: { ...retained, markdown, display, renderedTarget: current.target },
  };

  return {
    state: next,
    outbound: [
      {
        type: 'rerendered',
        markdown,
        display,
        status: statusFor(next, next.retained!),
        statusDetail: statusDetailFor(next, next.retained!),
        targetId: next.targetId,
      },
      { type: 'staleCleared' },
    ],
    effects: [],
  };
}

/**
 * Validate and apply an edited specification (FR-004 to FR-006).
 *
 * On failure the retained specification and the displayed prompt are left
 * untouched, so the operator keeps the last valid rendering while they fix the
 * field. A structurally incomplete prompt on screen would be worse than a stale
 * one.
 */
function applyEdit(state: PanelState, candidate: unknown): PanelTransition {
  const retained = state.retained;
  if (retained === undefined) {
    // Nothing compiled: there is no specification to edit.
    return noChange(state);
  }

  let spec: PromptSpec;
  try {
    spec = parsePromptSpec(candidate, { subject: EDIT_SUBJECT });
  } catch (e) {
    const error = CompileError.is(e)
      ? e
      : new CompileError('malformed-output', e instanceof Error ? e.message : String(e));
    return {
      state,
      outbound: [{ type: 'editRejected', message: error.message, field: error.field }],
      effects: [],
    };
  }

  const target = retained.renderedTarget;
  const { markdown, display } = render(spec, target);
  const next: PanelState = {
    ...state,
    retained: { ...retained, spec, markdown, display },
  };

  return {
    state: next,
    outbound: [
      {
        type: 'rerendered',
        markdown,
        display,
        status: statusFor(next, next.retained!),
        statusDetail: statusDetailFor(next, next.retained!),
        targetId: next.targetId,
      },
    ],
    effects: [],
  };
}
