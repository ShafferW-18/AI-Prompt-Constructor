import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  BACKEND_MODELS,
  BACKEND_OPTIONS,
  SETTING_ROLES,
  automaticBackendLabels,
  backendLabel,
  describeScope,
  modelSourceFor,
  scopeToWrite,
} from '../src/core/settingsSurface.js';
import type { ScopeInspection } from '../src/core/settingsSurface.js';

/**
 * The scope policy, and the model table.
 *
 * `scopeToWrite` is the riskiest logic in this feature. Writing the User scope while a
 * Workspace value exists produces no error, reads back as changed, and changes
 * nothing — so the overridden case gets the most cases here, and the assertions are
 * about *which* scope is chosen rather than merely that something was.
 */

function inspection(over: Partial<ScopeInspection> = {}): ScopeInspection {
  return {
    hasGlobal: false,
    hasWorkspace: false,
    hasWorkspaceFolder: false,
    workspaceOpen: true,
    hasLanguageOverride: false,
    ...over,
  };
}

describe('scopeToWrite — the change has to be felt', () => {
  it('writes user settings when nothing is set anywhere', () => {
    expect(scopeToWrite(inspection())).toEqual({ kind: 'global' });
  });

  it('writes user settings when only user settings hold a value', () => {
    expect(scopeToWrite(inspection({ hasGlobal: true }))).toEqual({ kind: 'global' });
  });

  it('writes the workspace when a workspace value would override the user one', () => {
    // The whole point. Writing 'global' here would read back as changed and do nothing.
    expect(scopeToWrite(inspection({ hasGlobal: true, hasWorkspace: true }))).toEqual({
      kind: 'workspace',
    });
  });

  it('writes the workspace even when the user scope is unset', () => {
    expect(scopeToWrite(inspection({ hasWorkspace: true }))).toEqual({ kind: 'workspace' });
  });

  it('prefers the folder scope over the workspace scope', () => {
    expect(
      scopeToWrite(inspection({ hasGlobal: true, hasWorkspace: true, hasWorkspaceFolder: true })),
    ).toEqual({ kind: 'workspaceFolder' });
  });

  it('reports rather than attempts when a language override is in the way', () => {
    // A language-scoped value outranks every scope this picker writes, and silently
    // editing it is not something a settings picker should do.
    const target = scopeToWrite(inspection({ hasGlobal: true, hasLanguageOverride: true }));
    expect(target.kind).toBe('blocked');
    expect(target.kind === 'blocked' && target.reason).toMatch(/language/i);
    expect(target.kind === 'blocked' && target.reason).toMatch(/settings/i);
  });

  it('reports when a workspace value exists but no workspace is open', () => {
    const target = scopeToWrite(inspection({ hasWorkspace: true, workspaceOpen: false }));
    expect(target.kind).toBe('blocked');
    expect(target.kind === 'blocked' && target.reason).toMatch(/workspace/i);
  });

  it('still writes user settings with no workspace open and nothing overriding', () => {
    expect(scopeToWrite(inspection({ workspaceOpen: false, hasGlobal: true }))).toEqual({
      kind: 'global',
    });
  });

  it('never returns a scope that would not take effect', () => {
    // Exhaustive over the five booleans: whenever a higher-precedence scope holds a
    // value, the chosen target is that scope or a blocked report — never a lower one.
    const bools = [false, true];
    const rank = { global: 1, workspace: 2, workspaceFolder: 3 } as const;

    for (const hasGlobal of bools)
      for (const hasWorkspace of bools)
        for (const hasWorkspaceFolder of bools)
          for (const workspaceOpen of bools)
            for (const hasLanguageOverride of bools) {
              const insp = {
                hasGlobal,
                hasWorkspace,
                hasWorkspaceFolder,
                workspaceOpen,
                hasLanguageOverride,
              };
              const target = scopeToWrite(insp);
              if (target.kind === 'blocked') continue;

              const highestSet = hasWorkspaceFolder
                ? rank.workspaceFolder
                : hasWorkspace
                  ? rank.workspace
                  : rank.global;
              expect(
                rank[target.kind],
                `chose ${target.kind} while a higher scope held a value: ${JSON.stringify(insp)}`,
              ).toBeGreaterThanOrEqual(highestSet);
            }
  });
});

describe('describeScope — FR-009 names where the value comes from', () => {
  it.each([
    [inspection(), 'the default'],
    [inspection({ hasGlobal: true }), 'your user settings'],
    [inspection({ hasWorkspace: true }), 'this workspace'],
    [inspection({ hasWorkspaceFolder: true }), 'this folder'],
    [inspection({ hasLanguageOverride: true }), 'a language-specific override'],
  ])('describes the effective scope', (insp, expected) => {
    expect(describeScope(insp)).toBe(expected);
  });

  it('names the highest-precedence scope, not the first one set', () => {
    expect(describeScope(inspection({ hasGlobal: true, hasWorkspace: true }))).toBe(
      'this workspace',
    );
  });
});

describe('the backend table — FR-003, FR-004', () => {
  it('offers every value the provider setting accepts', () => {
    // The picker and the manifest enum must agree, or a value would be configurable
    // and unreachable, or offered and rejected.
    const manifest = JSON.parse(
      readFileSync(join(process.cwd(), 'package.json'), 'utf8'),
    ) as { contributes: { configuration: { properties: Record<string, { enum?: string[] }> } } };
    const contributed =
      manifest.contributes.configuration.properties['promptConstructor.provider'].enum ?? [];

    expect(BACKEND_OPTIONS.map((o) => o.value).sort()).toEqual([...contributed].sort());
  });

  it('names a backend rather than echoing its setting value', () => {
    // 'local-cli' is a setting value. Showing it to an operator is the habit this
    // feature exists to break.
    expect(backendLabel('local-cli')).not.toBe('local-cli');
    expect(backendLabel('local-cli').trim()).not.toBe('');
  });

  it('falls back to the id for a preference it does not recognise', () => {
    // Better named badly than omitted: FR-004 requires saying what was tried.
    expect(backendLabel('some-future-backend')).toBe('some-future-backend');
  });

  it('lists what an automatic preference tries, without listing "automatic"', () => {
    const tried = automaticBackendLabels();

    expect(tried).toHaveLength(BACKEND_OPTIONS.length - 1);
    expect(tried).not.toContain(backendLabel('auto'));
    // Order is the preference order, and the credential-free path comes first
    // (Principle IV) — a list in the wrong order would misreport what happened.
    expect(tried[0]).toBe(backendLabel('local-cli'));
  });
});

describe('the model table', () => {
  it('gives every backend that selects a model a setting and options', () => {
    for (const [backend, source] of Object.entries(BACKEND_MODELS)) {
      expect(source.setting, `${backend} has no setting`).toBeTruthy();
      expect(source.options.length, `${backend} offers nothing`).toBeGreaterThan(0);
    }
  });

  it('points each backend at a setting that is actually classified', () => {
    // A model setting nobody classified would fail the FR-017 gate; catching it here
    // says which table is wrong.
    for (const [backend, source] of Object.entries(BACKEND_MODELS)) {
      expect(
        source.setting in SETTING_ROLES,
        `${backend} points at unclassified setting ${source.setting}`,
      ).toBe(true);
    }
  });

  it('lets a tool-selecting backend defer to the tool', () => {
    // An empty value means "unset", which is what keeps the zero-config path intact.
    for (const backend of ['local-cli', 'copilot']) {
      const source = modelSourceFor(backend);
      expect(source?.options.some((o) => o.value === ''), `${backend} cannot defer`).toBe(true);
    }
  });

  it('offers no duplicate values within a backend', () => {
    for (const [backend, source] of Object.entries(BACKEND_MODELS)) {
      const values = source.options.map((o) => o.value);
      expect(new Set(values).size, `${backend} has duplicate options`).toBe(values.length);
    }
  });

  it('labels every option', () => {
    for (const source of Object.values(BACKEND_MODELS)) {
      for (const option of source.options) {
        expect(option.label.trim()).not.toBe('');
      }
    }
  });

  it('returns nothing for a backend that selects no model', () => {
    expect(modelSourceFor('not-a-backend')).toBeUndefined();
  });

  it('keeps backend identity out of control flow', () => {
    // Constitution II. The picker must look the backend up, not branch on it. A
    // backend id inside a conditional in this module would be the violation.
    const source = readFileSync(
      join(process.cwd(), 'src', 'core', 'settingsSurface.ts'),
      'utf8',
    );
    // Strip the declarative tables — an id is data there, which is the whole point.
    // What must not exist is an id anywhere else: in a condition, a comparison, or a
    // switch. So everything outside the tables is fair game for this assertion.
    const withoutTables = source
      .replace(/export const BACKEND_MODELS[\s\S]*?\n};\n/, 'BACKEND_MODELS_TABLE\n')
      .replace(/export const BACKEND_OPTIONS[\s\S]*?\n];\n/, 'BACKEND_OPTIONS_TABLE\n');

    const offenders = Object.keys(BACKEND_MODELS).filter((id) => withoutTables.includes(`'${id}'`));

    expect(
      offenders,
      `backend ids appear outside the lookup table: ${offenders.join(', ')}`,
    ).toEqual([]);
  });
});
