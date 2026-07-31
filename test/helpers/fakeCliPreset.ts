import { join } from 'node:path';
import type { CliPreset } from '../../src/core/providers/cliPresets.js';

/** Absolute path to a fake executable in test/helpers/fakeCli. */
export function fakePath(name: string): string {
  return join(process.cwd(), 'test', 'helpers', 'fakeCli', name);
}

/**
 * A preset pointing at one of the fake executables.
 *
 * Tests run against these rather than a real AI CLI: no network, no
 * authentication, no quota, and deterministic in milliseconds instead of the
 * 15–22 seconds a real invocation costs (Constitution VI).
 */
export function fakePreset(name: string, overrides: Partial<CliPreset> = {}): CliPreset {
  return {
    id: `fake-${name}`,
    label: `Fake ${name}`,
    command: name,
    args: [],
    promptDelivery: 'stdin',
    authFailurePatterns: [/not logged in/i],
    signInHint: 'fake-signin',
    verified: false,
    ...overrides,
  };
}
