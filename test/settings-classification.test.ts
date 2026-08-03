import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  REMOVED_SETTINGS,
  SETTING_ROLES,
  requiredCommands,
} from '../src/core/settingsSurface.js';

/**
 * FR-017 as an executable gate.
 *
 * The classification is the thing that drifts. Every future setting has to be sorted
 * into "changed while working" or "set once, if ever", and the failure mode is silent:
 * a decision setting that nobody surfaces stays invisible, which is exactly the state
 * this feature exists to fix. Twelve settings and a panel exposing two is how the
 * project arrived here.
 *
 * So the manifest and the classification table must agree, in both directions, and a
 * decision that claims to be reachable by command must actually have one.
 *
 * If this test fails: either classify the new setting in `settingsSurface.ts`, or
 * contribute the command it says it needs.
 */

const ROOT = process.cwd();
const PREFIX = 'promptConstructor.';

interface Manifest {
  contributes: {
    configuration: { properties: Record<string, unknown> };
    commands: Array<{ command: string; title: string }>;
  };
}

function manifest(): Manifest {
  return JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as Manifest;
}

/** Contributed setting keys, with the extension prefix stripped. */
function contributedSettings(): string[] {
  return Object.keys(manifest().contributes.configuration.properties)
    .filter((key) => key.startsWith(PREFIX))
    .map((key) => key.slice(PREFIX.length))
    .sort();
}

function contributedCommands(): string[] {
  return manifest().contributes.commands.map((c) => c.command).sort();
}

describe('FR-017 — the classification stays honest', () => {
  it('classifies every contributed setting', () => {
    const unclassified = contributedSettings().filter((key) => !(key in SETTING_ROLES));

    expect(
      unclassified,
      `settings contributed but not classified: ${unclassified.join(', ')}\n\n` +
        'Add each to SETTING_ROLES in src/core/settingsSurface.ts as either a decision ' +
        '(changed while working — surface it in the panel) or plumbing (set once, if ' +
        "ever — leave it in the editor's settings). An unclassified decision setting " +
        'stays invisible, which is the failure this feature exists to fix.',
    ).toEqual([]);
  });

  it('classifies nothing that is not contributed', () => {
    const contributed = new Set(contributedSettings());
    const phantom = Object.keys(SETTING_ROLES).filter((key) => !contributed.has(key));

    expect(
      phantom,
      `classified but not contributed: ${phantom.join(', ')}. Either the setting was ` +
        'removed from package.json and should be removed here too, or its key is misspelt.',
    ).toEqual([]);
  });

  it('contributes a command for every decision that claims one', () => {
    const commands = new Set(contributedCommands());
    const missing = requiredCommands().filter((command) => !commands.has(command));

    expect(
      missing,
      `decision settings reference commands that are not contributed: ${missing.join(', ')}\n\n` +
        'A decision surfaced "via command" is unreachable without one. Add it to ' +
        'contributes.commands in package.json and register it in extension.ts.',
    ).toEqual([]);
  });

  it('does not contribute a setting that was deliberately removed', () => {
    const contributed = new Set(contributedSettings());
    const resurrected = REMOVED_SETTINGS.filter((key) => contributed.has(key));

    expect(
      resurrected,
      `settings removed on purpose have come back: ${resurrected.join(', ')}\n\n` +
        '`defaultTarget` was inert — the webview restores its remembered target ahead ' +
        'of the configured one, so the setting had no observable effect. Re-adding it ' +
        'would reintroduce two mechanisms for one decision, with the documented one ' +
        'losing.',
    ).toEqual([]);
  });

  it('surfaces every decision somewhere', () => {
    // A decision with no surface is the same defect as an unclassified one: it is a
    // setting an operator is expected to change while working, that they cannot see.
    const unsurfaced = Object.entries(SETTING_ROLES)
      .filter(([, entry]) => entry.role === 'decision')
      .filter(([, entry]) => entry.role === 'decision' && entry.surface.via === 'command'
        ? entry.surface.command.trim() === ''
        : false)
      .map(([key]) => key);

    expect(unsurfaced, `decisions with an empty command: ${unsurfaced.join(', ')}`).toEqual([]);
  });

  it('keeps the settings count where the specification says it is', () => {
    // SC-006. A count is a blunt assertion, but this feature's most likely drift is
    // accreting settings, and the count is the cheapest thing that notices.
    expect(contributedSettings()).toHaveLength(11);
  });
});
