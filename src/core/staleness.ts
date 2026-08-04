/**
 * Whether a displayed prompt still corresponds to what is currently selected.
 *
 * This module exists because of a correction. Feature 001's documentation says a
 * target change can re-render with no model call. That is true only of the
 * **dialect** axis: `buildUserMessage` injects `surfaceProfile().guidance` into
 * the model request, so the surface determines what the compiled prompt *says* —
 * an agentic-CLI prompt instructs the model to read paths and run tests, a
 * web-chat prompt states which files the human must attach. Only the dialect is
 * resolved at render time.
 *
 * So re-rendering across a surface boundary would produce a prompt in the new
 * dialect's form whose content still assumes the old tool's capabilities: a
 * browser-chat prompt telling the model to read `src/core/`. `META_PROMPT_SYSTEM`
 * names that exact case as broken. Refusing to re-render is correct behaviour,
 * not a limitation.
 *
 * Of the 28 unordered pairs of shipped presets, 6 share a surface and 22 do not,
 * so the honest answer is "recompile" far more often than "free" —
 * `test/staleness.test.ts` enumerates every pair and asserts the partition,
 * which is the only automatic proof of SC-003.
 *
 * Constitution Principle II: every decision here is made from `Surface` and
 * `Dialect` values. No preset id appears, and a test asserts that by inspecting
 * this file's source.
 */

import { surfaceProfile } from './target.js';
import type { Surface, Target } from './target.js';

export type StaleReason =
  /** The request changed, so the prompt answers a question nobody asked. */
  | 'intent-changed'
  /** The new target has different capabilities, so the content no longer fits. */
  | 'surface-changed'
  /** Explicit source snapshots changed after compilation. */
  | 'context-changed';

export type Freshness =
  /** Nothing to do — same request, same surface, same dialect. */
  | { kind: 'current' }
  /** Same request and surface, different dialect: re-render, no model request. */
  | { kind: 'rerender' }
  /** Must be recompiled. Re-rendering would mislead. */
  | { kind: 'stale'; reason: StaleReason };

/** What a prompt was compiled from, and what is selected now. */
export interface PromptOrigin {
  intent: string;
  target: Target;
}

/**
 * Compare what a prompt was compiled against with what is selected now.
 *
 * Intent is compared trimmed, so trailing whitespace does not manufacture
 * staleness. Intent is checked **before** surface because it dominates: if the
 * request changed, the prompt is wrong regardless of which tool it was aimed at,
 * and reporting `surface-changed` in that case would send the operator looking at
 * the wrong control.
 */
export function freshness(compiled: PromptOrigin, current: PromptOrigin): Freshness {
  if (compiled.intent.trim() !== current.intent.trim()) {
    return { kind: 'stale', reason: 'intent-changed' };
  }
  if (compiled.target.surface !== current.target.surface) {
    return { kind: 'stale', reason: 'surface-changed' };
  }
  if (compiled.target.dialect !== current.target.dialect) {
    return { kind: 'rerender' };
  }
  return { kind: 'current' };
}

function list(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/**
 * Describe what a surface can do, in capability terms rather than product names.
 *
 * FR-011 requires the reason for staleness to be stated this way. Naming the two
 * products tells the operator nothing they cannot already see in the dropdown;
 * "the prompt tells the model to read files, and the tool you picked cannot read
 * anything" tells them why a recompile is needed and what will change.
 */
function capabilities(surface: Surface): string {
  const profile = surfaceProfile(surface);
  const can: string[] = [];
  if (profile.readsFiles) can.push('read repository files');
  if (profile.runsCommands) can.push('run commands');
  if (profile.seesEditorContext) can.push('see the open editor and selection');

  if (can.length > 0) {
    return `can ${list(can)}`;
  }
  return profile.needsPastedContext
    ? 'sees only the message it is given'
    : 'has no access to your project';
}

/**
 * The operator-facing explanation of a surface change (FR-011).
 *
 * Composed from `SURFACE_PROFILES`, which is why this lives in the core beside
 * them rather than in a presentation layer that would have to duplicate the
 * capability flags to say the same thing.
 */
export function explainSurfaceChange(from: Surface, to: Surface): string {
  return (
    `The prompt shown was written for a tool that ${capabilities(from)}. ` +
    `The target you selected ${capabilities(to)}, so parts of it would not apply. ` +
    'Recompile to rewrite the prompt for what this tool can actually do.'
  );
}

/** The operator-facing explanation of an intent change (FR-013). */
export function explainIntentChange(): string {
  return (
    'The prompt shown was compiled from a different request. ' +
    'Recompile to build one for what you have now written.'
  );
}

export function explainContextChange(): string {
  return (
    'The explicit source context has changed since this prompt was compiled. ' +
    'Recompile so the prompt reflects the attachments currently selected.'
  );
}

/** The explanation for whichever reason applies. */
export function explainStaleness(
  reason: StaleReason,
  compiled: Target,
  current: Target,
): string {
  if (reason === 'intent-changed') return explainIntentChange();
  if (reason === 'context-changed') return explainContextChange();
  return explainSurfaceChange(compiled.surface, current.surface);
}
