// Webview script. Plain JS, no bundler, loaded under a strict CSP with a nonce.
//
// This file holds no logic worth testing, on purpose. Every decision — what is
// stale, whether an edit is valid, which label a stage gets — is made by the pure
// reducer in src/core/panelState.ts, because the test environment has no DOM and
// nothing placed here can be verified by the suite (research D15).
//
// The rule this file must never break: text reaches the DOM through `textContent`
// and nothing else. No innerHTML, no insertAdjacentHTML. The prompt is
// model-authored, so parsing it as markup would be an injection surface and would
// also destroy the `<context>` delimiters the anthropic dialect depends on.
// test/webview-safety.test.ts fails the build if that slips.
(function () {
  'use strict';

  const vscode = acquireVsCodeApi();

  const el = {
    intent: document.getElementById('intent'),
    target: document.getElementById('target'),
    grounding: document.getElementById('grounding'),
    viewContext: document.getElementById('viewContext'),
    compile: document.getElementById('compile'),
    cancel: document.getElementById('cancel'),
    blurb: document.getElementById('blurb'),
    message: document.getElementById('message'),
    stale: document.getElementById('stale'),
    outputWrap: document.getElementById('output-wrap'),
    rendered: document.getElementById('rendered'),
    output: document.getElementById('output'),
    notesWrap: document.getElementById('notes-wrap'),
    notes: document.getElementById('notes'),
    status: document.getElementById('status'),
    viewToggle: document.getElementById('viewToggle'),
    copy: document.getElementById('copy'),
  };

  let presets = [];
  let view = 'rendered';

  /** Restore across panel hide/show so an in-progress intent is never lost. */
  const saved = vscode.getState() || {};

  // ---------------------------------------------------------------- rendering

  /** Append inline spans to a node. Every span becomes a text node. */
  function appendSpans(parent, spans) {
    (spans || []).forEach(function (span) {
      if (span.kind === 'strong') {
        const strong = document.createElement('strong');
        strong.textContent = span.text;
        parent.appendChild(strong);
        return;
      }
      if (span.kind === 'code') {
        const code = document.createElement('code');
        code.textContent = span.text;
        parent.appendChild(code);
        return;
      }
      // Plain text. A literal `<context>` lands here and stays nine characters.
      parent.appendChild(document.createTextNode(span.text));
    });
  }

  function listFrom(block) {
    const list = document.createElement(block.kind === 'numbered' ? 'ol' : 'ul');
    (block.items || []).forEach(function (spans) {
      const item = document.createElement('li');
      appendSpans(item, spans);
      list.appendChild(item);
    });
    return list;
  }

  /** Turn display blocks into DOM. The only place elements are constructed. */
  function renderBlocks(target, blocks) {
    target.textContent = '';
    (blocks || []).forEach(function (block) {
      if (block.kind === 'rule') {
        target.appendChild(document.createElement('hr'));
        return;
      }
      if (block.kind === 'heading') {
        const heading = document.createElement('h' + block.level);
        appendSpans(heading, block.spans);
        target.appendChild(heading);
        return;
      }
      if (block.kind === 'bullets' || block.kind === 'numbered') {
        target.appendChild(listFrom(block));
        return;
      }
      const p = document.createElement('p');
      appendSpans(p, block.spans);
      target.appendChild(p);
    });
  }

  function applyView() {
    const showSource = view === 'source';
    el.output.hidden = !showSource;
    el.rendered.hidden = showSource;
    el.viewToggle.textContent = showSource ? 'Rendered' : 'Source';
    el.viewToggle.setAttribute('aria-pressed', showSource ? 'true' : 'false');
  }

  function showResult(msg) {
    el.status.textContent = msg.status;
    // The source view holds the exact renderer output. Copy uses the retained
    // string in the extension host, so the two can never disagree.
    el.output.textContent = msg.markdown;
    renderBlocks(el.rendered, msg.display && msg.display.body);

    const notes = (msg.display && msg.display.notes) || [];
    el.notesWrap.hidden = notes.length === 0;
    renderBlocks(el.notes, notes);

    el.outputWrap.hidden = false;
    applyView();
  }

  // ----------------------------------------------------------------- messages

  function showMessage(text, kind, offerKey, offerLog, remedy) {
    el.message.textContent = '';
    el.message.className = 'message' + (kind === 'info' ? ' info' : '');

    // Messages are multi-line (the no-backend guidance is numbered), so render
    // each line separately rather than collapsing the whitespace.
    String(text)
      .split('\n')
      .forEach(function (line) {
        const p = document.createElement('div');
        p.textContent = line;
        el.message.appendChild(p);
      });

    if (remedy) {
      // Shown, not run. Signing someone in is not ours to do on their behalf.
      const line = document.createElement('div');
      line.className = 'remedy';
      line.textContent = remedy.label + ': ';
      const code = document.createElement('code');
      code.textContent = remedy.command;
      line.appendChild(code);
      el.message.appendChild(line);

      const copyCommand = document.createElement('button');
      copyCommand.textContent = 'Copy command';
      copyCommand.addEventListener('click', function () {
        // copyText, not copy: `copy` means "the prompt" and would put the wrong
        // thing on the clipboard.
        vscode.postMessage({ type: 'copyText', text: remedy.command });
      });
      el.message.appendChild(copyCommand);
    }

    if (offerKey) {
      const button = document.createElement('button');
      button.textContent = 'Add API key…';
      button.addEventListener('click', function () {
        vscode.postMessage({ type: 'addKey' });
      });
      el.message.appendChild(button);
    }
    if (offerLog) {
      const button = document.createElement('button');
      button.textContent = 'Show log';
      button.addEventListener('click', function () {
        vscode.postMessage({ type: 'showLog' });
      });
      el.message.appendChild(button);
    }
    el.message.hidden = false;
  }

  function clearMessage() {
    el.message.hidden = true;
    el.message.textContent = '';
  }

  /**
   * The staleness callout.
   *
   * Styled apart from an error deliberately: a stale prompt is not a failure, it
   * is a prompt that no longer matches the selection. It carries the recompile
   * action so the fix sits next to the explanation.
   */
  function showStale(detail) {
    el.stale.textContent = '';
    const line = document.createElement('div');
    line.textContent = detail;
    el.stale.appendChild(line);

    const button = document.createElement('button');
    button.textContent = 'Recompile';
    button.addEventListener('click', function () {
      vscode.postMessage({ type: 'compile' });
    });
    el.stale.appendChild(button);
    el.stale.hidden = false;
  }

  // ----------------------------------------------------------------- progress

  let ticker = null;
  let stageLabel = '';

  /**
   * Elapsed seconds plus the current phase.
   *
   * The phase matters more than the counter. The local CLI backend has a measured
   * median of 43s, and "Compiling… 31s" is indistinguishable from wedged — which is
   * the failure the timeout exists for. "Waiting on the model… 31s" is not.
   */
  function setBusy(busy) {
    el.compile.disabled = busy;
    el.cancel.hidden = !busy;

    if (ticker !== null) {
      clearInterval(ticker);
      ticker = null;
    }

    if (!busy) {
      el.compile.textContent = 'Compile';
      stageLabel = '';
      return;
    }

    const started = Date.now();
    const render = function () {
      const elapsed = Math.floor((Date.now() - started) / 1000);
      el.compile.textContent = (stageLabel || 'Compiling') + '… ' + elapsed + 's';
    };
    render();
    ticker = setInterval(render, 1000);
  }

  function updateBlurb() {
    const found = presets.find(function (p) {
      return p.id === el.target.value;
    });
    el.blurb.textContent = found ? found.blurb : '';
  }

  function persist() {
    vscode.setState({
      intent: el.intent.value,
      targetId: el.target.value,
      grounding: el.grounding.checked,
      view: view,
    });
  }

  // ------------------------------------------------------------------- events

  el.compile.addEventListener('click', function () {
    clearMessage();
    vscode.postMessage({ type: 'compile' });
  });

  el.cancel.addEventListener('click', function () {
    vscode.postMessage({ type: 'cancel' });
  });

  el.copy.addEventListener('click', function () {
    // No text sent: the host copies the retained markdown, so an edited prompt and
    // a toggled view both yield the right artifact (FR-016).
    vscode.postMessage({ type: 'copy' });
  });

  el.viewToggle.addEventListener('click', function () {
    view = view === 'source' ? 'rendered' : 'source';
    applyView();
    persist();
    vscode.postMessage({ type: 'setView', view: view });
  });

  el.viewContext.addEventListener('click', function () {
    vscode.postMessage({ type: 'viewContext' });
  });

  el.target.addEventListener('change', function () {
    updateBlurb();
    persist();
    // Report the selection only. Whether that means re-render, mark stale, or do
    // nothing is the reducer's decision, not this file's.
    vscode.postMessage({ type: 'retarget', targetId: el.target.value });
  });

  let intentTimer = null;
  el.intent.addEventListener('input', function () {
    persist();
    // Debounced: staleness does not need recomputing per keystroke.
    if (intentTimer !== null) clearTimeout(intentTimer);
    intentTimer = setTimeout(function () {
      vscode.postMessage({ type: 'intentChanged', intent: el.intent.value });
    }, 200);
  });

  el.grounding.addEventListener('change', function () {
    persist();
    vscode.postMessage({ type: 'groundingChanged', grounding: el.grounding.checked });
  });

  // Ctrl/Cmd+Enter compiles without reaching for the mouse.
  el.intent.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      el.compile.click();
    }
  });

  window.addEventListener('message', function (event) {
    const msg = event.data;

    switch (msg.type) {
      case 'init':
        presets = msg.presets;
        el.target.textContent = '';
        presets.forEach(function (p) {
          const option = document.createElement('option');
          option.value = p.id;
          option.textContent = p.label;
          el.target.appendChild(option);
        });
        el.target.value = saved.targetId || msg.selectedTargetId;
        el.grounding.checked =
          typeof saved.grounding === 'boolean' ? saved.grounding : msg.grounding;
        el.intent.value = msg.intent || saved.intent || '';
        view = saved.view === 'source' ? 'source' : msg.view || 'rendered';
        updateBlurb();
        applyView();
        el.intent.focus();

        // Tell the host what was restored, so its state matches what is on screen.
        // Without this the reducer would judge staleness against a target or intent
        // the operator is not looking at.
        if (el.target.value !== msg.selectedTargetId) {
          vscode.postMessage({ type: 'retarget', targetId: el.target.value });
        }
        if (el.intent.value !== msg.intent) {
          vscode.postMessage({ type: 'intentChanged', intent: el.intent.value });
        }
        if (el.grounding.checked !== msg.grounding) {
          vscode.postMessage({ type: 'groundingChanged', grounding: el.grounding.checked });
        }
        break;

      case 'setIntent':
        el.intent.value = msg.intent;
        persist();
        break;

      case 'compiling':
        setBusy(true);
        clearMessage();
        break;

      case 'stage':
        stageLabel = msg.label;
        break;

      case 'result':
        setBusy(false);
        showResult(msg);
        break;

      case 'rerendered':
        // A free re-render or a valid edit. Busy state is untouched, deliberately:
        // this must never look like a request went out, because none did.
        showResult(msg);
        break;

      case 'stale':
        showStale(msg.detail);
        break;

      case 'staleCleared':
        el.stale.hidden = true;
        el.stale.textContent = '';
        break;

      case 'view':
        view = msg.view;
        applyView();
        break;

      case 'editRejected':
        showMessage(msg.message, 'error', false, false);
        break;

      case 'cancelled':
        // Deliberately leaves any previous result on screen and shows no
        // partial output.
        setBusy(false);
        showMessage('Compilation cancelled.', 'info', false, false);
        break;

      case 'error':
        setBusy(false);
        showMessage(msg.message, 'error', msg.offerKey, msg.offerLog, msg.remedy);
        break;
    }
  });

  vscode.postMessage({ type: 'ready' });
})();
