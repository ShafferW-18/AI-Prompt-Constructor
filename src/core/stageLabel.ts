/**
 * What a running compile is doing, in words an operator can read.
 *
 * The local CLI backend has a measured median of 43.3s (feature 002, SC-003), and
 * until now that wait was reported as a bare second counter. The engine already
 * emits stage events; they reached only the diagnostic log. Surfacing them is the
 * cheapest legibility win available in this feature.
 *
 * Two stages here are **not** the engine's. `resolveProvider` and
 * `collectRepoContext` run in the host before `compilePrompt` is called, so
 * `onStage` cannot see them. That matters because the workspace scan takes ~25ms
 * against a ~43s model call — three orders of magnitude apart — and attributing
 * the scan to "waiting on the model" is what made a stalled compile
 * undiagnosable before the staged log existed (US4 scenario 3).
 *
 * This does not breach FR-021's prohibition on a second source of truth: these
 * are phases the host genuinely performs and the engine genuinely cannot observe.
 * Inventing sub-steps *inside* the model call would be the violation, and is not
 * done — a fabricated progress bar claims knowledge nobody has, and makes a real
 * stall look like progress.
 */

import type { CompileStage } from './compile.js';

/** Every phase a compile passes through, host-side and engine-side. */
export type PanelStage =
  /** Host: choosing a backend, before any request exists. */
  | 'resolving-backend'
  /** Host: reading the workspace for grounding. Fast, and must be visibly so. */
  | 'scanning-workspace'
  | CompileStage;

/**
 * Operator-facing labels.
 *
 * A total `Record`, so adding a `CompileStage` without labelling it is a **type
 * error** rather than a stage that displays as a raw identifier. `stageLabel.test.ts`
 * asserts totality at runtime as well, because a `Record` can be satisfied with a
 * placeholder and a placeholder is what would actually ship.
 */
const LABELS: Record<PanelStage, string> = {
  'resolving-backend': 'Finding a model',
  'scanning-workspace': 'Reading the workspace',
  'validating-intent': 'Checking your request',
  'building-request': 'Building the request',
  'awaiting-model': 'Waiting on the model',
  'parsing-response': 'Checking the result',
  rendering: 'Formatting the prompt',
};

/**
 * The order phases actually occur in.
 *
 * Exported so a progress display can show position without hardcoding a sequence
 * that would then drift from the pipeline. `scanning-workspace` is skipped when
 * grounding is disabled, so this is the maximal path rather than a guaranteed one.
 */
export const PANEL_STAGE_ORDER: readonly PanelStage[] = [
  'resolving-backend',
  'scanning-workspace',
  'validating-intent',
  'building-request',
  'awaiting-model',
  'parsing-response',
  'rendering',
] as const;

/** The label for a stage. */
export function stageLabel(stage: PanelStage): string {
  return LABELS[stage];
}

/**
 * Every stage that has a label, for exhaustiveness checking in tests.
 *
 * Derived from the label map rather than written out again, so the two cannot
 * disagree about what exists.
 */
export function labelledStages(): PanelStage[] {
  return Object.keys(LABELS) as PanelStage[];
}
