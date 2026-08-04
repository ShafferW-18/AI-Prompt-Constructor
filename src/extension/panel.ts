import * as vscode from 'vscode';
import { compilePrompt } from '../core/compile.js';
import { CompileError } from '../core/providers/types.js';
import { formatRepoContext } from '../core/repo.js';
import { createPanelState, reduce } from '../core/panelState.js';
import type { InboundMessage, PanelEffect, PanelState } from '../core/panelState.js';
import type { PanelStage } from '../core/stageLabel.js';
import { TARGET_PRESETS, resolvePreset } from '../core/target.js';
import { groundingEnabled, timeoutMs } from './config.js';
import { log, showLog } from './log.js';
import { collectRepoContext } from './repoContext.js';
import { promptForApiKey } from './secrets.js';
import { PromptLibraryStore } from './promptLibraryStore.js';
import { describeBackend, resolveProvider } from './providers/resolve.js';
import { chooseBackend, chooseModel, openExtensionSettings } from './settingsPicker.js';

/**
 * The VS Code adapter for the prompt panel.
 *
 * Deliberately thin. Every state decision lives in `src/core/panelState.ts` as a
 * pure reducer, because this file imports `vscode` and therefore cannot be unit
 * tested — which is why it had no test file for two features (research D15). What
 * remains here is work that genuinely needs the editor: owning the webview,
 * running the asynchronous compile, and performing the effects the reducer asks
 * for.
 *
 * The rule to preserve: **no branching on prompt state in this file.** If a
 * decision needs the retained specification, staleness, or whether an edit is
 * valid, it belongs in the reducer where a test can reach it.
 */
export class PromptPanel {
  private static current: PromptPanel | undefined;

  private readonly panel: vscode.WebviewPanel;
  private readonly context: vscode.ExtensionContext;
  private readonly disposables: vscode.Disposable[] = [];
  /** Non-undefined only while a compilation is in flight. */
  private inFlight: AbortController | undefined;
  private state: PanelState;
  private readonly libraryStore: PromptLibraryStore;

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
    this.libraryStore = new PromptLibraryStore(context.globalState);
    const storedLibrary = this.libraryStore.read();

    this.state = createPanelState({
      presets: TARGET_PRESETS.map((p) => ({ id: p.id, label: p.label, blurb: p.blurb })),
      grounding: groundingEnabled(),
      intent: intent ?? '',
      library: storedLibrary.library,
      libraryWritable: storedLibrary.writable,
      libraryWarnings: storedLibrary.warnings,
    });

    this.panel.webview.html = this.html();

    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);
    this.panel.webview.onDidReceiveMessage(
      (message: InboundMessage) => this.dispatch(message),
      null,
      this.disposables,
    );

    // Deliberately not awaited: the panel must open whether or not a backend can be
    // resolved, and a slow resolution arrives late rather than delaying the panel
    // (FR-003, SC-007). Resolution is memoised per session, so this is a cache hit
    // after the first panel open.
    void this.refreshBackend();

    // A change made anywhere — the editor's settings, another window, our own
    // pickers — is reflected without a reload (FR-013).
    vscode.workspace.onDidChangeConfiguration(
      (e) => {
        if (e.affectsConfiguration('promptConstructor')) {
          void this.refreshBackend();
        }
      },
      null,
      this.disposables,
    );
  }

  /** Resolve what would compile next and push it to the webview. */
  private async refreshBackend(): Promise<void> {
    const backend = await describeBackend(this.context);
    this.dispatch({ type: 'backendResolved', backend });
  }

  /** Used by the "Compile Selection" command: fill the box and compile it. */
  private setIntent(intent: string): void {
    this.dispatch({ type: 'intentChanged', intent });
    void this.panel.webview.postMessage({ type: 'setIntent', intent });
    this.dispatch({ type: 'compile' });
  }

  /**
   * Feed one message through the reducer, post what it produced, perform what it
   * asked for.
   *
   * Outbound messages go first so the webview reflects the new state before a
   * modal effect can take focus.
   */
  private dispatch(message: InboundMessage): void {
    const transition = reduce(this.state, message);
    this.state = transition.state;

    for (const outbound of transition.outbound) {
      void this.panel.webview.postMessage(outbound);
    }
    for (const effect of transition.effects) {
      void this.perform(effect);
    }
  }

  private async perform(effect: PanelEffect): Promise<void> {
    switch (effect.kind) {
      case 'start-compile':
        await this.compile(effect.intent, effect.targetId, effect.grounding);
        return;

      case 'abort-compile':
        // The in-flight promise rejects with kind 'cancelled', and the webview
        // keeps whatever result was already on screen.
        this.inFlight?.abort();
        this.inFlight = undefined;
        return;

      case 'copy':
        await vscode.env.clipboard.writeText(effect.text);
        void vscode.window.showInformationMessage('Prompt copied to clipboard.');
        return;

      case 'show-log':
        showLog();
        return;

      case 'prompt-for-key':
        if (await promptForApiKey(this.context)) {
          void vscode.window.showInformationMessage('API key stored. Try compiling again.');
        }
        return;

      case 'show-collected-context':
        await this.showCollectedContext();
        return;

      case 'confirm-replace': {
        // FR-008. A modal rather than an in-panel confirmation: unmissable,
        // already accessible, and needing no new webview state machine. The answer
        // returns through the reducer so the decision itself stays testable.
        const choice = await vscode.window.showWarningMessage(
          'Recompiling replaces the edits you have made to this prompt.',
          {
            modal: true,
            detail: 'Your edited specification will be discarded and rebuilt from the model.',
          },
          'Recompile',
        );
        this.dispatch({ type: 'replaceAnswer', proceed: choice === 'Recompile' });
        return;
      }

      // The editor's own pickers. No settings form here, deliberately: configuration
      // resolves across scopes, and a form that writes one while another overrides it
      // changes on screen and does nothing (004 FR-008). The panel does not update
      // itself afterwards either — `onDidChangeConfiguration` does, so a change made
      // anywhere lands the same way (FR-013).
      case 'choose-backend':
        await chooseBackend();
        return;

      case 'choose-model':
        await chooseModel(effect.backendId);
        return;

      case 'open-settings':
        await openExtensionSettings();
        return;

      case 'save-prompt-as': {
        const name = await vscode.window.showInputBox({
          title: 'Save prompt',
          prompt: 'Name this saved prompt',
          value: effect.suggestedName,
          validateInput: (value) => (value.trim() === '' ? 'Enter a name.' : undefined),
        });
        if (name === undefined) {
          this.dispatch({ type: 'libraryOperationCancelled' });
          return;
        }
        try {
          const saved = await this.libraryStore.saveNew({ ...effect.content, name: name.trim() });
          this.dispatch({
            type: 'libraryChanged',
            library: saved.library,
            loadedPromptId: saved.id,
            message: `Saved “${name.trim()}”.`,
          });
        } catch (error) {
          this.libraryFailure(error);
        }
        return;
      }

      case 'update-saved-prompt':
        try {
          const library = await this.libraryStore.update(effect.id, effect.content);
          this.dispatch({ type: 'libraryChanged', library, loadedPromptId: effect.id, message: 'Saved changes.' });
        } catch (error) {
          this.libraryFailure(error);
        }
        return;

      case 'rename-saved-prompt': {
        const name = await vscode.window.showInputBox({
          title: 'Rename saved prompt',
          prompt: 'Choose a new name',
          value: effect.currentName,
          validateInput: (value) => (value.trim() === '' ? 'Enter a name.' : undefined),
        });
        if (name === undefined || name.trim() === effect.currentName) {
          this.dispatch({ type: 'libraryOperationCancelled' });
          return;
        }
        try {
          const library = await this.libraryStore.rename(effect.id, name.trim());
          this.dispatch({ type: 'libraryChanged', library, message: `Renamed to “${name.trim()}”.` });
        } catch (error) {
          this.libraryFailure(error);
        }
        return;
      }

      case 'delete-saved-prompt': {
        const choice = await vscode.window.showWarningMessage(
          `Delete “${effect.name}”?`,
          { modal: true, detail: 'This removes the saved prompt from your local library.' },
          'Delete',
        );
        if (choice !== 'Delete') {
          this.dispatch({ type: 'libraryOperationCancelled' });
          return;
        }
        try {
          const library = await this.libraryStore.delete(effect.id);
          this.dispatch({ type: 'libraryChanged', library, message: `Deleted “${effect.name}”.` });
        } catch (error) {
          this.libraryFailure(error);
        }
        return;
      }

      case 'confirm-load-prompt': {
        const choice = await vscode.window.showWarningMessage(
          `Load “${effect.name}” and discard your current edits?`,
          { modal: true },
          'Load',
        );
        this.dispatch({ type: 'loadAnswer', id: effect.id, proceed: choice === 'Load' });
        return;
      }
    }
  }

  private libraryFailure(error: unknown): void {
    this.dispatch({
      type: 'libraryFailed',
      message: error instanceof Error ? error.message : String(error),
    });
  }

  /**
   * FR-019 of feature 001: show exactly what would be sent, before sending it.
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

  /**
   * Report a phase.
   *
   * Goes through the reducer so the label comes from the single map in
   * `stageLabel.ts` and the webview never holds one of its own (FR-021).
   */
  private stage(stage: PanelStage): void {
    this.dispatch({ type: 'stage', stage });
    log(`stage: ${stage}`);
  }

  private async compile(intent: string, targetId: string, grounding: boolean): Promise<void> {
    this.inFlight?.abort();
    const controller = new AbortController();
    this.inFlight = controller;

    const preset = resolvePreset(targetId);
    const budget = timeoutMs();
    const started = Date.now();
    log(`--- compile start | target=${preset.id} grounding=${grounding}`);

    try {
      this.stage('resolving-backend');
      const provider = await resolveProvider(this.context);
      log(
        `provider=${provider.id} constrainedDecoding=${provider.capabilities.supportsConstrainedDecoding}`,
      );

      // The checkbox gates collection entirely: unticked means the workspace is
      // never read, not merely that the result is discarded.
      let repo;
      if (grounding) {
        this.stage('scanning-workspace');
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
          intent,
          target: preset.target,
          repo,
          signal: controller.signal,
          timeoutMs: budget,
          onStage: (s) => this.stage(s),
        },
        provider,
      );
      log(`compile ok in ${Date.now() - started}ms | model=${output.modelId}`);

      if (controller.signal.aborted) {
        return;
      }

      this.dispatch({
        type: 'compileSucceeded',
        outcome: {
          spec: output.spec,
          intent,
          // The target the result is attributed to is the one it was compiled
          // against, never whatever the dropdown says now — the operator may have
          // moved it during a 43-second wait.
          targetId: preset.id,
          providerLabel: provider.label,
          modelId: output.modelId,
          // Spelled out rather than abbreviated: a truncated scan means the
          // language mix in the prompt may be skewed, which is worth more than
          // one grey word (feature 002 undercounted a repo's primary language
          // by 75% at a lower cap).
          groundedNote: repo
            ? ` · ${repo.totalFilesScanned.toLocaleString('en-US')} files scanned${
                repo.truncated ? ' (truncated — raise grounding.maxFiles)' : ''
              }`
            : '',
        },
      });
    } catch (e) {
      if (controller.signal.aborted) {
        // A cancelled run must leave any previous result untouched and show no
        // partial output.
        this.dispatch({ type: 'compileCancelled' });
        return;
      }
      const err = CompileError.is(e)
        ? e
        : new CompileError('unknown', e instanceof Error ? e.message : String(e));
      log(`compile failed after ${Date.now() - started}ms | kind=${err.kind} | ${err.message}`);
      this.dispatch({
        type: 'compileFailed',
        kind: err.kind,
        message: err.message,
        ...(err.remedy ? { remedy: err.remedy } : {}),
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
  <!-- Zone 1: what you are asking for. -->
  <section class="zone zone-input">
    <label class="field-label" for="intent">What do you want the AI to do?</label>
    <textarea id="intent" rows="4" placeholder="e.g. explain this codebase to a new team member"></textarea>

    <div class="controls">
      <label class="inline" for="target">Paste into</label>
      <select id="target" title="Where this prompt is going. This is not the model that compiles it — that is promptConstructor.provider."></select>
      <label class="inline checkbox" title="Let the compiled prompt cite real paths from this workspace.">
        <input type="checkbox" id="grounding"> Use workspace context
      </label>
      <button id="viewContext" class="link">View</button>
      <span class="spacer"></span>
      <button id="compile" class="primary">Compile</button>
      <button id="cancel" hidden>Cancel</button>
    </div>

    <p id="blurb" class="blurb"></p>

    <!-- What will compile this, before it runs. The two axes are different things:
         "Paste into" above is the destination; this is the engine. -->
    <div class="backend-row">
      <span class="eyebrow">Compiling with</span>
      <span id="backend" class="backend" role="status" aria-live="polite">Checking…</span>
      <button id="chooseBackend" class="link">Change</button>
      <button id="chooseModel" class="link" hidden>Model</button>
      <span class="spacer"></span>
      <button id="openSettings" class="link">All settings</button>
    </div>
  </section>

  <section class="zone library-zone">
    <div class="library-head">
      <button id="libraryToggle" class="disclosure" aria-expanded="false" aria-controls="libraryList">Saved prompts</button>
      <span id="libraryCount" class="library-count">0</span>
    </div>
    <div id="libraryList" class="library-list" hidden></div>
  </section>

  <!-- A 43s median wait gets a real affordance, not a changing button label. Every
       step shown is a phase the host actually reports (FR-019, FR-021). -->
  <section id="progress" class="progress" hidden>
    <div class="progress-rail"><div id="progressFill" class="progress-fill"></div></div>
    <div class="progress-row">
      <span id="progressPhase" class="progress-phase" role="status" aria-live="polite"></span>
      <span id="progressTime" class="progress-time"></span>
    </div>
    <ol id="steps" class="steps"></ol>
  </section>

  <!-- Announced politely rather than silently swapped, so a screen reader hears
       both completion and failure (FR-026). -->
  <div id="message" class="message" role="status" aria-live="polite" hidden></div>
  <div id="stale" class="message stale" role="status" aria-live="polite" hidden></div>

  <!-- Zone 2, before anything is compiled: what this does, and one click to see it
       (FR-027). The example must compile unmodified — that is SC-010. -->
  <section id="empty-state" class="empty">
    <p class="empty-lead">Turn a rough sentence into a fully structured prompt — role, task, decomposed steps, and an explicit output format — aimed at the tool you will paste it into.</p>
    <p class="empty-hint">Type what you want above and press Compile, or start from an example:</p>
    <button id="example" class="example">explain this codebase to a new team member</button>
  </section>

  <!-- Zone 2, after: the prompt, and the specification behind it. -->
  <section id="output-wrap" class="zone" hidden>
    <div class="output-header">
      <span id="status" class="status" role="status" aria-live="polite"></span>
      <button id="savePrompt">Save</button>
      <button id="savePromptAs">Save as new</button>
      <button id="viewToggle" aria-pressed="false">Source</button>
      <button id="copy">Copy</button>
    </div>

    <div id="panes" class="panes">
      <div class="pane pane-prompt">
        <!-- Two projections of one artifact. Copy always yields the source (FR-016). -->
        <div id="rendered" class="rendered"></div>
        <pre id="output" hidden></pre>
        <section id="notes-wrap" class="notes" hidden>
          <h2 class="notes-heading">Notes for you</h2>
          <p class="notes-caption">Not part of the prompt above.</p>
          <div id="notes"></div>
        </section>
      </div>

      <!-- The specification behind the prompt. Editing it re-renders with no model
           call, which is the whole point of the feature. Collapsed by default: the
           common flow is compile, read, copy. -->
      <section class="pane pane-editor editor">
        <div class="editor-header">
          <button id="editorToggle" class="disclosure" aria-expanded="false" aria-controls="editor">
            Edit specification
          </button>
          <span id="editorHint" class="editor-hint" hidden>Changes re-render instantly — no model call.</span>
        </div>
        <div id="editor" hidden></div>
      </section>
    </div>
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

function nonce(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  for (let i = 0; i < 32; i++) {
    out += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return out;
}
