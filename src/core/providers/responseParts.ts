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

/**
 * Explain a response that yielded no usable text, and say what to do next.
 *
 * Two genuinely different failures, which one message used to conflate:
 *
 * - **Nothing arrived.** The stream closed without a part. The request was most
 *   likely filtered or dropped before the model answered.
 * - **Parts arrived, none of them text.** The model answered in a form this
 *   extension cannot read — most plausibly reasoning or tool-call parts. That is
 *   a model-selection problem rather than a transient one, so "retry" is the
 *   wrong advice and "pin a different model" is the right one.
 *
 * Telling them apart matters because the actions differ: a reader who retries a
 * model that will never emit text simply waits twice.
 */
export function emptyResponseMessage(backendLabel: string, kinds: readonly string[]): string {
  if (kinds.length === 0) {
    return (
      `${backendLabel} returned nothing at all — the response stream closed without ` +
      'a single part. The request was most likely filtered or dropped before the ' +
      'model answered it. Retrying, or switching backends, is the fastest way to ' +
      'tell which.'
    );
  }

  const total = kinds.length;
  return (
    `${backendLabel} sent ${total} response ${total === 1 ? 'part' : 'parts'} but no ` +
    `text (${summarizeParts(kinds)}). Only text parts can carry a compiled prompt, ` +
    'so there was nothing to read. This usually means the selected model answers ' +
    'with reasoning or tool-call parts rather than plain text — pin a different one ' +
    'with promptConstructor.copilot.family, or run Detect AI CLIs to see what your ' +
    'editor is offering.'
  );
}
