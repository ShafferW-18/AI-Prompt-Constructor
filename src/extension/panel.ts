import * as vscode from 'vscode';
import { compilePrompt } from '../core/compile.js';
import { CompileError } from '../core/providers/types.js';
import { formatRepoContext } from '../core/repo.js';
import { TARGET_PRESETS, resolvePreset } from '../core/target.js';
import { defaultTargetId, groundingEnabled, timeoutMs } from './config.js';
import { log, showLog } from './log.js';
import { collectRepoContext } from './repoContext.js';
import { promptForApiKey } from './secrets.js';
import { resolveProvider } from './providers/resolve.js';

/** Messages the webview sends to the extension. */
type InboundMessage =
  | { type: 'ready' }
  | { type: 'compile'; intent: string; targetId: string; grounding: boolean }
  | { type: 'cancel' }
  | { type: 'copy'; text: string }
  | { type: 'viewContext' }
  | { type: 'showLog' }
  | { type: 'addKey' };

function nonce(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  for (let i = 0; i < 32; i++) {
    out += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return out;
}

export class PromptPanel {
  private static current: PromptPanel | undefined;

  private readonly panel: vscode.WebviewPanel;
  private readonly context: vscode.ExtensionContext;
  private readonly disposables: vscode.Disposable[] = [];
  /** Non-undefined only while a compilation is in flight. */
  private inFlight: AbortController | undefined;
  private pendingIntent: string | undefined;

  static show(context: vscode.ExtensionContext, intent?: string): void {
    const column = vscode.window.activeTextEditor?.viewColumn ?? vscode.ViewColumn.One;

    if (PromptPanel.current) {
      PromptPanel.current.panel.reveal(column);
      if (intent !== undefined) {
        PromptPanel.current.setIntent(intent);
      }
      return;
    }

    const panel = vscode.window.createWebviewPanel(
      'promptConstructor.panel',
      'Prompt Constructor',
      column,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'media')],
      },
    );

    PromptPanel.current = new PromptPanel(panel, context, intent);
  }

  private constructor(
    panel: vscode.WebviewPanel,
    context: vscode.ExtensionContext,
    intent: string | undefined,
  ) {
    this.panel = panel;
    this.context = context;
    this.pendingIntent = intent;

    this.panel.webview.html = this.html();

    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);
    this.panel.webview.onDidReceiveMessage(
      (message: InboundMessage) => void this.onMessage(message),
      null,
      this.disposables,
    );
  }

  private setIntent(intent: string): void {
    void this.panel.webview.postMessage({ type: 'setIntent', intent });
  }

  private async onMessage(message: InboundMessage): Promise<void> {
    switch (message.type) {
      case 'ready':
        void this.panel.webview.postMessage({
          type: 'init',
          presets: TARGET_PRESETS.map((p) => ({ id: p.id, label: p.label, blurb: p.blurb })),
          selectedTargetId: resolvePreset(defaultTargetId()).id,
          grounding: groundingEnabled(),
          intent: this.pendingIntent ?? '',
        });
        this.pendingIntent = undefined;
        return;

      case 'compile':
        await this.compile(message);
        return;

      case 'cancel':
        // FR-006. The in-flight promise rejects with kind 'cancelled', and the
        // webview keeps whatever result was already on screen.
        this.inFlight?.abort();
        this.inFlight = undefined;
        return;

      case 'copy':
        await vscode.env.clipboard.writeText(message.text);
        void vscode.window.showInformationMessage('Prompt copied to clipboard.');
        return;

      case 'viewContext':
        await this.showCollectedContext();
        return;

      case 'showLog':
        showLog();
        return;

      case 'addKey':
        if (await promptForApiKey(this.context)) {
          void vscode.window.showInformationMessage('API key stored. Try compiling again.');
        }
        return;
    }
  }

  /**
   * FR-019: show exactly what would be sent, before sending it.
   *
   * Opening it as a document rather than a modal means it is readable,
   * scrollable, and copyable — which is what makes Principle V ("Local and
   * Private") verifiable by the user rather than merely asserted.
   */
  private async showCollectedContext(): Promise<void> {
    const repo = await collectRepoContext();
    const body = formatRepoContext(repo);

    const content =
      body === ''
        ? [
            '# Workspace context',
            '',
            'Nothing would be sent.',
            '',
            groundingEnabled()
              ? 'No folder is open, or the scan found nothing recognisable. The compiled ' +
                'prompt will avoid referencing specific paths rather than inventing them.'
              : 'Workspace grounding is disabled in settings (promptConstructor.grounding.enabled).',
          ].join('\n')
        : [
            '# Workspace context',
            '',
            'Exactly this text is appended to the compile request. Nothing else about your',
            'workspace is read or transmitted.',
            '',
            '---',
            '',
            body,
          ].join('\n');

    const doc = await vscode.workspace.openTextDocument({ content, language: 'markdown' });
    await vscode.window.showTextDocument(doc, { preview: true, preserveFocus: false });
  }

  private async compile(message: {
    intent: string;
    targetId: string;
    grounding: boolean;
  }): Promise<void> {
    this.inFlight?.abort();
    const controller = new AbortController();
    this.inFlight = controller;

    const preset = resolvePreset(message.targetId);
    const budget = timeoutMs();
    void this.panel.webview.postMessage({
      type: 'compiling',
      timeoutSeconds: Math.round(budget / 1000),
    });

    const started = Date.now();
    log(`--- compile start | target=${preset.id} grounding=${message.grounding}`);

    try {
      log('resolving provider…');
      const provider = await resolveProvider(this.context);
      log(`provider=${provider.id} constrainedDecoding=${provider.capabilities.supportsConstrainedDecoding}`);

      // The checkbox gates collection entirely: unticked means the workspace is
      // never read, not merely that the result is discarded.
      let repo;
      if (message.grounding) {
        log('scanning workspace…');
        repo = await collectRepoContext();
        log(
          repo
            ? `workspace scan done: ${repo.totalFilesScanned} files, truncated=${repo.truncated}`
            : 'workspace scan produced no context',
        );
      }

      if (controller.signal.aborted) {
        return;
      }

      const output = await compilePrompt(
        {
          intent: message.intent,
          target: preset.target,
          repo,
          signal: controller.signal,
          timeoutMs: budget,
          onStage: (s) => log(`stage: ${s}`),
        },
        provider,
      );
      log(`compile ok in ${Date.now() - started}ms | model=${output.modelId}`);

      if (controller.signal.aborted) {
        return;
      }

      const grounded = repo
        ? ` · grounded (${repo.totalFilesScanned} files${repo.truncated ? ', truncated' : ''})`
        : '';

      void this.panel.webview.postMessage({
        type: 'result',
        markdown: output.markdown,
        // FR-011: the target is shown alongside the output, not just in the picker.
        status: `${preset.label} · ${provider.label} · ${output.modelId}${grounded}`,
      });
    } catch (e) {
      if (controller.signal.aborted) {
        // A cancelled run must leave any previous result untouched and show
        // no partial output.
        void this.panel.webview.postMessage({ type: 'cancelled' });
        return;
      }
      const err = CompileError.is(e)
        ? e
        : new CompileError('unknown', e instanceof Error ? e.message : String(e));
      log(`compile failed after ${Date.now() - started}ms | kind=${err.kind} | ${err.message}`);
      void this.panel.webview.postMessage({
        type: 'error',
        kind: err.kind,
        message: err.message,
        // Only these causes have a one-click remedy.
        offerKey: err.kind === 'no-backend' || err.kind === 'unauthorized',
        // A timeout or an unclassified failure is the case where the staged log
        // is the only way to tell what actually stalled.
        offerLog:
          err.kind === 'timeout' ||
          err.kind === 'unknown' ||
          err.kind === 'network' ||
          err.kind === 'backend-failed',
        // A shell command the user runs themselves — displayed, never executed.
        remedy: err.remedy ?? null,
      });
    } finally {
      if (this.inFlight === controller) {
        this.inFlight = undefined;
      }
    }
  }

  private html(): string {
    const webview = this.panel.webview;
    const media = (file: string): vscode.Uri =>
      webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'media', file));

    const n = nonce();
    const csp = [
      "default-src 'none'",
      `style-src ${webview.cspSource}`,
      `script-src 'nonce-${n}'`,
    ].join('; ');

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link href="${media('panel.css')}" rel="stylesheet">
<title>Prompt Constructor</title>
</head>
<body>
  <label class="field-label" for="intent">What do you want the AI to do?</label>
  <textarea id="intent" rows="4" placeholder="e.g. explain this codebase to a new team member"></textarea>

  <div class="controls">
    <label class="inline" for="target">Target</label>
    <select id="target"></select>
    <label class="inline checkbox" title="Let the compiled prompt cite real paths from this workspace.">
      <input type="checkbox" id="grounding"> Use workspace context
    </label>
    <button id="viewContext" class="link">View</button>
    <span class="spacer"></span>
    <button id="compile" class="primary">Compile</button>
    <button id="cancel" hidden>Cancel</button>
  </div>

  <p id="blurb" class="blurb"></p>
  <div id="message" class="message" hidden></div>

  <section id="output-wrap" hidden>
    <div class="output-header">
      <span id="status" class="status"></span>
      <button id="copy">Copy</button>
    </div>
    <pre id="output"></pre>
  </section>

  <script nonce="${n}" src="${media('panel.js')}"></script>
</body>
</html>`;
  }

  private dispose(): void {
    PromptPanel.current = undefined;
    this.inFlight?.abort();
    this.panel.dispose();
    while (this.disposables.length > 0) {
      this.disposables.pop()?.dispose();
    }
  }
}
