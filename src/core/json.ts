/**
 * Fence-tolerant JSON extraction.
 *
 * Only needed for backends without constrained decoding (currently `vscode.lm`),
 * which routinely wrap JSON in markdown fences or surround it with commentary.
 * Kept in the core rather than in that provider so the behaviour is identical
 * everywhere and testable without an editor host.
 */

import { CompileError } from './providers/types.js';

/**
 * Scan for a balanced JSON object starting at the first `{`, respecting string
 * literals and escapes so that braces inside strings do not terminate the scan.
 *
 * Returns the substring, or undefined when no balanced object exists.
 */
function firstBalancedObject(text: string): string | undefined {
  const start = text.indexOf('{');
  if (start === -1) {
    return undefined;
  }

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < text.length; i++) {
    const ch = text[i];

    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\') {
      // Only meaningful inside a string, but harmless outside one.
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) {
      continue;
    }
    if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return text.slice(start, i + 1);
      }
    }
  }

  // Unbalanced: the object was truncated mid-emit.
  return undefined;
}

/**
 * Strip a surrounding markdown code fence, if present.
 * Handles ```json, ```JSON, and a bare ``` fence.
 */
function stripFence(text: string): string {
  const fence = /^\s*```[a-zA-Z]*\s*\n([\s\S]*?)\n?\s*```\s*$/;
  const match = fence.exec(text);
  return match?.[1] ?? text;
}

/**
 * Extract and parse a JSON object from raw model output.
 *
 * Tolerates: bare JSON, fenced JSON, and JSON surrounded by prose.
 * Rejects: truncated JSON and output containing no object at all.
 *
 * @throws {CompileError} kind `malformed-output`.
 */
export function extractJson(raw: string): unknown {
  const text = stripFence(raw.trim());

  // Fast path: the whole payload is already JSON.
  try {
    return JSON.parse(text);
  } catch {
    // Fall through to the balanced-brace scan.
  }

  const candidate = firstBalancedObject(text);
  if (candidate === undefined) {
    const hint = text.includes('{')
      ? 'the JSON object appears truncated'
      : 'the response contained no JSON object';
    throw new CompileError(
      'malformed-output',
      `Could not read a prompt specification from the model response: ${hint}.`,
    );
  }

  try {
    return JSON.parse(candidate);
  } catch (cause) {
    throw new CompileError(
      'malformed-output',
      'Could not read a prompt specification from the model response: the JSON object is invalid.',
      { cause },
    );
  }
}
