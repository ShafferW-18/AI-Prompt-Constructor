// Webview script. Plain JS, no bundler, loaded under a strict CSP with a nonce.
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
    outputWrap: document.getElementById('output-wrap'),
    output: document.getElementById('output'),
    status: document.getElementById('status'),
    copy: document.getElementById('copy'),
  };

  let presets = [];

  /** Restore across panel hide/show so an in-progress intent is never lost. */
  const saved = vscode.getState() || {};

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

      const copy = document.createElement('button');
      copy.textContent = 'Copy command';
      copy.addEventListener('click', function () {
        vscode.postMessage({ type: 'copy', text: remedy.command });
      });
      el.message.appendChild(copy);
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

  let ticker = null;

  /**
   * Show elapsed seconds while compiling. Without it, "Compiling…" is
   * indistinguishable from "wedged", which is precisely the failure that made
   * the timeout necessary in the first place.
   */
  function setBusy(busy, timeoutSeconds) {
    el.compile.disabled = busy;
    el.cancel.hidden = !busy;

    if (ticker !== null) {
      clearInterval(ticker);
      ticker = null;
    }

    if (!busy) {
      el.compile.textContent = 'Compile';
      return;
    }

    const started = Date.now();
    const budget = typeof timeoutSeconds === 'number' && timeoutSeconds > 0 ? timeoutSeconds : null;
    const render = function () {
      const elapsed = Math.floor((Date.now() - started) / 1000);
      el.compile.textContent = budget
        ? 'Compiling… ' + elapsed + 's / ' + budget + 's'
        : 'Compiling… ' + elapsed + 's';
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
    });
  }

  el.compile.addEventListener('click', function () {
    clearMessage();
    vscode.postMessage({
      type: 'compile',
      intent: el.intent.value,
      targetId: el.target.value,
      grounding: el.grounding.checked,
    });
  });

  el.cancel.addEventListener('click', function () {
    vscode.postMessage({ type: 'cancel' });
  });

  el.copy.addEventListener('click', function () {
    vscode.postMessage({ type: 'copy', text: el.output.textContent || '' });
  });

  el.viewContext.addEventListener('click', function () {
    vscode.postMessage({ type: 'viewContext' });
  });

  el.target.addEventListener('change', function () {
    updateBlurb();
    persist();
  });
  el.intent.addEventListener('input', persist);
  el.grounding.addEventListener('change', persist);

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
        updateBlurb();
        el.intent.focus();
        break;

      case 'setIntent':
        el.intent.value = msg.intent;
        persist();
        el.compile.click();
        break;

      case 'compiling':
        setBusy(true, msg.timeoutSeconds);
        clearMessage();
        break;

      case 'result':
        setBusy(false);
        el.status.textContent = msg.status;
        el.output.textContent = msg.markdown;
        el.outputWrap.hidden = false;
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
