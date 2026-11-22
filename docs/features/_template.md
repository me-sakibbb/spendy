# NN. Section name

Release: `MVP` | `v1.1` | `v2` · Status: Not started | Partial | Done

One or two lines on what this section is for and how it serves "what can I still spend today?".

## Features

### Fxx. Feature name `MVP` · Not started

Spec:

- What the user can do (from the product spec; keep it short and testable)

As built: _(filled in when work lands: what exists, where, and how it behaves)_

Missing: _(what the spec asks for that isn't built yet)_

## Data

Tables, RPCs, triggers and jobs, each linked to its section of
[system-design.md](../system-design.md). The design doc is the source of truth; this is the map.

## Code

| Where                                  | What                 |
| -------------------------------------- | -------------------- |
| `packages/core/src/<x>.ts`             | Pure logic + schemas |
| `packages/app/src/features/<feature>/` | Hooks and screens    |
| `supabase/migrations/<file>.sql`       | Schema and RPCs      |

Routes (same path on web and Android):

- `/path`: screen

## Decisions

- YYYY-MM-DD: decision, and why if it isn't obvious

## Open questions

Questions to ask the owner before or during the build. Remove each once answered (and record the
answer under Decisions).
