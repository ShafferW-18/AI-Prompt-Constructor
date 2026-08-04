import { describe, expect, it } from 'vitest';
import { findWorkflowRecipe, WORKFLOW_RECIPES } from '../src/core/workflowRecipes.js';

describe('workflow recipes', () => {
  it('ships five unique, complete declarative recipes', () => {
    expect(WORKFLOW_RECIPES).toHaveLength(5);
    expect(new Set(WORKFLOW_RECIPES.map((recipe) => recipe.id)).size).toBe(5);
    for (const recipe of WORKFLOW_RECIPES) {
      expect(recipe.label.trim()).not.toBe('');
      expect(recipe.intent.length).toBeGreaterThan(60);
      expect(recipe.suggestedAttachments.length).toBeGreaterThan(0);
    }
  });
  it('resolves known IDs and ignores unknown IDs', () => {
    expect(findWorkflowRecipe('review-changes')?.label).toBe('Review changes');
    expect(findWorkflowRecipe('invented')).toBeUndefined();
  });
});
