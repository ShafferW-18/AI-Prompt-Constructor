// Webview script. Plain JS, no bundler, loaded under a strict CSP with a nonce.
//
// This file holds no logic worth testing, on purpose. Every decision — what is
// stale, whether an edit is valid, which label a stage gets — is made by the pure
// reducer in src/core/panelState.ts, because the test environment has no DOM and
// nothing placed here can be verified by the suite (research D15). What lives here
// is form state and DOM construction, which is the one thing a webview is
// genuinely better placed to own.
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
    editorToggle: document.getElementById('editorToggle'),
    editor: document.getElementById('editor'),
    editorHint: document.getElementById('editorHint'),
    panes: document.getElementById('panes'),
    promptPane: document.querySelector('.pane-prompt'),
    emptyState: document.getElementById('empty-state'),
    example: document.getElementById('example'),
    backend: document.getElementById('backend'),
    chooseBackend: document.getElementById('chooseBackend'),
    chooseModel: document.getElementById('chooseModel'),
    openSettings: document.getElementById('openSettings'),
    progress: document.getElementById('progress'),
    progressFill: document.getElementById('progressFill'),
    progressPhase: document.getElementById('progressPhase'),
    progressTime: document.getElementById('progressTime'),
    steps: document.getElementById('steps'),
    libraryToggle: document.getElementById('libraryToggle'),
    libraryCount: document.getElementById('libraryCount'),
    libraryList: document.getElementById('libraryList'),
    savePrompt: document.getElementById('savePrompt'),
    savePromptAs: document.getElementById('savePromptAs'),
    attachSelection: document.getElementById('attachSelection'),
    attachFile: document.getElementById('attachFile'),
    attachFiles: document.getElementById('attachFiles'),
    inspectRequest: document.getElementById('inspectRequest'),
    attachments: document.getElementById('attachments'),
    inspection: document.getElementById('inspection'),
    inspectionContent: document.getElementById('inspectionContent'),
    closeInspection: document.getElementById('closeInspection'),
    workflow: document.getElementById('workflow'),
    workflowHint: document.getElementById('workflowHint'),
    attachGit: document.getElementById('attachGit'),
    attachDiagnostics: document.getElementById('attachDiagnostics'),
  };

  /**
   * Inline SVG icons, built with createElementNS.
   *
   * Chosen over an icon font on purpose: no `font-src` in the CSP, no shipped
   * asset, no dependency, and they inherit `currentColor` so they track the theme
   * for free. Every path below is a constant in this file, so there is no
   * untrusted string anywhere near the DOM.
   */
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const ICON_PATHS = {
    up: 'M3.5 9.5 8 5l4.5 4.5',
    down: 'M3.5 6.5 8 11l4.5-4.5',
    remove: 'M4.5 4.5l7 7M11.5 4.5l-7 7',
    add: 'M8 3.5v9M3.5 8h9',
    spark: 'M8 2.5l1.5 3.6 3.9.3-3 2.5.9 3.8L8 10.7l-3.3 2 .9-3.8-3-2.5 3.9-.3z',
  };

  function icon(name) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('width', '13');
    svg.setAttribute('height', '13');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.5');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    // Decorative: the accessible name lives on the button's aria-label.
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', ICON_PATHS[name]);
    svg.appendChild(path);
    return svg;
  }

  /** Re-trigger the entrance animation on a node that is already in the DOM. */
  function reveal(node) {
    node.classList.remove('reveal');
    void node.offsetWidth;
    node.classList.add('reveal');
  }

  let presets = [];
  let view = 'rendered';

  /** Restore across panel hide/show so an in-progress intent is never lost. */
  const saved = vscode.getState() || {};

  let libraryOpen = saved.libraryOpen === true;
  let libraryWritable = true;
  let libraryBusy = false;
  let libraryEntries = [];
  let loadedPromptId;
  let attachmentEntries = [];
  let recipes = [];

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

  /** Turn display blocks into DOM. The only place prompt elements are built. */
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

  /**
   * Render what will compile next.
   *
   * Three states, and the difference matters: resolving is not the same as
   * unavailable, and unavailable must say what was tried rather than go blank.
   */
  function showBackend(state) {
    el.backend.classList.remove('backend-unavailable');
    el.chooseModel.hidden = true;

    if (!state || state.kind === 'resolving') {
      el.backend.textContent = 'Checking…';
      el.backend.title = '';
      return;
    }

    if (state.kind === 'unavailable') {
      el.backend.textContent = 'Nothing available';
      el.backend.classList.add('backend-unavailable');
      el.backend.title =
        'Tried: ' + (state.tried || []).join(', ') + '\n\n' + (state.message || '');
      return;
    }

    const d = state.display;
    // A model of undefined means the backend defers to the tool's own choice, which
    // is a real answer and must not read as blank.
    el.backend.textContent = d.model ? d.label + ' · ' + d.model : d.label;
    el.backend.title =
      (d.resolvedAutomatically
        ? 'Resolved automatically — the first available backend in preference order.'
        : 'Forced by promptConstructor.provider.') +
      (d.model ? '' : '\n\nNo model configured: the backend uses its own default.');
    // Only offered when the active backend actually selects a model.
    el.chooseModel.hidden = !d.selectsModel;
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
    // The full model identifier and both target axes live here rather than
    // inline, so the status line stays scannable without losing the evidence.
    if (msg.statusDetail) el.status.title = msg.statusDetail;
    // The source view holds the exact renderer output. Copy uses the retained
    // string in the extension host, so the two can never disagree.
    el.output.textContent = msg.markdown;
    renderBlocks(el.rendered, msg.display && msg.display.body);

    const notes = (msg.display && msg.display.notes) || [];
    el.notesWrap.hidden = notes.length === 0;
    renderBlocks(el.notes, notes);

    el.outputWrap.hidden = false;
    // Once there is a prompt on screen, the introduction has served its purpose.
    el.emptyState.hidden = true;
    applyView();
    reveal(view === 'source' ? el.output : el.rendered);
  }

  function libraryButton(label, title, action) {
    const button = document.createElement('button');
    button.className = 'mini library-action';
    button.textContent = label;
    button.title = title;
    button.disabled = !libraryWritable || libraryBusy || el.compile.disabled;
    button.addEventListener('click', action);
    return button;
  }

  function buildLibrary() {
    el.libraryList.textContent = '';
    el.libraryList.hidden = !libraryOpen;
    el.libraryToggle.setAttribute('aria-expanded', libraryOpen ? 'true' : 'false');
    el.libraryCount.textContent = String(libraryEntries.length);

    if (libraryEntries.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'group-empty';
      empty.textContent = libraryWritable
        ? 'Save a compiled prompt to reuse it here.'
        : 'Saved prompts cannot be changed by this extension version.';
      el.libraryList.appendChild(empty);
      return;
    }

    libraryEntries.forEach(function (entry) {
      const row = document.createElement('div');
      row.className = 'library-entry';
      if (entry.id === loadedPromptId) row.classList.add('loaded');

      const main = document.createElement('button');
      main.className = 'library-load';
      main.textContent = entry.name;
      main.title = 'Load ' + entry.name;
      main.disabled = libraryBusy || el.compile.disabled;
      main.addEventListener('click', function () {
        vscode.postMessage({ type: 'loadPrompt', id: entry.id });
      });
      row.appendChild(main);

      const actions = document.createElement('span');
      actions.className = 'library-actions';
      actions.appendChild(libraryButton('Rename', 'Rename ' + entry.name, function () {
        vscode.postMessage({ type: 'renamePrompt', id: entry.id });
      }));
      actions.appendChild(libraryButton('Delete', 'Delete ' + entry.name, function () {
        vscode.postMessage({ type: 'deletePrompt', id: entry.id });
      }));
      row.appendChild(actions);
      el.libraryList.appendChild(row);
    });
  }

  function formatRange(range) {
    if (!range) return '';
    return (
      ' · lines ' +
      String(range.start.line + 1) +
      (range.end.line === range.start.line ? '' : '–' + String(range.end.line + 1))
    );
  }

  function buildAttachments() {
    el.attachments.textContent = '';
    if (attachmentEntries.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'group-empty';
      empty.textContent = 'No source attached.';
      el.attachments.appendChild(empty);
      return;
    }

    attachmentEntries.forEach(function (entry) {
      const card = document.createElement('div');
      card.className = 'attachment-card';
      if (entry.stale) card.classList.add('attachment-stale');

      const copy = document.createElement('div');
      copy.className = 'attachment-copy';
      const title = document.createElement('strong');
      title.textContent =
        entry.kind === 'selection' ? 'Selection' :
        entry.kind === 'current-file' ? 'Current file' :
        entry.kind === 'git-diff' ? 'Git diff' :
        entry.kind === 'diagnostics' ? 'Diagnostics' : 'File';
      copy.appendChild(title);
      const details = document.createElement('span');
      const countDetail = entry.kind === 'git-diff'
        ? ' · ' + entry.scope + ' · ' + entry.changedFileCount + ' changed files'
        : entry.kind === 'diagnostics'
          ? ' · ' + entry.scope + ' · ' + entry.includedCount + ' included' +
            (entry.omittedCount ? ' · ' + entry.omittedCount + ' omitted' : '')
          : formatRange(entry.range) + ' · ' + entry.languageId;
      details.textContent =
        entry.displayPath + countDetail +
        ' · ' + Number(entry.characterCount).toLocaleString() + ' chars' +
        ' · ' + Number(entry.utf8ByteCount).toLocaleString() + ' bytes' +
        (entry.stale ? ' · source changed' : '');
      copy.appendChild(details);
      card.appendChild(copy);

      const actions = document.createElement('span');
      actions.className = 'attachment-actions';
      const refresh = document.createElement('button');
      refresh.textContent = 'Refresh';
      refresh.addEventListener('click', function () {
        vscode.postMessage({ type: 'refreshAttachment', id: entry.id });
      });
      actions.appendChild(refresh);
      const remove = document.createElement('button');
      remove.textContent = 'Remove';
      remove.addEventListener('click', function () {
        vscode.postMessage({ type: 'removeAttachment', id: entry.id });
      });
      actions.appendChild(remove);
      card.appendChild(actions);
      el.attachments.appendChild(card);
    });
  }

  // ------------------------------------------------------------- spec editor

  /**
   * The operator's working copy of the specification.
   *
   * A whole candidate is posted on every change (research D14) rather than a
   * delta: the host revalidates the entire object anyway, so a delta protocol
   * would buy nothing and cost an operation vocabulary. It also means an invalid
   * intermediate state — a field being retyped — is simply a candidate that fails
   * validation, leaving the last valid rendering on screen.
   */
  let draft = null;
  let editorOpen = saved.editorOpen === true;
  let editTimer = null;

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function postEdit() {
    if (editTimer !== null) {
      clearTimeout(editTimer);
      editTimer = null;
    }
    if (draft !== null) {
      vscode.postMessage({ type: 'editSpec', spec: draft });
    }
  }

  /**
   * Typing is debounced; structural changes are not (research D12).
   *
   * The constraint is message volume, not latency: a round trip is a postMessage
   * plus pure string building. But a button press that took 200ms to show anything
   * would feel broken, so add, remove, and reorder apply immediately.
   */
  function postEditDebounced() {
    if (editTimer !== null) clearTimeout(editTimer);
    editTimer = setTimeout(postEdit, 200);
  }

  /** Rebuild the editor and push the change. Focus the given field if named. */
  function structuralChange(focusPath) {
    buildEditor();
    postEdit();
    if (focusPath) {
      const next = el.editor.querySelector('[data-field="' + focusPath + '"]');
      if (next) next.focus();
    }
  }

  function fieldId(path) {
    return 'f-' + path.replace(/[^a-zA-Z0-9]+/g, '-');
  }

  function textControl(value, path, multiline, assign) {
    const control = document.createElement(multiline ? 'textarea' : 'input');
    if (multiline) {
      control.rows = 2;
    } else {
      control.type = 'text';
    }
    control.value = value;
    control.id = fieldId(path);
    control.setAttribute('data-field', path);
    control.addEventListener('input', function () {
      assign(control.value);
      // Rebuilding here would destroy the caret, so the DOM is left alone and
      // only the host is told.
      postEditDebounced();
    });
    return control;
  }

  function labelledField(labelText, path, value, multiline, assign) {
    const wrap = document.createElement('div');
    wrap.className = 'field';

    const label = document.createElement('label');
    label.textContent = labelText;
    label.setAttribute('for', fieldId(path));
    wrap.appendChild(label);
    wrap.appendChild(textControl(value, path, multiline, assign));
    return wrap;
  }

  function miniButton(iconName, title, onClick, disabled) {
    const button = document.createElement('button');
    button.className = 'mini';
    button.appendChild(icon(iconName));
    button.title = title;
    // The glyph is decorative; the accessible name carries the meaning.
    button.setAttribute('aria-label', title);
    button.disabled = disabled === true;
    button.addEventListener('click', onClick);
    return button;
  }

  /** A labelled add button — the one control that should read as an invitation. */
  function addButton(title, onClick) {
    const button = document.createElement('button');
    button.className = 'mini add';
    button.appendChild(icon('add'));
    const label = document.createElement('span');
    label.textContent = 'Add';
    button.appendChild(label);
    button.title = title;
    button.setAttribute('aria-label', title);
    button.addEventListener('click', onClick);
    return button;
  }

  /**
   * Move up, move down, remove.
   *
   * Buttons rather than drag-and-drop so reordering has a keyboard path at all
   * (research D8). Drag would need a keyboard alternative built alongside it,
   * which in practice means shipping the accessible path second or never.
   */
  function rowControls(arr, index, pathFor) {
    const controls = document.createElement('span');
    controls.className = 'row-controls';

    controls.appendChild(
      miniButton(
        'up',
        'Move up',
        function () {
          const previous = arr[index - 1];
          arr[index - 1] = arr[index];
          arr[index] = previous;
          structuralChange(pathFor(index - 1));
        },
        index === 0,
      ),
    );
    controls.appendChild(
      miniButton(
        'down',
        'Move down',
        function () {
          const next = arr[index + 1];
          arr[index + 1] = arr[index];
          arr[index] = next;
          structuralChange(pathFor(index + 1));
        },
        index === arr.length - 1,
      ),
    );
    controls.appendChild(
      miniButton('remove', 'Remove', function () {
        arr.splice(index, 1);
        structuralChange();
      }),
    );
    return controls;
  }

  function groupHead(labelText, onAdd, addTitle) {
    const head = document.createElement('div');
    head.className = 'group-head';

    const name = document.createElement('span');
    name.className = 'group-label';
    name.textContent = labelText;
    head.appendChild(name);
    head.appendChild(addButton(addTitle, onAdd));
    return head;
  }

  /** A reorderable list of plain strings. */
  function stringList(labelText, path, arr, multiline) {
    const group = document.createElement('div');
    group.className = 'group';
    group.setAttribute('data-field-wrap', path);

    group.appendChild(
      groupHead(
        labelText,
        function () {
          arr.push('');
          structuralChange(path + '[' + (arr.length - 1) + ']');
        },
        'Add to ' + labelText,
      ),
    );

    arr.forEach(function (value, index) {
      const row = document.createElement('div');
      row.className = 'row';
      const itemPath = path + '[' + index + ']';
      row.appendChild(
        textControl(value, itemPath, multiline, function (v) {
          arr[index] = v;
        }),
      );
      row.appendChild(
        rowControls(arr, index, function (i) {
          return path + '[' + i + ']';
        }),
      );
      group.appendChild(row);
    });

    if (arr.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'group-empty';
      empty.textContent = 'None.';
      group.appendChild(empty);
    }

    return group;
  }

  /** Sections, each with a heading and its own reorderable directives. */
  function sectionsEditor() {
    const group = document.createElement('div');
    group.className = 'group';
    group.setAttribute('data-field-wrap', 'sections');

    group.appendChild(
      groupHead(
        'Sections',
        function () {
          // Seeded with valid placeholder text rather than empty strings. A
          // heading must be non-empty, so an empty one would make "Add section"
          // immediately report an error against a field the operator has not
          // typed in yet — technically correct and needlessly alarming.
          draft.sections.push({ heading: 'New section', directives: [''] });
          structuralChange('sections[' + (draft.sections.length - 1) + '].heading');
        },
        'Add a section',
      ),
    );

    draft.sections.forEach(function (section, index) {
      const card = document.createElement('div');
      card.className = 'card';

      const head = document.createElement('div');
      head.className = 'card-head';
      const ordinal = document.createElement('span');
      ordinal.className = 'ordinal';
      ordinal.textContent = String(index + 1);
      head.appendChild(ordinal);
      head.appendChild(
        rowControls(draft.sections, index, function (i) {
          return 'sections[' + i + '].heading';
        }),
      );
      card.appendChild(head);

      card.appendChild(
        labelledField(
          'Heading',
          'sections[' + index + '].heading',
          section.heading,
          false,
          function (v) {
            section.heading = v;
          },
        ),
      );
      card.appendChild(
        stringList(
          'Directives',
          'sections[' + index + '].directives',
          section.directives,
          true,
        ),
      );

      group.appendChild(card);
    });

    return group;
  }

  /** Operator notes: label and body pairs. */
  function notesEditor() {
    const group = document.createElement('div');
    group.className = 'group';
    group.setAttribute('data-field-wrap', 'notes');

    group.appendChild(
      groupHead(
        'Notes for you',
        function () {
          // Both fields must be non-empty, so both are seeded — see the note on
          // adding a section.
          draft.notes.push({ label: 'New note', body: 'What to adjust, and its effect.' });
          structuralChange('notes[' + (draft.notes.length - 1) + '].label');
        },
        'Add a note',
      ),
    );

    draft.notes.forEach(function (note, index) {
      const card = document.createElement('div');
      card.className = 'card';

      const head = document.createElement('div');
      head.className = 'card-head';
      const ordinal = document.createElement('span');
      ordinal.className = 'ordinal';
      ordinal.textContent = String(index + 1);
      head.appendChild(ordinal);
      head.appendChild(
        rowControls(draft.notes, index, function (i) {
          return 'notes[' + i + '].label';
        }),
      );
      card.appendChild(head);

      card.appendChild(
        labelledField('Label', 'notes[' + index + '].label', note.label, false, function (v) {
          note.label = v;
        }),
      );
      card.appendChild(
        labelledField('Body', 'notes[' + index + '].body', note.body, true, function (v) {
          note.body = v;
        }),
      );

      group.appendChild(card);
    });

    if (draft.notes.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'group-empty';
      empty.textContent = 'None.';
      group.appendChild(empty);
    }

    return group;
  }

  function buildEditor() {
    el.editor.textContent = '';
    if (draft === null) return;

    const error = document.createElement('p');
    error.className = 'field-error';
    error.id = 'editorError';
    error.setAttribute('role', 'alert');
    error.hidden = true;
    el.editor.appendChild(error);

    el.editor.appendChild(
      labelledField('Title', 'title', draft.title, false, function (v) {
        draft.title = v;
      }),
    );
    el.editor.appendChild(
      labelledField('Role', 'role', draft.role, true, function (v) {
        draft.role = v;
      }),
    );
    el.editor.appendChild(
      labelledField('Task', 'task', draft.task, true, function (v) {
        draft.task = v;
      }),
    );
    el.editor.appendChild(
      labelledField('Objective', 'objective', draft.objective, true, function (v) {
        draft.objective = v;
      }),
    );

    el.editor.appendChild(stringList('Context', 'context', draft.context, true));
    el.editor.appendChild(sectionsEditor());

    const format = document.createElement('div');
    format.className = 'group';
    const formatHead = document.createElement('div');
    formatHead.className = 'group-head';
    const formatLabel = document.createElement('span');
    formatLabel.className = 'group-label';
    formatLabel.textContent = 'Output format';
    formatHead.appendChild(formatLabel);
    format.appendChild(formatHead);
    format.appendChild(
      labelledField(
        'Medium',
        'outputFormat.medium',
        draft.outputFormat.medium,
        false,
        function (v) {
          draft.outputFormat.medium = v;
        },
      ),
    );
    format.appendChild(
      stringList('Structure', 'outputFormat.structure', draft.outputFormat.structure, true),
    );
    format.appendChild(
      labelledField('Tone', 'outputFormat.tone', draft.outputFormat.tone, false, function (v) {
        draft.outputFormat.tone = v;
      }),
    );
    el.editor.appendChild(format);

    el.editor.appendChild(stringList('Constraints', 'constraints', draft.constraints, true));
    el.editor.appendChild(notesEditor());
  }

  function applyEditorOpen() {
    el.editor.hidden = !editorOpen;
    el.editorToggle.setAttribute('aria-expanded', editorOpen ? 'true' : 'false');
    el.editorToggle.textContent = editorOpen ? 'Hide specification' : 'Edit specification';
    el.editorHint.hidden = !editorOpen;
    // Two columns only while editing, and only where there is room — the media
    // query decides the second half. A closed editor beside the prompt would leave
    // an empty column holding one link.
    if (editorOpen) {
      el.panes.classList.add('editing');
    } else {
      el.panes.classList.remove('editing');
    }
  }

  /** Mark the field the host named, and say why (FR-006). */
  function showEditError(message, field) {
    clearEditError();
    const error = document.getElementById('editorError');
    if (error) {
      error.textContent = message;
      error.hidden = false;
    }
    if (!field) return;

    const control = el.editor.querySelector('[data-field="' + field + '"]');
    if (control) {
      control.classList.add('invalid');
      control.setAttribute('aria-invalid', 'true');
      return;
    }
    // Collection-level failures — an emptied section list, a section left with no
    // directives — name the collection rather than one input.
    const wrap = el.editor.querySelector('[data-field-wrap="' + field + '"]');
    if (wrap) wrap.classList.add('invalid');
  }

  function clearEditError() {
    const error = document.getElementById('editorError');
    if (error) {
      error.hidden = true;
      error.textContent = '';
    }
    Array.prototype.forEach.call(el.editor.querySelectorAll('.invalid'), function (node) {
      node.classList.remove('invalid');
      node.removeAttribute('aria-invalid');
    });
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
  let stages = [];
  let stageIndex = -1;

  /** Lay out the pipeline once, from the list the host sent (FR-021). */
  function buildSteps() {
    el.steps.textContent = '';
    stages.forEach(function (stage) {
      const item = document.createElement('li');
      item.className = 'step';
      item.setAttribute('data-stage', stage.id);
      const dot = document.createElement('span');
      dot.className = 'step-dot';
      item.appendChild(dot);
      const label = document.createElement('span');
      label.className = 'step-label';
      label.textContent = stage.label;
      item.appendChild(label);
      el.steps.appendChild(item);
    });
  }

  /**
   * Mark position in the pipeline.
   *
   * The rail fills to the active phase rather than interpolating within it: the
   * host does not know how far through the model call it is, and pretending
   * otherwise would make a genuine stall look like progress
   * (contracts/panel-protocol.contract.md § 6).
   */
  function markStage(id) {
    stageIndex = stages.findIndex(function (s) {
      return s.id === id;
    });

    Array.prototype.forEach.call(el.steps.children, function (node, i) {
      node.classList.toggle('done', i < stageIndex);
      node.classList.toggle('active', i === stageIndex);
    });

    const active = stages[stageIndex];
    el.progressPhase.textContent = active ? active.label : 'Compiling';
    const pct = stages.length > 1 ? (stageIndex / (stages.length - 1)) * 100 : 0;
    el.progressFill.style.width = Math.max(4, pct) + '%';
  }

  /**
   * Elapsed seconds, alongside the phase.
   *
   * The phase matters more than the counter. The local CLI backend has a measured
   * median of 43s, and a bare "Compiling… 31s" is indistinguishable from wedged —
   * which is the failure the timeout exists for.
   */
  function setBusy(busy) {
    el.compile.disabled = busy;
    el.cancel.hidden = !busy;
    el.savePrompt.disabled = busy || libraryBusy || !libraryWritable;
    el.savePromptAs.disabled = busy || libraryBusy || !libraryWritable;
    buildLibrary();

    if (ticker !== null) {
      clearInterval(ticker);
      ticker = null;
    }

    if (!busy) {
      el.compile.textContent = 'Compile';
      // The panel keeps the last phase on screen after a failure, so a stall stays
      // attributable without opening the log (FR-020). It is cleared when the next
      // compile starts, not when this one ends.
      return;
    }

    el.compile.textContent = 'Compiling…';
    stageIndex = -1;
    el.progressFill.style.width = '4%';
    el.progressPhase.textContent = 'Starting';
    el.progressTime.textContent = '0s';
    Array.prototype.forEach.call(el.steps.children, function (node) {
      node.classList.remove('done', 'active');
    });
    el.progress.hidden = false;
    reveal(el.progress);

    const started = Date.now();
    ticker = setInterval(function () {
      el.progressTime.textContent = Math.floor((Date.now() - started) / 1000) + 's';
    }, 1000);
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
      editorOpen: editorOpen,
      libraryOpen: libraryOpen,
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

  el.savePrompt.addEventListener('click', function () {
    vscode.postMessage({ type: 'savePrompt' });
  });

  el.savePromptAs.addEventListener('click', function () {
    vscode.postMessage({ type: 'savePromptAs' });
  });

  el.libraryToggle.addEventListener('click', function () {
    libraryOpen = !libraryOpen;
    buildLibrary();
    persist();
  });

  el.viewToggle.addEventListener('click', function () {
    view = view === 'source' ? 'rendered' : 'source';
    applyView();
    persist();
    vscode.postMessage({ type: 'setView', view: view });
  });

  el.editorToggle.addEventListener('click', function () {
    editorOpen = !editorOpen;
    applyEditorOpen();
    persist();
  });

  el.viewContext.addEventListener('click', function () {
    vscode.postMessage({ type: 'viewContext' });
  });

  el.attachSelection.addEventListener('click', function () {
    vscode.postMessage({ type: 'attachSelection' });
  });

  el.attachFile.addEventListener('click', function () {
    vscode.postMessage({ type: 'attachCurrentFile' });
  });

  el.attachFiles.addEventListener('click', function () {
    vscode.postMessage({ type: 'attachFiles' });
  });

  el.attachGit.addEventListener('click', function () {
    vscode.postMessage({ type: 'attachGitDiff' });
  });

  el.attachDiagnostics.addEventListener('click', function () {
    vscode.postMessage({ type: 'attachDiagnostics' });
  });

  el.workflow.addEventListener('change', function () {
    if (el.workflow.value) {
      if (intentTimer !== null) {
        clearTimeout(intentTimer);
        intentTimer = null;
      }
      vscode.postMessage({ type: 'intentChanged', intent: el.intent.value });
      vscode.postMessage({ type: 'applyRecipe', id: el.workflow.value });
    }
    el.workflow.value = '';
  });

  el.inspectRequest.addEventListener('click', function () {
    vscode.postMessage({ type: 'inspectRequest' });
  });

  el.closeInspection.addEventListener('click', function () {
    el.inspectionContent.textContent = '';
    el.inspection.hidden = true;
  });

  el.chooseBackend.addEventListener('click', function () {
    vscode.postMessage({ type: 'chooseBackend' });
  });

  el.chooseModel.addEventListener('click', function () {
    vscode.postMessage({ type: 'chooseModel' });
  });

  el.openSettings.addEventListener('click', function () {
    vscode.postMessage({ type: 'openSettings' });
  });

  el.example.insertBefore(icon('spark'), el.example.firstChild);

  el.example.addEventListener('click', function () {
    // SC-010: the example must compile unmodified, so this fills the box and runs
    // it rather than leaving the operator to guess whether it is ready.
    el.intent.value = el.example.textContent.trim();
    persist();
    clearMessage();
    vscode.postMessage({ type: 'intentChanged', intent: el.intent.value });
    vscode.postMessage({ type: 'compile' });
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
        recipes = msg.recipes || [];
        stages = msg.stages || [];
        buildSteps();
        el.target.textContent = '';
        presets.forEach(function (p) {
          const option = document.createElement('option');
          option.value = p.id;
          option.textContent = p.label;
          el.target.appendChild(option);
        });
        el.workflow.textContent = '';
        const placeholder = document.createElement('option');
        placeholder.value = '';
        placeholder.textContent = 'Choose a workflow…';
        el.workflow.appendChild(placeholder);
        recipes.forEach(function (recipe) {
          const option = document.createElement('option');
          option.value = recipe.id;
          option.textContent = recipe.label;
          option.title = recipe.description;
          el.workflow.appendChild(option);
        });
        el.target.value = saved.targetId || msg.selectedTargetId;
        el.grounding.checked =
          typeof saved.grounding === 'boolean' ? saved.grounding : msg.grounding;
        el.intent.value = msg.intent || saved.intent || '';
        view = saved.view === 'source' ? 'source' : msg.view || 'rendered';
        updateBlurb();
        applyView();
        applyEditorOpen();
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

      case 'setTarget':
        el.target.value = msg.targetId;
        updateBlurb();
        persist();
        break;

      case 'library':
        libraryEntries = msg.entries || [];
        loadedPromptId = msg.loadedPromptId;
    libraryWritable = msg.writable !== false;
        libraryBusy = msg.busy === true;
        el.savePrompt.disabled = el.compile.disabled || !libraryWritable || libraryBusy;
        el.savePromptAs.disabled = el.compile.disabled || !libraryWritable || libraryBusy;
        buildLibrary();
        if ((msg.warnings || []).length > 0) {
          showMessage(msg.warnings.join('\n'), 'info', false, false);
        }
        break;

      case 'libraryNotice':
        showMessage(msg.message, msg.error ? 'error' : 'info', false, false);
        break;

      case 'attachments':
        attachmentEntries = msg.entries || [];
        buildAttachments();
        break;

      case 'attachmentNotice':
        showMessage(msg.message, msg.error ? 'error' : 'info', false, false);
        break;

      case 'requestInspection':
        el.inspectionContent.textContent = msg.content;
        el.inspection.hidden = false;
        el.inspection.scrollIntoView({ behavior: 'smooth', block: 'start' });
        break;

      case 'requestRecipe':
        if (intentTimer !== null) {
          clearTimeout(intentTimer);
          intentTimer = null;
        }
        vscode.postMessage({ type: 'intentChanged', intent: el.intent.value });
        vscode.postMessage({ type: 'applyRecipe', id: msg.id });
        break;

      case 'recipeApplied':
        el.workflowHint.textContent = msg.suggestedAttachments.length
          ? 'Works best with: ' + msg.suggestedAttachments.join(', ') + '.'
          : '';
        break;

      case 'compiling':
        setBusy(true);
        clearMessage();
        break;

      case 'backend':
        showBackend(msg.backend);
        break;

      case 'stage':
        markStage(msg.stage);
        break;

      case 'result':
        setBusy(false);
        el.progress.hidden = true;
        showResult(msg);
        // A fresh compile, or a replay after the webview reloaded. Either way the
        // host's specification is authoritative and the draft is replaced.
        draft = clone(msg.spec);
        buildEditor();
        applyEditorOpen();
        break;

      case 'rerendered':
        // A free re-render or a valid edit. Busy state is untouched, deliberately:
        // this must never look like a request went out, because none did. The draft
        // is *not* replaced — it is already the source of this change, and echoing
        // it back would fight the operator's caret.
        showResult(msg);
        clearEditError();
        break;

      case 'stale':
        showStale(msg.detail);
        // The prompt visibly recedes, so it reads as out of date before a word of
        // the callout is read.
        el.promptPane.classList.add('is-stale');
        break;

      case 'staleCleared':
        el.stale.hidden = true;
        el.stale.textContent = '';
        el.promptPane.classList.remove('is-stale');
        break;

      case 'view':
        view = msg.view;
        applyView();
        break;

      case 'editRejected':
        // Inline, against the offending field — not in the compile-error banner,
        // which is for failures that came from a backend.
        if (!editorOpen) {
          editorOpen = true;
          applyEditorOpen();
          persist();
        }
        showEditError(msg.message, msg.field);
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
