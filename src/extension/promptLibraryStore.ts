import * as vscode from 'vscode';
import {
  createSavedPrompt,
  deleteSavedPrompt,
  parsePromptLibrary,
  putSavedPrompt,
  renameSavedPrompt,
  updateSavedPrompt,
} from '../core/promptLibrary.js';
import type {
  LibraryReadResult,
  PromptLibrary,
  SavedPromptContent,
} from '../core/promptLibrary.js';

const STORAGE_KEY = 'promptConstructor.promptLibrary';

export class PromptLibraryStore {
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly state: vscode.Memento) {}

  read(): LibraryReadResult {
    return parsePromptLibrary(this.state.get<unknown>(STORAGE_KEY));
  }

  saveNew(content: SavedPromptContent): Promise<{ library: PromptLibrary; id: string }> {
    const id = crypto.randomUUID();
    return this.mutate((library, now) => {
      const entry = createSavedPrompt(content, { id, now });
      return putSavedPrompt(library, entry);
    }).then((library) => ({ library, id }));
  }

  update(id: string, content: Omit<SavedPromptContent, 'name'>): Promise<PromptLibrary> {
    return this.mutate((library, now) => updateSavedPrompt(library, id, content, now));
  }

  rename(id: string, name: string): Promise<PromptLibrary> {
    return this.mutate((library, now) => renameSavedPrompt(library, id, name, now));
  }

  delete(id: string): Promise<PromptLibrary> {
    return this.mutate((library) => deleteSavedPrompt(library, id));
  }

  private mutate(change: (library: PromptLibrary, now: string) => PromptLibrary): Promise<PromptLibrary> {
    let result: PromptLibrary | undefined;
    const operation = this.queue.then(async () => {
      const current = this.read();
      if (!current.writable) {
        throw new Error(current.warnings[0] ?? 'Saved prompts cannot be modified by this extension version.');
      }
      result = change(current.library, new Date().toISOString());
      await this.state.update(STORAGE_KEY, result);
    });
    this.queue = operation.catch(() => undefined);
    return operation.then(() => result!);
  }
}
