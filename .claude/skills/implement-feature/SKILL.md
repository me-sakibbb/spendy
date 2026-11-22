---
name: implement-feature
description: >-
  Builds a Spendy feature end to end from its spec in docs/features/. Use when the user asks to
  implement, build or continue a feature, a section ("#8 Loans") or an F-number (F28).
---

# Implement a feature

Argument: a section number/name or F-number(s), e.g. `8`, `loans`, `F28 F29`.

## 1. Load context (read, don't skim)

1. `docs/features/README.md` → find the section file, then read that whole file
   (`docs/features/NN-<name>.md`): spec, status, data, open questions, decisions.
2. The sections of `docs/system-design.md` the feature doc links to (data model, ledger rules,
   jobs). Check `docs/architecture.md` before adding any dependency.
3. Existing code the doc's "Code" list names, plus the closest finished feature as a pattern
   (e.g. `packages/app/src/features/budgets/` for a hooks + screen + sheet feature).

## 2. Ask before building

Ask the owner every unclear product or technical question, in rounds of up to 4 (question cards
in Claude Code, a plain numbered list in Antigravity). Start from the doc's "Open questions".
Never invent requirements. If told "choose the best", pick one, justify it in a line.

Write each answer into the feature doc's "Decisions" list straight away (dated), and into
`docs/system-design.md` (sections 4-9 and the decisions log in 11) when it changes the data model,
ledger rules, jobs or AI pipeline.

## 3. Plan

Short plan in this order, and show it before writing code:

1. Design doc changes (`system-design.md`) if any.
2. Migration (use the `db-migration` skill): tables, RLS, RPCs, triggers.
3. `packages/core`: pure functions + Zod schemas + unit tests.
4. `packages/app/src/data/ledger.ts` interface + `supabase-ledger.ts` implementation.
5. Hooks in `packages/app/src/features/<feature>/hooks.ts` (query keys in `lib/query-keys.ts`).
6. UI: components in `packages/ui` when reusable, screens in `packages/app` (use the `new-screen`
   skill for routes on both apps).

## 4. Build

Follow `AGENTS.md`. Key reminders: bigint minor units, Asia/Dhaka for days/months, RLS on every
table, no fetching or heavy work in components, server-side pagination for long lists, Midnight
Mint tokens only (`docs/design.md`), screens tagged with the F-number in their doc comment.

## 5. Verify

Run the `verify` skill (`pnpm lint && pnpm typecheck && pnpm test`). Fix failures; report any you
could not fix with their output.

## 6. Update the docs

In the feature file:

- Set each F-number's **Status** (`Done`, `Partial`, `Not started`) and refresh the status table
  in `docs/features/README.md`.
- Fill **As built**: data (tables, RPCs), code paths, routes, and what is still missing.
- Clear answered open questions.

Do not commit unless asked.
