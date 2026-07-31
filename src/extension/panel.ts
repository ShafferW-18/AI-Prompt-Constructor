import * as vscode from 'vscode';
import { compilePrompt } from '../core/compile.js';
import { CompileError } from '../core/providers/types.js';
import { TARGET_PRESETS, resolvePreset } from '../core/target.js';
import { defaultTargetId, groundingEnabled } from './config.js';
import { promptForApiKey } from './secrets.js';
import { resolveProvider } from './providers/resolve.js';

/** Messages the webview sends to the extension. */
type InboundMessage =
  | { type: 'ready' }
  | { type: 'compile'; intent: string; targetId: string; grounding: boolean }
  | { type: 'cancel' }
  | { type: 'copy'; text: string }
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

      case 'addKey':
        if (await promptForApiKey(this.context)) {
          void vscode.window.showInformationMessage('API key stored. Try compiling again.');
        }
        return;
    }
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
    void this.panel.webview.postMessage({ type: 'compiling' });

    try {
      const provider = await resolveProvider(this.context);

      // Workspace grounding (US3 / T041) attaches here.
      const output = await compilePrompt(
        { intent: message.intent, target: preset.target, signal: controller.signal },
        provider,
      );

      if (controller.signal.aborted) {
        return;
      }

      void this.panel.webview.postMessage({
        type: 'result',
        markdown: output.markdown,
        // FR-011: the target is shown alongside the output, not just in the picker.
        status: `${preset.label} · ${provider.label} · ${output.modelId}`,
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
      void this.panel.webview.postMessage({
        type: 'error',
        kind: err.kind,
        message: err.message,
        // Only this cause has a one-click remedy.
        offerKey: err.kind === 'no-backend' || err.kind === 'unauthorized',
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
    <!-- Disabled until T041 (US3) wires workspace collection into the compile
         path. A checkbox that silently does nothing is worse than an absent one. -->
    <label class="inline checkbox" title="Workspace grounding arrives in the next phase.">
      <input type="checkbox" id="grounding" disabled> Use workspace context
    </label>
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
