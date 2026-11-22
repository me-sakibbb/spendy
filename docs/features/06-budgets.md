# 6. Budgets

Release: `MVP` · Status: Partial (F18, F19, F21, F22 done; F20 alerts queued but not delivered)

Monthly limits and the daily safe-to-spend number the whole app is built around (Core 5 #4).

## Features

### F18. Monthly budgets `MVP` · Done

Spec:

- Budget per category plus an overall monthly budget
- Created manually or from suggestions (F22)

As built: Budgets tab (`/budgets`) with month hero, category ring tiles, unbudgeted spending and
starters. Each month has its own budgets; an empty month offers Copy last month, Use suggestions
or Start blank. Budgets at any level: a parent's actual includes its subcategories; the UI warns
when children add up to more than the parent. Amounts in BDT. Writes via `upsert_budgets` and
`delete_budget` (soft delete, undo re-sets it).

### F19. Daily safe-to-spend `MVP` · Done

Spec:

- Calculation: remaining budget ÷ days left in month
- Recalculated daily and shown on the dashboard

As built: `safeToSpend` in core (formula in
[5. Core calculations](../system-design.md#5-core-calculations-packagescore)): allowance fixed per
day, only today's spending moves it, days left include today, Dhaka midnight boundary. Shown in
the Home hero. Without an overall budget, top-level category budgets are summed; with none, Home
asks the user to set one.

### F20. Budget alerts and daily summary `MVP` · Partial

Spec:

- Push alert at 80% and 100% of a budget
- Daily summary notification (spent today, safe-to-spend tomorrow)

As built: triggers queue one `budget_alert_log` row per budget and threshold when the current
month's spending crosses it (`queue_budget_alerts`, `queue_budget_alerts_on_budget`).

Missing: push infrastructure (`push_tokens`, `notification_prefs`, Expo Push / Web Push), the
every-minute drain job, and the daily summary job.

### F21. Rollover prompt `MVP` · Done

Spec:

- At month end, ask: "Carry over 2,300 from Food?"
- Per-category choice; nothing rolls over automatically

As built: on the current month (once its budgets exist) the Budgets tab lists last month's
leftovers and overspends for keys budgeted this month; each is carried or skipped.
`decide_rollovers` computes the amount on the server and sets `rollover_base`.

Missing: the 1st-of-month push prompt (needs push, see F20).

### F22. Budget suggestions `MVP` · Done

Spec:

- Based on the past 3-6 months of spending per category
- User accepts, edits or ignores each suggestion

As built: `suggestBudgets` in core: median of up to 6 complete months (1+ month of history is
enough), overall and top-level categories only, rounded to ৳50/৳100/৳500 steps. Accept, edit,
ignore, or accept all.

## Data

- [4.5 Budgets](../system-design.md#45-budgets): `budgets`, `rollover_decisions`,
  `budget_alert_log`. [4.8 Aggregates](../system-design.md#48-aggregates-for-fast-reads):
  `daily_totals`, `monthly_totals`.
- RPCs: `upsert_budgets`, `delete_budget`, `decide_rollovers`, `budget_spent`; helpers
  `dhaka_day`, `dhaka_month`, `bump_totals`, `apply_transaction_totals`, `check_budget`.
- Jobs not built: alert drain, daily summary, month-end prompts
  ([8](../system-design.md#8-background-jobs-pg_cron--edge-functions)).

## Code

| Where                                       | What                                        |
| ------------------------------------------- | ------------------------------------------- |
| `packages/core/src/budgets.ts`              | Safe-to-spend, pace, rollover, suggestions  |
| `packages/app/src/features/budgets/`        | Budgets view, sheets, hooks                 |
| `packages/app/src/features/home/`           | Home hero (safe-to-spend), month tile, etc. |
| `packages/app/src/features/month/hooks.tsx` | `useSelectedMonth()` shared across tabs     |
| `supabase/migrations/*_budgets.sql`         | Budgets, aggregates, alerts queue           |

Routes: `/` (Home), `/budgets` (tab; `?view=reports` is section 7).

## Decisions

- 2026-10-25: Budgets at any category level; parents include subcategory spending.
- 2026-10-25: Safe-to-spend allowance fixed per day; only today's spending moves it.
- 2026-11-03: Budgets are per month; an empty month offers copy, suggestions or blank.
- 2026-11-03: Rollover offers leftovers and overspends, chosen per budget, on the server.
- 2026-11-03: Suggestions need 1+ complete month (median of up to 6); top-level only.
- 2026-11-03: Budget alerts are queued in SQL now; push delivery and daily summary later.
- 2026-11-03: Budgets and safe-to-spend are shown in BDT (base amounts).
- 2026-11-04: Budgets view: month hero, category ring tiles, unbudgeted spending, starters.
- 2026-11-22: Home hero simplified to show only today's amount spent and a progress bar of today's remaining allowance (tapping opens Budgets); Home layout ordered Hero → Quick log → Reminders → Recent activity → Needs attention → Overview → Last 7 days, with dashed "Coming soon" placeholders removed.

## Open questions

- F20: When to build push delivery (Expo Push + Web Push): on its own, or with the first feature
  that needs it (F10 reminders, F29 loan reminders)?
