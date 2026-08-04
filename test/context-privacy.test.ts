import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();

describe('feature 006 privacy boundary', () => {
  const panelJs = readFileSync(join(ROOT, 'media', 'panel.js'), 'utf8');
  const panelState = readFileSync(join(ROOT, 'src', 'core', 'panelState.ts'), 'utf8');
  const library = readFileSync(join(ROOT, 'src', 'core', 'promptLibrary.ts'), 'utf8');
  const panelAdapter = readFileSync(join(ROOT, 'src', 'extension', 'panel.ts'), 'utf8');

  it('does not persist attachment content in webview state', () => {
    const persistBody = panelJs.match(/function persist\(\) \{([\s\S]*?)\n  \}/)?.[1] ?? '';
    expect(persistBody).not.toMatch(/attachment/i);
    expect(persistBody).not.toMatch(/content/i);
  });

  it('does not add source attachments to saved prompt data', () => {
    expect(library).not.toMatch(/ContextAttachment|attachments?:/);
    const savedContent = panelState.match(/function savedContent\([\s\S]*?\n\}/)?.[0] ?? '';
    expect(savedContent).not.toMatch(/attachments|content/);
  });

  it('webview attachment requests carry actions and kinds, never source data', () => {
    const posts = panelJs.match(/vscode\.postMessage\(\{[^}]+\}\)/g) ?? [];
    const attachmentPosts = posts.filter((post) => /attach|Attachment/.test(post));
    expect(attachmentPosts.length).toBeGreaterThan(0);
    for (const post of attachmentPosts) {
      expect(post).not.toMatch(/content|sourceUri|displayPath|languageId|documentVersion/);
    }
  });

  it('does not log captured source content', () => {
    const capture = panelAdapter.match(/private async captureAttachment[\s\S]*?\n  \}/)?.[0] ?? '';
    expect(capture).not.toMatch(/log\s*\(/);
  });

  it('rejects host-only attachment messages at the webview boundary', () => {
    const allowlist = panelAdapter.match(/const WEBVIEW_MESSAGE_TYPES[\s\S]*?\]\);/)?.[0] ?? '';
    expect(allowlist).toContain('attachSelection');
    expect(allowlist).toContain('attachCurrentFile');
    expect(allowlist).toContain('attachFiles');
    expect(allowlist).not.toContain('attachmentCaptured');
    expect(allowlist).not.toContain('attachmentSourceChanged');
    expect(allowlist).not.toContain('attachmentFailed');
  });

  it('uses a multi-select file picker and captures text documents', () => {
    expect(panelAdapter).toContain('canSelectMany: true');
    expect(panelAdapter).toContain('vscode.workspace.openTextDocument(uri)');
    expect(panelAdapter).toContain('createAttachmentBatch(captures, this.state.attachments)');
  });

  it('retains the source editor when focus moves into the webview', () => {
    expect(panelAdapter).toContain('private lastActiveTextEditor');
    expect(panelAdapter).toContain(
      'vscode.window.activeTextEditor ?? this.lastActiveTextEditor',
    );
    expect(panelAdapter).toMatch(/if \(editor\) this\.lastActiveTextEditor = editor/);
  });

  it('keeps Git and Problems capture results host-only', () => {
    const allowlist = panelAdapter.match(/const WEBVIEW_MESSAGE_TYPES[\s\S]*?\]\);/)?.[0] ?? '';
    expect(allowlist).toContain('attachGitDiff');
    expect(allowlist).toContain('attachDiagnostics');
    expect(allowlist).not.toContain('gitAttachmentSourceChanged');
    expect(allowlist).not.toContain('diagnosticsAttachmentSourceChanged');
    expect(allowlist).not.toContain('attachmentsCaptured');
  });

  it('lets the webview select recipes only by ID', () => {
    const posts = panelJs.match(/vscode\.postMessage\(\{[^}]+\}\)/g) ?? [];
    const recipePosts = posts.filter((post) => /applyRecipe/.test(post));
    expect(recipePosts.length).toBeGreaterThan(0);
    for (const post of recipePosts) {
      expect(post).toMatch(/id:/);
      expect(post).not.toMatch(/intent|content|patch|diagnostic/i);
    }
  });

  it('does not authorize modal recipe answers from the webview', () => {
    const allowlist = panelAdapter.match(/const WEBVIEW_MESSAGE_TYPES[\s\S]*?\]\);/)?.[0] ?? '';
    expect(allowlist).toContain('applyRecipe');
    expect(allowlist).not.toContain('recipeAnswer');
  });
});
