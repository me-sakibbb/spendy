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
rule-based `ruleInsight` by default; with cloud AI on, `POST /api/ai/insight` uses Gemini primary
(user's saved `user_ai_settings.gemini_api_key` or `GEMINI_API_KEY`, default `gemini-2.5-flash`)
with Groq fallback (`GROQ_API_KEY`, `qwen/qwen3.8-27b` / `llama-3.3-70b-versatile`). It builds a
rich prompt from 6-month aggregates, daily spending pace/projections, categories & subcategories,
budgets & unbudgeted top categories, frequent spending patterns, fees, net worth trend, open
loans summary, and top transactions' notes, cached per month in `report_insights` by
`context_hash`. Auto-generates at most once per Dhaka day, with a manual Refresh button (`force: true`)
and 20 insights per user per day (`use_ai_quota`).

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

As built: cash flow chart with selectable 6M/12M range, range totals strip (Total in, Total out, Total net, savings rate), and average net/month, read from `monthly_totals`.

### Extended Reports (Pulse, Daily Bar Chart, Calendar & Net Worth) · Done

As built:

- **Spending pace (`pulse-card.tsx`):** daily average spend with comparison delta, projected month-end spend (with over-budget warning when pace exceeds the overall budget), peak day, and no-spend day count.
- **Daily spending bar chart (`daily-bar-chart.tsx`):** dashboard-style vertical bar chart with a `Week | Month` toggle, week stepper, dotted daily budget/average reference line, and tap-to-inspect day details.
- **Spending calendar (`daily-heatmap.tsx`, F40):** calendar grid shaded by daily spend intensity from `daily_totals`, tap-to-inspect day details (synced with the bar chart), busiest weekday, and peak day.
- **Net worth over time (`net-worth-chart.tsx`, F40):** daily-interval area/line chart (`30D | 90D | 6M`) plotted strictly from recorded `net_worth_snapshots` (hidden until 2+ daily snapshots exist), logged daily by `pg_cron` (23:55 Dhaka) and refreshed for today when viewing Reports.

## Data

- [4.8 Aggregates](../system-design.md#48-aggregates-for-fast-reads): reports read
  `monthly_totals` / `daily_totals`, never scan the ledger.
- [4.7](../system-design.md#47-smart-features): `ai_usage`, `report_insights`; RPC
  `use_ai_quota`. Pipeline: [9. AI pipeline](../system-design.md#9-ai-pipeline) step 5.
- Env (server only): `GEMINI_API_KEY`, `GEMINI_MODEL`.

## Code

| Where                                           | What                                                                            |
| ----------------------------------------------- | ------------------------------------------------------------------------------- |
| `packages/core/src/reports.ts`                  | Totals, comparisons, pulse, heatmap, net worth snapshots, insight               |
| `packages/app/src/features/reports/`            | Summary hero, pulse, daily bar chart, calendar, breakdown, cash flow, net worth |
| `supabase/migrations/*_net_worth_snapshots.sql` | Daily `net_worth_snapshots` table, RPC, and 23:55 Dhaka cron                    |
| `apps/web/src/app/api/ai/insight/route.ts`      | Insight route handler (Gemini)                                                  |
| `supabase/migrations/*_reports_insights.sql`    | AI usage limits, insight cache                                                  |

Routes: `/budgets?view=reports`; drill-down goes to `/activity` with filters set.

## Decisions

- 2026-11-03: The current month compares with the same days of last month.
- 2026-11-03: AI insight is cached per month; month in progress refreshes at most per 6 h.
- 2026-11-03: AI insight context includes aggregates, budgets and top transactions' notes.
- 2026-11-03: With no income logged, the summary shows "Spent", not "Overspent".
- 2026-11-04: Reports live in the Budgets tab (`?view=reports`); F25 is the Budgets view.

## Open questions

- None open. Extended reports are F40 ([11-v1.1.md](11-v1.1.md)).
