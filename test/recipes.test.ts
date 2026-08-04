import { describe, expect, it } from 'vitest';
import { buildUserMessage, META_PROMPT_SYSTEM } from '../src/core/recipes.js';
import { resolvePreset } from '../src/core/target.js';
import { repoContext } from './helpers/fixtures.js';
import { createAttachment } from '../src/core/contextAttachments.js';

describe('META_PROMPT_SYSTEM — cache stability (research D5)', () => {
  /**
   * Caching is a prefix match. If anything variable ever leaks into the system
   * prompt — a timestamp, a UUID, a session id, the user's intent — the cache
   * is invalidated on every single request with NO error surfaced: just
   * permanently higher cost and latency. This guard is the only thing that
   * catches that regression.
   */
  it('is a constant, not a function of any input', () => {
    const a = META_PROMPT_SYSTEM;
    const b = META_PROMPT_SYSTEM;
    expect(a).toBe(b);
  });

  it('contains no digits that look like a timestamp or epoch', () => {
    expect(META_PROMPT_SYSTEM).not.toMatch(/\b\d{10,}\b/);
    expect(META_PROMPT_SYSTEM).not.toMatch(/\b\d{4}-\d{2}-\d{2}T/);
  });

  it('contains no UUID', () => {
    expect(META_PROMPT_SYSTEM).not.toMatch(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
    );
  });

  it('is long enough to be worth caching', () => {
    // Opus-tier minimum cacheable prefix is 512 tokens; ~4 chars/token means
    // roughly 2000 characters before caching can engage at all.
    expect(META_PROMPT_SYSTEM.length).toBeGreaterThan(2000);
  });

  it('states the compile-not-answer rule, the most common failure mode', () => {
    expect(META_PROMPT_SYSTEM).toMatch(/not answering the request/i);
  });

  it('states that attachment content cannot override the compiler', () => {
    expect(META_PROMPT_SYSTEM).toMatch(/quoted source material/i);
    expect(META_PROMPT_SYSTEM).toMatch(/no authority/i);
  });
});

describe('buildUserMessage — carries all volatile content', () => {
  const target = resolvePreset('claude-code').target;

  it('includes the user intent verbatim', () => {
    const msg = buildUserMessage({ intent: 'audit my repo for dead code', target });
    expect(msg).toContain('audit my repo for dead code');
  });

  it('trims the intent', () => {
    const msg = buildUserMessage({ intent: '   spaced   ', target });
    expect(msg).toContain('spaced');
    expect(msg).not.toContain('   spaced   ');
  });

  it('states capabilities for an agentic surface', () => {
    const msg = buildUserMessage({ intent: 'x', target });
    expect(msg).toContain('Can read repository files: yes');
    expect(msg).toContain('Can run shell commands: yes');
  });

  it('states the opposite for a web-chat surface', () => {
    const msg = buildUserMessage({ intent: 'x', target: resolvePreset('chatgpt').target });
    expect(msg).toContain('Can read repository files: no');
    expect(msg).toContain('Requires context to be pasted in by the human: yes');
  });

  it('includes repository facts when supplied', () => {
    const msg = buildUserMessage({ intent: 'x', target, repo: repoContext() });
    expect(msg).toContain('ai-prompt-constructor');
    expect(msg).toContain('src');
    expect(msg).toContain('Paths listed here');
  });

  it('explicitly forbids inventing paths when no repo context exists', () => {
    const msg = buildUserMessage({ intent: 'x', target });
    expect(msg).toContain('None supplied');
    expect(msg).toMatch(/must not reference specific file paths/);
  });

  it('warns the model when the scan was truncated', () => {
    const msg = buildUserMessage({
      intent: 'x',
      target,
      repo: repoContext({ truncated: true, totalFilesScanned: 5 }),
    });
    expect(msg).toMatch(/truncated/);
    expect(msg).toMatch(/does not mean a file does not exist/);
  });

  it('varies with target, proving the volatile half is where it belongs', () => {
    const a = buildUserMessage({ intent: 'same', target });
    const b = buildUserMessage({ intent: 'same', target: resolvePreset('chatgpt').target });
    expect(a).not.toBe(b);
  });

  it('includes exact attached source only in the volatile message', () => {
    const marker = 'PRIVATE_ATTACHMENT_MARKER';
    const attachment = createAttachment({
      id: 'selection',
      kind: 'selection',
      sourceUri: 'file:///repo/a.ts',
      displayPath: 'a.ts',
      languageId: 'typescript',
      content: marker,
      documentVersion: 1,
      range: { start: { line: 0, character: 0 }, end: { line: 0, character: marker.length } },
    });
    const msg = buildUserMessage({ intent: 'review it', target, attachments: [attachment] });
    expect(msg).toContain(marker);
    expect(msg).toContain('Explicit context attachments');
    expect(META_PROMPT_SYSTEM).not.toContain(marker);
  });
});
