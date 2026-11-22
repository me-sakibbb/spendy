@AGENTS.md

## Claude Code notes

- `AGENTS.md` above is the shared source of truth (Antigravity reads it too). Put new rules there, not here; keep this file for Claude Code-only notes.
- Skills in `.claude/skills/` are copies of `.agents/skills/` made by `pnpm agents:sync`. Edit the `.agents` version, then sync.
- For a new feature, use plan mode or `/implement-feature <section or F-number>`: it starts with clarifying questions (AskUserQuestion cards), which the owner prefers over guesses.
