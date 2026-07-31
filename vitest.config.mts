import { defineConfig } from 'vitest/config';

// .mts so Vite loads this as ESM. A .ts config is treated as CommonJS here
// (package.json has no "type": "module", because the extension bundle is CJS),
// which makes the ESM `import` above a loader warning.
export default defineConfig({
  test: {
    // Core is pure TypeScript with no DOM and no editor host (Constitution VI).
    environment: 'node',
    include: ['test/**/*.test.ts'],
    // The extension layer needs a real VS Code host, so it is validated
    // manually via specs/001-prompt-compiler/quickstart.md, not here.
    exclude: ['node_modules/**', 'dist/**', 'out/**'],
  },
});
