export type WorkflowRecipeId =
  | 'review-changes'
  | 'debug-problems'
  | 'write-tests'
  | 'explain-code'
  | 'plan-implementation';

export type SuggestedAttachment = 'git-diff' | 'diagnostics' | 'selection' | 'current-file';

export interface WorkflowRecipe {
  id: WorkflowRecipeId;
  label: string;
  description: string;
  intent: string;
  suggestedAttachments: SuggestedAttachment[];
}

export const WORKFLOW_RECIPES: readonly WorkflowRecipe[] = [
  {
    id: 'review-changes', label: 'Review changes', description: 'Find defects and missing tests in a Git diff.',
    intent: 'Review the attached Git diff. Identify correctness defects, regressions, security or performance risks, and missing tests. Prioritize actionable findings with file and line references. Do not spend space summarizing unchanged code.',
    suggestedAttachments: ['git-diff'],
  },
  {
    id: 'debug-problems', label: 'Debug problems', description: 'Diagnose VS Code errors and warnings.',
    intent: 'Diagnose the attached VS Code errors and warnings. Group likely root causes, distinguish primary failures from cascading diagnostics, and propose the smallest verifiable fixes.',
    suggestedAttachments: ['diagnostics'],
  },
  {
    id: 'write-tests', label: 'Write tests', description: 'Design focused tests for attached code.',
    intent: "Design and implement focused tests for the attached code. Cover observable behavior, edge cases, failure paths, and regression risks while matching the repository's existing test conventions.",
    suggestedAttachments: ['selection', 'current-file'],
  },
  {
    id: 'explain-code', label: 'Explain code', description: 'Explain responsibilities, flow, and extension points.',
    intent: 'Explain the attached code to a developer new to this area. Cover its responsibilities, control and data flow, dependencies, invariants, failure modes, and likely extension points.',
    suggestedAttachments: ['selection', 'current-file'],
  },
  {
    id: 'plan-implementation', label: 'Plan implementation', description: 'Produce an ordered implementation plan.',
    intent: 'Plan the requested implementation in this repository. Trace the relevant existing code, identify affected interfaces and files, call out ambiguities and risks, and produce an ordered, testable implementation plan. Do not edit code.',
    suggestedAttachments: ['current-file'],
  },
] as const;

export function findWorkflowRecipe(id: string): WorkflowRecipe | undefined {
  return WORKFLOW_RECIPES.find((recipe) => recipe.id === id);
}
