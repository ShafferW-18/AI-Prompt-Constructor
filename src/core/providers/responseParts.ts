/**
 * Diagnosing a response that arrived but carried no text.
 *
 * ## Why this exists
 *
 * The editor's Language Model API exposes a response two ways: a stream of
 * *parts*, and a `text` convenience view documented as "equivalent to filtering
 * everything except for text parts". A model that answers entirely in non-text
 * parts therefore produces an empty string through `text` while the stream was
 * never empty at all — and the old message for that, "Copilot returned an empty
 * response", named a symptom and gave the reader nothing to act on.
 *
 * Which parts a model emits is not something this extension can enumerate ahead
 * of time: the API's own type lists text, tool-call, and data parts plus
 * `unknown` as an explicit placeholder for kinds that do not exist yet. So the
 * message is built from what actually arrived rather than from a list of cases
 * predicted in advance.
 *
 * Pure and in the core so the wording is testable without an editor host
 * (Principle VI). The adapter names each part it saw; what that means is decided
 * here.
 */

/** One kind of part, and how many of them arrived. */
export interface PartTally {
  kind: string;
  count: number;
}

/**
 * Count part kinds, preserving first-seen order.
 *
 * Order is kept rather than sorted because the sequence is itself diagnostic —
 * "reasoning then nothing" and "nothing then reasoning" are different stories
 * about where the response stopped.
 */
export function tallyParts(kinds: readonly string[]): PartTally[] {
  const tallies: PartTally[] = [];
  for (const kind of kinds) {
    const existing = tallies.find((t) => t.kind === kind);
    if (existing) {
      existing.count += 1;
    } else {
      tallies.push({ kind, count: 1 });
    }
  }
  return tallies;
}

/** e.g. `tool-call ×2, data`. */
export function summarizeParts(kinds: readonly string[]): string {
  return tallyParts(kinds)
    .map((t) => (t.count === 1 ? t.kind : `${t.kind} ×${t.count}`))
    .join(', ');
}

/** One model tried, and what it gave back. */
export interface AttemptReport {
  /** `vendor/family`, so the reader can act on it. */
  model: string;
  /** Part kinds received. Empty means the stream closed without a single part. */
  kinds: string[];
  /** Set when the attempt threw rather than returning nothing. */
  error?: string;
}

/** `copilotcli/claude-sonnet-4.5 (no parts)`. */
function describeAttempt(attempt: AttemptReport): string {
  if (attempt.error !== undefined) return `${attempt.model} (${attempt.error})`;
  const what = attempt.kinds.length === 0 ? 'no parts' : summarizeParts(attempt.kinds);
  return `${attempt.model} (${what})`;
}

/**
 * Explain why no model produced a usable prompt, and say what to do next.
 *
 * Three distinct failures live here, and the actions differ enough that
 * collapsing them is what made the original message useless:
 *
 * - **A provider returned no parts at all.** It accepted the request and
 *   produced nothing. Observed in the field from a model provider registered by
 *   a companion extension: zero parts, no error, no delay. Retrying is pointless
 *   — that provider cannot serve this kind of request — so this must not read as
 *   transient.
 * - **Parts arrived, none of them text.** The model answers in reasoning or
 *   tool-call parts. Also a selection problem, also not transient.
 * - **Several models were tried and all failed.** Each is named with what it
 *   gave back, because which one to avoid is the actionable part.
 *
 * The wording deliberately avoids guessing at a cause it cannot observe. An
 * earlier version of this message asserted the request had been "filtered or
 * dropped before the model answered it", which turned out to be wrong: the
 * provider simply did not answer. Naming what happened beats explaining why.
 */
export function noTextMessage(backendLabel: string, attempts: readonly AttemptReport[]): string {
  if (attempts.length === 0) {
    return `${backendLabel} was asked for a prompt and no model was tried.`;
  }

  const tail =
    'Pin a working one with promptConstructor.copilot.family, or switch backends ' +
    'with promptConstructor.provider. Detect AI CLIs lists every model your editor ' +
    'offers, as vendor/family.';

  if (attempts.length > 1) {
    return (
      `${backendLabel} tried ${attempts.length} models and none returned usable text: ` +
      `${attempts.map(describeAttempt).join('; ')}. ${tail}`
    );
  }

  const only = attempts[0];

  if (only.error !== undefined) {
    return `${backendLabel} failed on ${only.model}: ${only.error} ${tail}`;
  }

  if (only.kinds.length === 0) {
    return (
      `${backendLabel} returned no parts at all — ${only.model} accepted the request ` +
      'and produced nothing, with no error and no delay. That provider cannot serve ' +
      `this request, and asking it again will not change that. ${tail}`
    );
  }

  const total = only.kinds.length;
  return (
    `${backendLabel} sent ${total} response ${total === 1 ? 'part' : 'parts'} but no ` +
    `text (${summarizeParts(only.kinds)}) from ${only.model}. Only text parts can ` +
    'carry a compiled prompt, so there was nothing to read — this model answers with ' +
    `reasoning or tool-call parts rather than plain text. ${tail}`
  );
}
