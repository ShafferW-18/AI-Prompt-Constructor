import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PANEL_STAGE_ORDER, labelledStages, stageLabel } from '../src/core/stageLabel.js';
import type { PanelStage } from '../src/core/stageLabel.js';

/**
 * FR-019 and FR-021.
 *
 * The type system already forces the label map to be total over `PanelStage`.
 * These tests exist because a `Record` can be satisfied with a placeholder, and a
 * placeholder is exactly what would ship — so totality is checked at runtime, and
 * the union is cross-checked against the stages `compile.ts` actually emits.
 */

const ROOT = process.cwd();

describe('stageLabel — totality', () => {
  it('labels every stage in the union', () => {
    for (const stage of labelledStages()) {
      const label = stageLabel(stage);
      expect(label, `${stage} has no label`).toBeTruthy();
      expect(label.trim(), `${stage}'s label is blank`).not.toBe('');
    }
  });

  it('labels every stage in the documented order', () => {
    for (const stage of PANEL_STAGE_ORDER) {
      expect(stageLabel(stage), `${stage} appears in the order but has no label`).toBeTruthy();
    }
  });

  it('the order and the label map describe the same set', () => {
    expect([...PANEL_STAGE_ORDER].sort()).toEqual([...labelledStages()].sort());
  });

  it('gives every stage a distinct label', () => {
    // Two stages sharing a label would make the progress display appear stuck
    // while it is in fact advancing — the precise confusion this feature removes.
    const labels = labelledStages().map(stageLabel);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it('uses no internal identifier as a label', () => {
    // A raw kebab-case identifier leaking to the panel is the failure mode the
    // type-level Record is meant to prevent, and a placeholder is how it happens.
    for (const stage of labelledStages()) {
      expect(stageLabel(stage)).not.toBe(stage);
      expect(stageLabel(stage)).not.toMatch(/^[a-z]+-[a-z-]+$/);
      expect(stageLabel(stage), `${stage} looks like a TODO`).not.toMatch(/todo|tbd|fixme|\?\?\?/i);
    }
  });
});

describe('FR-021 — one source of truth for the engine stages', () => {
  /**
   * The engine's `CompileStage` union, read out of its source.
   *
   * Deliberately not imported and enumerated by hand: the point is to detect a
   * stage being *added* to `compile.ts` without a label, which an import cannot do
   * at runtime because the union is erased.
   */
  function engineStages(): string[] {
    const source = readFileSync(join(ROOT, 'src', 'core', 'compile.ts'), 'utf8');
    const union = /export type CompileStage =([\s\S]*?);/.exec(source)?.[1] ?? '';
    return [...union.matchAll(/'([a-z-]+)'/g)].map((m) => m[1] ?? '');
  }

  it('finds the engine stage union', () => {
    expect(engineStages().length).toBeGreaterThan(0);
  });

  it('labels every stage the engine can emit', () => {
    const labelled = new Set<string>(labelledStages());
    const missing = engineStages().filter((s) => !labelled.has(s));

    expect(
      missing,
      `compile.ts emits stages with no label: ${missing.join(', ')}. Add them to the ` +
        'label map — an unlabelled stage displays as a raw identifier (FR-019).',
    ).toEqual([]);
  });

  it('adds exactly the two host phases the engine cannot observe', () => {
    // resolveProvider and collectRepoContext run in the host before compilePrompt.
    // Anything beyond these two would be invented progress, which FR-021 forbids.
    const engine = new Set(engineStages());
    const extra = labelledStages().filter((s) => !engine.has(s));

    expect([...extra].sort()).toEqual(['resolving-backend', 'scanning-workspace']);
  });

  it('orders the host phases before the engine ones', () => {
    const engine = new Set<string>(engineStages());
    const firstEngineIndex = PANEL_STAGE_ORDER.findIndex((s) => engine.has(s));
    const hostIndices = PANEL_STAGE_ORDER.map((s, i) => (engine.has(s) ? -1 : i)).filter(
      (i) => i >= 0,
    );

    expect(firstEngineIndex).toBeGreaterThan(0);
    for (const i of hostIndices) {
      expect(i, 'a host phase is ordered after an engine stage').toBeLessThan(firstEngineIndex);
    }
  });

  it('keeps the model wait as a single stage', () => {
    // No 'awaiting-model-25-percent'. A fabricated sub-step claims knowledge the
    // host does not have and makes a genuine stall look like progress
    // (contracts/panel-protocol.contract.md § 6).
    const modelStages = labelledStages().filter((s) => s.includes('await') || s.includes('model'));
    expect(modelStages).toEqual(['awaiting-model']);
  });
});

describe('stage labels read as plain English', () => {
  it.each(PANEL_STAGE_ORDER.map((s) => [s, stageLabel(s)] as const))(
    '%s -> "%s"',
    (_stage: PanelStage, label: string) => {
      expect(label[0]).toBe(label[0]?.toUpperCase());
      expect(label).not.toMatch(/[.…]$/);
      expect(label.length).toBeLessThan(40);
    },
  );
});
