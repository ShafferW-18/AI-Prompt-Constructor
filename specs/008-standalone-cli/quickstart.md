# Quickstart: Standalone CLI

```bash
npm run check
npm run build
promptc targets
promptc providers
promptc inspect "review this repository" --root . --attach package.json
promptc validate test/fixtures/prompt-spec.json
```

Compile through an authenticated local tool:

```bash
promptc compile "review these changes" --root . --git-diff staged
```

Confirm stdout contains only the selected result format, stderr names the root/provider, Ctrl+C returns 130, and the VSIX still packages successfully.
