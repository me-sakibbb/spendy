---
name: verify
description: >-
  Runs Spendy's checks (format, lint, typecheck, tests) from the repo root and fixes failures
  before a task is reported done. Use after any code change and before saying a task is finished.
---

# Verify

Run from the repo root:

```bash
pnpm format
pnpm lint
pnpm typecheck
pnpm test
```

Turborepo runs each across all packages. Run `pnpm build` too when routes, Next.js config or
package exports changed (CI runs it).

## Fixing

- Fix the cause, not the check: no `eslint-disable`, `@ts-ignore`, `any` or skipped tests unless
  the owner agrees.
- New logic in `packages/core` needs unit tests next to it (`<name>.test.ts`, Vitest).
- After a migration, run `pnpm db:types` before `typecheck`.
- If `apps/web/AGENTS.md` appears modified, `next dev` re-wrote it; leave it alone.

## Report

State plainly which commands passed. For anything still failing, paste the relevant output and
say what you tried.
