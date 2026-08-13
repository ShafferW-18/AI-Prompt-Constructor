import { createHash } from 'node:crypto';
import type { AttachmentSummary } from './contextAttachments.js';
import type { CompletionRequest } from './providers/types.js';
import { CompileError } from './providers/types.js';
import { renderPrompt } from './render.js';
import { parsePromptSpec } from './schema.js';
import type { PromptSpec } from './schema.js';
import { findPreset } from './target.js';
import type { TargetPreset } from './target.js';

export const HOST_PROTOCOL_VERSION = 1;
export const HOST_PROTOCOL_MAX_BYTES = 1024 * 1024;
const MAX_STRING = 64_000;
const MAX_ARRAY = 200;

export interface ProtocolContext {
  repositoryIncluded: boolean;
  attachments: AttachmentSummary[];
}

export interface FinalizeState {
  requestId: string;
  targetPresetId: string;
  context: ProtocolContext;
  stateDigest: string;
}

export interface HostRequest {
  schemaVersion: 1;
  kind: 'promptc.host-request';
  requestId: string;
  target: { presetId: string; surface: string; dialect: string };
  completion: Omit<CompletionRequest, 'signal'>;
  context: ProtocolContext;
  finalizeState: FinalizeState;
}

export interface HostResponse {
  schemaVersion: 1;
  kind: 'promptc.host-response';
  state: FinalizeState;
  host: { id: string; label: string; modelId: string };
  spec: PromptSpec;
}

export interface FinalizedHostResult {
  schemaVersion: 1;
  spec: PromptSpec;
  markdown: string;
  target: { presetId: string; surface: string; dialect: string };
  compiler: { providerId: 'host'; providerLabel: string; modelId: string };
  context: ProtocolContext;
}

function object(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(`${field} must be an object`, field);
  return value as Record<string, unknown>;
}

function exact(raw: Record<string, unknown>, allowed: readonly string[], field: string): void {
  const extra = Object.keys(raw).filter((key) => !allowed.includes(key));
  if (extra.length) fail(`unknown field "${field}.${extra[0]}"`, `${field}.${extra[0]}`);
}

function string(value: unknown, field: string, allowEmpty = false): string {
  if (typeof value !== 'string' || (!allowEmpty && value.trim() === '')) fail(`${field} must be a non-empty string`, field);
  if (value.length > MAX_STRING) fail(`${field} exceeds ${MAX_STRING} characters`, field);
  return value;
}

function fail(message: string, field?: string): never {
  throw new CompileError('malformed-output', `Host protocol is invalid: ${message}`, field ? { field } : {});
}

function strictPromptSpec(value: unknown): PromptSpec {
  const raw = object(value, 'spec');
  exact(raw, ['title', 'role', 'task', 'objective', 'context', 'sections', 'outputFormat', 'constraints', 'notes'], 'spec');
  for (const key of ['title', 'role', 'task', 'objective'] as const) string(raw[key], `spec.${key}`);
  for (const key of ['context', 'constraints'] as const) {
    if (!Array.isArray(raw[key]) || raw[key].length > MAX_ARRAY) fail(`spec.${key} must be an array of at most ${MAX_ARRAY} strings`, `spec.${key}`);
    raw[key].forEach((entry, i) => string(entry, `spec.${key}[${i}]`, true));
  }
  if (!Array.isArray(raw.sections) || raw.sections.length > MAX_ARRAY) fail(`spec.sections must be an array of at most ${MAX_ARRAY} entries`, 'spec.sections');
  raw.sections.forEach((entry, i) => {
    const section = object(entry, `spec.sections[${i}]`);
    exact(section, ['heading', 'directives'], `spec.sections[${i}]`);
    string(section.heading, `spec.sections[${i}].heading`);
    if (!Array.isArray(section.directives) || section.directives.length > MAX_ARRAY) fail(`spec.sections[${i}].directives must be an array of at most ${MAX_ARRAY}`, `spec.sections[${i}].directives`);
    section.directives.forEach((directive, j) => string(directive, `spec.sections[${i}].directives[${j}]`, true));
  });
  const output = object(raw.outputFormat, 'spec.outputFormat');
  exact(output, ['medium', 'structure', 'tone'], 'spec.outputFormat');
  string(output.medium, 'spec.outputFormat.medium');
  string(output.tone ?? '', 'spec.outputFormat.tone', true);
  if (!Array.isArray(output.structure) || output.structure.length > MAX_ARRAY) fail(`spec.outputFormat.structure must be an array of at most ${MAX_ARRAY}`, 'spec.outputFormat.structure');
  output.structure.forEach((entry, i) => string(entry, `spec.outputFormat.structure[${i}]`, true));
  if (!Array.isArray(raw.notes) || raw.notes.length > MAX_ARRAY) fail(`spec.notes must be an array of at most ${MAX_ARRAY}`, 'spec.notes');
  raw.notes.forEach((entry, i) => {
    const note = object(entry, `spec.notes[${i}]`);
    exact(note, ['label', 'body'], `spec.notes[${i}]`);
    string(note.label, `spec.notes[${i}].label`);
    string(note.body, `spec.notes[${i}].body`);
  });
  return parsePromptSpec(raw, { subject: 'Host returned an unusable prompt specification' });
}

function parseContext(value: unknown, field: string): ProtocolContext {
  const raw = object(value, field);
  exact(raw, ['repositoryIncluded', 'attachments'], field);
  if (typeof raw.repositoryIncluded !== 'boolean') fail(`${field}.repositoryIncluded must be boolean`, `${field}.repositoryIncluded`);
  if (!Array.isArray(raw.attachments) || raw.attachments.length > MAX_ARRAY) fail(`${field}.attachments must be an array of at most ${MAX_ARRAY}`, `${field}.attachments`);
  const attachments = raw.attachments.map((entry, index) => parseAttachmentSummary(entry, `${field}.attachments[${index}]`));
  return { repositoryIncluded: raw.repositoryIncluded, attachments };
}

function parseAttachmentSummary(value: unknown, field: string): AttachmentSummary {
  const raw = object(value, field);
  const kind = string(raw.kind, `${field}.kind`);
  const common = ['id', 'kind', 'displayPath', 'characterCount', 'utf8ByteCount', 'stale'];
  const byKind: Record<string, string[]> = {
    selection: [...common, 'languageId', 'range'],
    'current-file': [...common, 'languageId', 'range'],
    file: [...common, 'languageId', 'range'],
    'git-diff': [...common, 'repositoryLabel', 'scope', 'headCommit', 'changedFileCount'],
    diagnostics: [...common, 'scope', 'includedCount', 'availableCount', 'omittedCount'],
  };
  const allowed = byKind[kind];
  if (!allowed) fail(`${field}.kind is unsupported`, `${field}.kind`);
  exact(raw, allowed, field);
  string(raw.id, `${field}.id`);
  string(raw.displayPath, `${field}.displayPath`);
  if (!Number.isInteger(raw.characterCount) || (raw.characterCount as number) < 0) fail(`${field}.characterCount must be a non-negative integer`, `${field}.characterCount`);
  if (!Number.isInteger(raw.utf8ByteCount) || (raw.utf8ByteCount as number) < 0) fail(`${field}.utf8ByteCount must be a non-negative integer`, `${field}.utf8ByteCount`);
  if (typeof raw.stale !== 'boolean') fail(`${field}.stale must be boolean`, `${field}.stale`);
  if (kind === 'selection' || kind === 'current-file' || kind === 'file') {
    string(raw.languageId, `${field}.languageId`);
    if (kind === 'selection' && raw.range === undefined) fail(`${field}.range is required for a selection`, `${field}.range`);
    if (raw.range !== undefined) {
      const range = object(raw.range, `${field}.range`);
      exact(range, ['start', 'end'], `${field}.range`);
      for (const end of ['start', 'end']) {
        const position = object(range[end], `${field}.range.${end}`);
        exact(position, ['line', 'character'], `${field}.range.${end}`);
        if (!Number.isInteger(position.line) || (position.line as number) < 0 ||
          !Number.isInteger(position.character) || (position.character as number) < 0) {
          fail(`${field}.range.${end} is invalid`, `${field}.range.${end}`);
        }
      }
      const start = range.start as Record<string, number>;
      const end = range.end as Record<string, number>;
      if (start.line > end.line || (start.line === end.line && start.character > end.character)) {
        fail(`${field}.range ends before it starts`, `${field}.range`);
      }
    }
  } else if (kind === 'git-diff') {
    string(raw.repositoryLabel, `${field}.repositoryLabel`);
    if (raw.scope !== 'staged' && raw.scope !== 'unstaged') fail(`${field}.scope is invalid`, `${field}.scope`);
    if (raw.headCommit !== undefined) string(raw.headCommit, `${field}.headCommit`);
    if (!Number.isInteger(raw.changedFileCount) || (raw.changedFileCount as number) < 1) fail(`${field}.changedFileCount is invalid`, `${field}.changedFileCount`);
  } else {
    if (raw.scope !== 'current-file' && raw.scope !== 'workspace') fail(`${field}.scope is invalid`, `${field}.scope`);
    for (const key of ['includedCount', 'availableCount', 'omittedCount']) {
      if (!Number.isInteger(raw[key]) || (raw[key] as number) < 0) fail(`${field}.${key} is invalid`, `${field}.${key}`);
    }
    if ((raw.includedCount as number) > (raw.availableCount as number) ||
      (raw.availableCount as number) - (raw.includedCount as number) !== raw.omittedCount) {
      fail(`${field} diagnostic counts are inconsistent`, field);
    }
  }
  return raw as unknown as AttachmentSummary;
}

function parseState(value: unknown): FinalizeState {
  const raw = object(value, 'state');
  exact(raw, ['requestId', 'targetPresetId', 'context', 'stateDigest'], 'state');
  const state = {
    requestId: string(raw.requestId, 'state.requestId'),
    targetPresetId: string(raw.targetPresetId, 'state.targetPresetId'),
    context: parseContext(raw.context, 'state.context'),
    stateDigest: string(raw.stateDigest, 'state.stateDigest'),
  };
  if (!/^sha256:[0-9a-f]{64}$/.test(state.requestId)) fail('state.requestId has an invalid digest', 'state.requestId');
  const expected = digest({ requestId: state.requestId, targetPresetId: state.targetPresetId, context: state.context });
  if (state.stateDigest !== expected) fail('state.stateDigest does not match state', 'state.stateDigest');
  return state;
}

export function parseBoundedJson(text: string): unknown {
  if (Buffer.byteLength(text, 'utf8') > HOST_PROTOCOL_MAX_BYTES) {
    fail(`stdin exceeds ${HOST_PROTOCOL_MAX_BYTES} UTF-8 bytes`);
  }
  try { return JSON.parse(text); }
  catch (error) { fail(`stdin is not one JSON value: ${error instanceof Error ? error.message : String(error)}`); }
}

export function createHostRequest(input: {
  preset: TargetPreset;
  completion: Omit<CompletionRequest, 'signal'>;
  context: ProtocolContext;
}): HostRequest {
  if (!input.completion.jsonSchema) fail('completion.jsonSchema is required for a host request', 'completion.jsonSchema');
  const completion = JSON.parse(JSON.stringify(input.completion)) as Omit<CompletionRequest, 'signal'>;
  const requestId = digest({ target: input.preset.target, completion });
  const stateBase = { requestId, targetPresetId: input.preset.id, context: input.context };
  const finalizeState: FinalizeState = { ...stateBase, stateDigest: digest(stateBase) };
  return {
    schemaVersion: 1,
    kind: 'promptc.host-request',
    requestId,
    target: { presetId: input.preset.id, ...input.preset.target },
    completion,
    context: input.context,
    finalizeState,
  };
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (typeof value === 'object' && value !== null) {
    const raw = value as Record<string, unknown>;
    return `{${Object.keys(raw).sort().map((key) => `${JSON.stringify(key)}:${canonical(raw[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function digest(value: unknown): string {
  return `sha256:${createHash('sha256').update(canonical(value)).digest('hex')}`;
}

export function parseHostResponse(value: unknown): HostResponse {
  const raw = object(value, 'response');
  exact(raw, ['schemaVersion', 'kind', 'state', 'host', 'spec'], 'response');
  if (raw.schemaVersion !== HOST_PROTOCOL_VERSION) fail('response.schemaVersion must be 1', 'response.schemaVersion');
  if (raw.kind !== 'promptc.host-response') fail('response.kind must be "promptc.host-response"', 'response.kind');
  const hostRaw = object(raw.host, 'host');
  exact(hostRaw, ['id', 'label', 'modelId'], 'host');
  const state = parseState(raw.state);
  if (!findPreset(state.targetPresetId)) fail(`unknown target preset "${state.targetPresetId}"`, 'state.targetPresetId');
  return {
    schemaVersion: 1,
    kind: 'promptc.host-response',
    state,
    host: {
      id: string(hostRaw.id, 'host.id'),
      label: string(hostRaw.label, 'host.label'),
      modelId: string(hostRaw.modelId, 'host.modelId'),
    },
    spec: strictPromptSpec(raw.spec),
  };
}

export function finalizeHostResponse(response: HostResponse): FinalizedHostResult {
  const preset = findPreset(response.state.targetPresetId)!;
  return {
    schemaVersion: 1,
    spec: response.spec,
    markdown: renderPrompt(response.spec, preset.target),
    target: { presetId: preset.id, ...preset.target },
    compiler: { providerId: 'host', providerLabel: response.host.label, modelId: response.host.modelId },
    context: response.state.context,
  };
}
