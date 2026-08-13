export { buildCompletionRequest, compilePrompt } from './compile.js';
export { renderPrompt, renderPromptParts } from './render.js';
export { parsePromptSpec, PROMPT_SPEC_JSON_SCHEMA } from './schema.js';
export { TARGET_PRESETS, resolvePreset, findPreset } from './target.js';
export { CLI_PRESETS, resolveCliPreset } from './providers/cliPresets.js';
export { LocalCliProvider } from './providers/localCli.js';
export { resolveTool, resolveFirstAvailable } from './cliResolve.js';
export { parsePromptLibrary, emptyPromptLibrary } from './promptLibrary.js';
export { createAttachment, createAttachmentBatch, attachmentSummary } from './contextAttachments.js';
export { summarizeRepository } from './repoSummary.js';
export {
  createHostRequest,
  finalizeHostResponse,
  parseBoundedJson,
  parseHostResponse,
} from './hostProtocol.js';
export type { HostRequest, HostResponse, FinalizedHostResult } from './hostProtocol.js';
export type { PromptSpec } from './schema.js';
export type { CompileInput, CompileOutput } from './compile.js';
export type { LlmProvider, CompletionRequest, CompletionResult } from './providers/types.js';
export type { Target, TargetPreset } from './target.js';
export type { RepoContext } from './repo.js';
export type { ContextAttachment, AttachmentSummary } from './contextAttachments.js';
export type { PromptLibrary, SavedPrompt } from './promptLibrary.js';
