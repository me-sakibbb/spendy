# 7. Reports (MVP set)

Release: `MVP` · Status: Done

Where the month went, and whether the budget held (Core 5 #5). Reports live in the Budgets tab
behind a `Budgets | Reports` switch (`/budgets?view=reports`).

## Features

### F23. Monthly summary `MVP` ⭐ · Done

Spec:

- Income, spending, savings, savings rate
- Comparison to previous month
- Short insight text (cloud AI optional)

As built: summary hero with income, spending, savings and rate. The current month compares with the
same days of last month. With no income logged it shows "Spent", not "Overspent". Insight: a
rule-based `ruleInsight` by default; with cloud AI on, `POST /api/ai/insight` (Gemini) builds the
prompt from aggregates, budgets and top transactions' notes, cached per month in
`report_insights` by `context_hash`. Month in progress refreshes at most every 6 h; 20 insights per
user per day (`use_ai_quota`).

### F24. Category breakdown `MVP` ⭐ · Done

Spec:

- Chart plus ranked list, with drill-down to transactions

As built: donut chart plus ranked list, expense/income switch, expandable subcategories, "show
all". Tapping a category opens Activity filtered to that category and kind for the month.

### F25. Budget vs actual `MVP` ⭐ · Done

Spec:

- Per category and overall, with progress bars and overspend highlights
- This is the most important report for stopping overspending

As built: this is the Budgets view itself ([06-budgets.md](06-budgets.md)): ring tiles per
category, overall hero, overspend highlights.

### F26. Cash flow `MVP` ⭐ · Done

Spec:

- Income vs expense over time

As built: cash flow chart with selectable range, read from `monthly_totals`.

## Data

- [4.8 Aggregates](../system-design.md#48-aggregates-for-fast-reads): reports read
  `monthly_totals` / `daily_totals`, never scan the ledger.
- [4.7](../system-design.md#47-smart-features): `ai_usage`, `report_insights`; RPC
  `use_ai_quota`. Pipeline: [9. AI pipeline](../system-design.md#9-ai-pipeline) step 5.
- Env (server only): `GEMINI_API_KEY`, `GEMINI_MODEL`.

## Code

| Where                                        | What                                      |
| -------------------------------------------- | ----------------------------------------- |
| `packages/core/src/reports.ts`               | Totals, comparisons, insight input/prompt |
| `packages/app/src/features/reports/`         | Summary hero, breakdown, cash flow, hooks |
| `apps/web/src/app/api/ai/insight/route.ts`   | Insight route handler (Gemini)            |
| `supabase/migrations/*_reports_insights.sql` | AI usage limits, insight cache            |

Routes: `/budgets?view=reports`; drill-down goes to `/activity` with filters set.

## Decisions

- 2026-11-03: The current month compares with the same days of last month.
- 2026-11-03: AI insight is cached per month; month in progress refreshes at most per 6 h.
- 2026-11-03: AI insight context includes aggregates, budgets and top transactions' notes.
- 2026-11-03: With no income logged, the summary shows "Spent", not "Overspent".
- 2026-11-04: Reports live in the Budgets tab (`?view=reports`); F25 is the Budgets view.

## Open questions

- None open. Extended reports are F40 ([11-v1.1.md](11-v1.1.md)).
