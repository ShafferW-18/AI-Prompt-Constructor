# Research: Native Agent Skills

- Claude Code uses `.claude/skills/promptc/SKILL.md`.
- Codex uses `.agents/skills/promptc/SKILL.md`.
- OpenCode discovers `.opencode/skills/promptc/SKILL.md`; commands use `.opencode/commands/promptc.md`.
- Global roots: `~/.claude/skills`, `~/.agents/skills`, and `~/.config/opencode/{skills,commands}`.
- Integrations are explicit-only and use the current host model between request and finalize.
