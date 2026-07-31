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
