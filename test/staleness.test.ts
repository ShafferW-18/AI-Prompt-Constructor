import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  explainIntentChange,
  explainContextChange,
  explainStaleness,
  explainSurfaceChange,
  freshness,
} from '../src/core/staleness.js';
import { TARGET_PRESETS } from '../src/core/target.js';
import type { TargetPreset } from '../src/core/target.js';

/**
 * SC-003, proved by enumeration rather than by argument.
 *
 * The claim the whole feature rests on: switching target is free when the surface
 * is unchanged and misleading when it is not. That claim partitions the preset
 * space, so the honest test is to walk every pair and check the partition — not to
 * spot-check the two cases that happen to be interesting.
 *
 * If a preset is added later, this test recomputes the expected partition from
 * `TARGET_PRESETS` itself and keeps holding. It does not hardcode 28.
 */

const ROOT = process.cwd();
const INTENT = 'explain this codebase to a new team member';

/** Every unordered pair of distinct presets. */
function pairs(): Array<[TargetPreset, TargetPreset]> {
  const out: Array<[TargetPreset, TargetPreset]> = [];
  for (let i = 0; i < TARGET_PRESETS.length; i += 1) {
    for (let j = i + 1; j < TARGET_PRESETS.length; j += 1) {
      const a = TARGET_PRESETS[i];
      const b = TARGET_PRESETS[j];
      if (a && b) out.push([a, b]);
    }
  }
  return out;
}

describe('SC-003 — the preset space partitions as the feature claims', () => {
  const all = pairs();

  it('has presets to compare', () => {
    expect(TARGET_PRESETS.length).toBeGreaterThan(1);
    // 8 presets -> 28 unordered pairs. Asserted as a sanity check on the fixture,
    // computed rather than assumed, so adding a preset updates it automatically.
    const n = TARGET_PRESETS.length;
    expect(all.length).toBe((n * (n - 1)) / 2);
  });

  it.each(all.map(([a, b]) => [`${a.id} -> ${b.id}`, a, b] as const))(
    '%s resolves to the outcome its axes imply',
    (_label, a, b) => {
      const result = freshness(
        { intent: INTENT, target: a.target },
        { intent: INTENT, target: b.target },
      );

      if (a.target.surface !== b.target.surface) {
        // The 22 cross-surface pairs. Re-rendering would produce a prompt whose
        // content contradicts the selected target's capabilities.
        expect(result).toEqual({ kind: 'stale', reason: 'surface-changed' });
      } else if (a.target.dialect !== b.target.dialect) {
        // The 5 free re-renders.
        expect(result).toEqual({ kind: 'rerender' });
      } else {
        // The 1 identical pair: Claude Code and Cursor (Agent).
        expect(result).toEqual({ kind: 'current' });
      }
    },
  );

  it('partitions into exactly the counts the spec and commit messages cite', () => {
    const tally = { current: 0, rerender: 0, stale: 0 };
    for (const [a, b] of all) {
      const kind = freshness(
        { intent: INTENT, target: a.target },
        { intent: INTENT, target: b.target },
      ).kind;
      tally[kind] += 1;
    }

    // These are the numbers stated in spec.md SC-003, research D3, and the
    // feature's commit messages. If a preset is added they will change, and this
    // assertion is where that gets noticed rather than in a stale document.
    expect(tally).toEqual({ current: 1, rerender: 5, stale: 22 });
    expect(tally.current + tally.rerender).toBe(6); // same-surface pairs
  });

  it('is symmetric — direction of the switch does not change the verdict', () => {
    for (const [a, b] of all) {
      const forward = freshness(
        { intent: INTENT, target: a.target },
        { intent: INTENT, target: b.target },
      );
      const back = freshness(
        { intent: INTENT, target: b.target },
        { intent: INTENT, target: a.target },
      );
      expect(back).toEqual(forward);
    }
  });

  it('reports current when nothing changed at all', () => {
    for (const preset of TARGET_PRESETS) {
      expect(
        freshness(
          { intent: INTENT, target: preset.target },
          { intent: INTENT, target: preset.target },
        ),
      ).toEqual({ kind: 'current' });
    }
  });
});

describe('freshness — intent dominates', () => {
  const cli = TARGET_PRESETS.find((p) => p.id === 'claude-code');
  const web = TARGET_PRESETS.find((p) => p.id === 'claude-ai');

  it('finds the presets it needs', () => {
    expect(cli).toBeDefined();
    expect(web).toBeDefined();
  });

  it('marks stale when the request changed, even on an identical target', () => {
    expect(
      freshness(
        { intent: 'first request', target: cli!.target },
        { intent: 'a different request', target: cli!.target },
      ),
    ).toEqual({ kind: 'stale', reason: 'intent-changed' });
  });

  it('reports intent-changed rather than surface-changed when both changed', () => {
    // Both differ. Reporting the surface would point the operator at the target
    // dropdown when the actual problem is the text they just rewrote.
    expect(
      freshness(
        { intent: 'first request', target: cli!.target },
        { intent: 'a different request', target: web!.target },
      ),
    ).toEqual({ kind: 'stale', reason: 'intent-changed' });
  });

  it('does not manufacture staleness from surrounding whitespace', () => {
    expect(
      freshness(
        { intent: INTENT, target: cli!.target },
        { intent: `  ${INTENT}\n`, target: cli!.target },
      ),
    ).toEqual({ kind: 'current' });
  });

  it('treats a dialect change as free even when the intent gained whitespace', () => {
    const codex = TARGET_PRESETS.find((p) => p.id === 'codex');
    expect(
      freshness(
        { intent: INTENT, target: cli!.target },
        { intent: `${INTENT}  `, target: codex!.target },
      ),
    ).toEqual({ kind: 'rerender' });
  });
});

describe('FR-011 — the reason is stated in capability terms', () => {
  const agentic = { surface: 'agentic-cli', dialect: 'anthropic' } as const;
  const web = { surface: 'web-chat', dialect: 'anthropic' } as const;
  const ide = { surface: 'ide-chat', dialect: 'openai' } as const;

  it('says what the old target could do and the new one cannot', () => {
    const text = explainSurfaceChange('agentic-cli', 'web-chat');
    expect(text).toContain('read repository files');
    expect(text).toContain('run commands');
    expect(text).toContain('sees only the message it is given');
    expect(text.toLowerCase()).toContain('recompile');
  });

  it('describes the editor surface by what it actually sees', () => {
    expect(explainSurfaceChange('web-chat', 'ide-chat')).toContain(
      'see the open editor and selection',
    );
  });

  it('names no vendor or product, per Principle II', () => {
    const surfaces = ['agentic-cli', 'ide-chat', 'web-chat', 'api'] as const;
    const forbidden = /claude|codex|cursor|copilot|chatgpt|gemini|openai|anthropic|google/i;
    for (const from of surfaces) {
      for (const to of surfaces) {
        expect(explainSurfaceChange(from, to)).not.toMatch(forbidden);
      }
    }
    expect(explainIntentChange()).not.toMatch(forbidden);
    expect(explainContextChange()).not.toMatch(forbidden);
  });

  it('routes each reason to its own explanation', () => {
    expect(explainStaleness('intent-changed', agentic, web)).toBe(explainIntentChange());
    expect(explainStaleness('surface-changed', agentic, web)).toBe(
      explainSurfaceChange('agentic-cli', 'web-chat'),
    );
    expect(explainStaleness('surface-changed', agentic, ide)).toContain('open editor');
    expect(explainStaleness('context-changed', agentic, ide)).toBe(explainContextChange());
  });

  it('produces a non-empty sentence for every surface pair', () => {
    const surfaces = ['agentic-cli', 'ide-chat', 'web-chat', 'api'] as const;
    for (const from of surfaces) {
      for (const to of surfaces) {
        const text = explainSurfaceChange(from, to);
        expect(text.length).toBeGreaterThan(40);
        expect(text).not.toContain('undefined');
        // The capability list builder must never leave a dangling conjunction.
        expect(text).not.toMatch(/\band\s*\./);
        expect(text).not.toMatch(/can\s+\./);
      }
    }
  });
});

describe('Constitution II — no preset id in the decision', () => {
  it('staleness.ts mentions no preset id', () => {
    const source = readFileSync(join(ROOT, 'src', 'core', 'staleness.ts'), 'utf8');
    const offenders = TARGET_PRESETS.map((p) => p.id).filter((id) => source.includes(id));

    expect(
      offenders,
      `staleness.ts references preset ids: ${offenders.join(', ')}. FR-014 and ` +
        'Principle II require the decision to be made from Surface and Dialect only — ' +
        'a branch keyed on a preset id is the violation this test exists to catch.',
    ).toEqual([]);
  });

  it('staleness.ts mentions no vendor name either', () => {
    const source = readFileSync(join(ROOT, 'src', 'core', 'staleness.ts'), 'utf8');
    // Comments explaining the surface/dialect distinction legitimately mention
    // neither, so this can be strict about code and prose alike.
    const vendors = ['Copilot', 'ChatGPT', 'Gemini', 'Cursor', 'Codex'];
    const hits = vendors.filter((v) => source.includes(v));
    expect(hits, `staleness.ts names vendors: ${hits.join(', ')}`).toEqual([]);
  });
});
