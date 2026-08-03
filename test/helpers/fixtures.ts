import type { PromptSpec } from '../../src/core/schema.js';
import type { RepoContext } from '../../src/core/repo.js';

export function validSpec(overrides: Partial<PromptSpec> = {}): PromptSpec {
  return {
    title: 'Codebase Explanation',
    role: 'You are a Lead Software Architect.',
    task: 'Audit the repository and produce a technical overview.',
    objective:
      'A new team member needs to understand what this project is and how it fits together.',
    context: ['The project is a TypeScript VS Code extension.'],
    sections: [
      {
        heading: 'Executive Summary',
        directives: ['State the primary purpose.', 'Name the problem it solves.'],
      },
      {
        heading: 'Architectural Overview',
        directives: ['Describe how the modules interact.'],
      },
    ],
    outputFormat: {
      medium: 'Markdown report',
      structure: ['Use headers per section.', 'Bold key terms.'],
      tone: 'Professional and objective.',
    },
    constraints: ['Do not modify any files.'],
    notes: [
      { label: 'Narrowing scope', body: 'Add a path to focus the audit on one directory.' },
    ],
    ...overrides,
  };
}

export function validSpecJson(overrides: Partial<PromptSpec> = {}): string {
  return JSON.stringify(validSpec(overrides));
}

/**
 * A specification whose field values are deliberately hostile to a markdown
 * display, used by `display.test.ts`.
 *
 * The point is FR-017. A compiled prompt is model output, so a field can contain
 * anything — and the anthropic dialect legitimately emits `<context>` tags that
 * must survive as literal text. Asserting that against a hand-written string
 * would prove the assertion; asserting it against a spec that flows through the
 * real renderer proves the pipeline.
 *
 * Each value below is here for a reason:
 *  - `<b>markup</b>`      would render as bold if anything parsed it as HTML
 *  - `<context>`          the dialect's own delimiter, appearing inside a value
 *  - a literal `---`      must not be mistaken for the operator-notes separator
 *  - a backtick span      the one inline construct the model adds that we do not
 *  - a leading `#`        a value that looks like a heading to a line parser
 */
export function displaySpec(overrides: Partial<PromptSpec> = {}): PromptSpec {
  return validSpec({
    title: 'Display Torture Test',
    role: '# You are a <b>Staff Engineer</b>.',
    task: 'Handle a value containing <context> without treating it as markup.',
    objective: 'Prove that displayed text cannot become markup.',
    context: [
      'A directive may contain <img src="http://example.invalid/x.png">.',
      'A separator like --- may appear mid-value.',
    ],
    sections: [
      {
        heading: 'Literal <tags> in a heading',
        directives: [
          'Read `src/core/display.ts` and keep the code span intact.',
          '---',
          '**Already bold** text should not double up.',
        ],
      },
      {
        heading: 'Second Section',
        directives: ['1. A value that begins like a numbered item.'],
      },
    ],
    outputFormat: {
      medium: 'Markdown report with <angle brackets>',
      structure: ['Item containing a `code span`.', 'Item with **strong** text.'],
      tone: '',
    },
    constraints: ['Do not emit <script>alert(1)</script>.'],
    notes: [
      { label: 'Notes with <markup>', body: 'Body containing --- and `code`.' },
    ],
    ...overrides,
  });
}

export function repoContext(overrides: Partial<RepoContext> = {}): RepoContext {
  return {
    rootName: 'ai-prompt-constructor',
    languages: [{ name: 'TypeScript', fileCount: 12 }],
    topLevelDirs: ['src', 'test', 'media'],
    notableFiles: ['package.json', 'README.md'],
    entryPointGuesses: ['src/extension/extension.ts'],
    totalFilesScanned: 42,
    truncated: false,
    ...overrides,
  };
}
