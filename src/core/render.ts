/**
 * PromptSpec → markdown.
 *
 * Pure and deterministic: the same spec and target always produce byte-identical
 * output, with no clock, randomness, or I/O. That property is what allows a
 * dialect change to re-render without another model call, and it is asserted in
 * `test/render.test.ts`.
 */

import { dialectProfile } from './target.js';
import type { Target } from './target.js';
import type { PromptSpec } from './schema.js';

function bullets(items: readonly string[]): string {
  return items.map((i) => `- ${i}`).join('\n');
}

function numbered(items: readonly string[]): string {
  return items.map((item, i) => `${i + 1}. ${item}`).join('\n');
}

/**
 * Operator-facing notes, rendered after a hard separator so it is unmistakable
 * that they are not part of the prompt to paste (FR-003).
 */
function renderNotes(spec: PromptSpec): string[] {
  if (spec.notes.length === 0) {
    return [];
  }
  const body = spec.notes.map((n) => `**${n.label}** — ${n.body}`).join('\n\n');
  return [
    '---',
    `## Notes for you (not part of the prompt above)\n\n${body}`,
  ];
}

/**
 * XML-delimited context blocks and role framing. Suits Claude models, which
 * handle tag-delimited given material cleanly.
 *
 * Returns the body parts only. Notes are appended by `renderPromptParts` so the
 * boundary between prompt and operator notes is structural — see the note on
 * `RenderedParts`.
 */
function anthropicBody(spec: PromptSpec): string[] {
  const parts: string[] = [spec.role, `**Task:** ${spec.task}`, `**Objective:** ${spec.objective}`];

  if (spec.context.length > 0) {
    parts.push(`<context>\n${bullets(spec.context)}\n</context>`);
  }

  const sections = spec.sections
    .map((s, i) => `### ${i + 1}. ${s.heading}\n\n${bullets(s.directives)}`)
    .join('\n\n');
  parts.push(`## Cover the following\n\n${sections}`);

  const of: string[] = [`- **Medium:** ${spec.outputFormat.medium}`];
  if (spec.outputFormat.structure.length > 0) {
    of.push(...spec.outputFormat.structure.map((s) => `- ${s}`));
  }
  if (spec.outputFormat.tone.trim() !== '') {
    of.push(`- **Tone:** ${spec.outputFormat.tone}`);
  }
  parts.push(`## Output format\n\n${of.join('\n')}`);

  if (spec.constraints.length > 0) {
    parts.push(`## Constraints\n\n${bullets(spec.constraints)}`);
  }

  return parts;
}

/**
 * Explicit markdown headers and numbered steps. Suits GPT- and Gemini-family
 * models, which follow enumerated structure more literally than prose.
 *
 * Body parts only, as above.
 */
function markdownDialectBody(spec: PromptSpec): string[] {
  const parts: string[] = [
    `# Role\n\n${spec.role}`,
    `# Task\n\n${spec.task}`,
    `# Objective\n\n${spec.objective}`,
  ];

  if (spec.context.length > 0) {
    parts.push(`# Context\n\n${bullets(spec.context)}`);
  }

  const sections = spec.sections
    .map((s, i) => `## Step ${i + 1} — ${s.heading}\n\n${bullets(s.directives)}`)
    .join('\n\n');
  parts.push(`# Steps\n\n${sections}`);

  const of: string[] = [`Produce: ${spec.outputFormat.medium}`];
  if (spec.outputFormat.structure.length > 0) {
    of.push('', numbered(spec.outputFormat.structure));
  }
  if (spec.outputFormat.tone.trim() !== '') {
    of.push('', `Tone: ${spec.outputFormat.tone}`);
  }
  parts.push(`# Output format\n\n${of.join('\n')}`);

  if (spec.constraints.length > 0) {
    parts.push(`# Constraints\n\n${bullets(spec.constraints)}`);
  }

  return parts;
}

/**
 * A rendered prompt, split at the operator-notes boundary.
 *
 * Exists so the display layer knows where the prompt stops and the notes begin
 * (FR-018) without inferring it. The alternative was scanning rendered text for
 * the last `---` line, which is inference about our own output and would misfire
 * on a model that wrote a horizontal rule inside a field value.
 */
export interface RenderedParts {
  /** The prompt to paste. */
  body: string;
  /** Operator-facing notes, separator included. Undefined when there are none. */
  notes: string | undefined;
}

/**
 * Render a compiled specification for a target, keeping the parts separate.
 *
 * Branches on dialect only — never on a preset id (Constitution II).
 */
export function renderPromptParts(spec: PromptSpec, target: Target): RenderedParts {
  const style = dialectProfile(target.dialect).sectionStyle;
  const body = style === 'xml' ? anthropicBody(spec) : markdownDialectBody(spec);
  const notes = renderNotes(spec);

  return {
    body: body.join('\n\n'),
    notes: notes.length > 0 ? notes.join('\n\n') : undefined,
  };
}

/**
 * Render a compiled specification for a target.
 *
 * A join over `renderPromptParts`, deliberately: SC-011 requires this function's
 * output to stay byte-identical across feature 003, and defining it as the join
 * makes that true by construction rather than by test. `test/render.test.ts`
 * confirms it rather than establishing it.
 */
export function renderPrompt(spec: PromptSpec, target: Target): string {
  const { body, notes } = renderPromptParts(spec, target);
  return notes === undefined ? body : `${body}\n\n${notes}`;
}
