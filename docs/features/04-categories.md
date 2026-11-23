# 4. Categories

Release: `MVP` · Status: Done (F13, F14, F15 done)

Default and custom categories, and suggesting the right one automatically (Core 5 #3).

## Features

### F13. Default category set `MVP` · Done

Spec: shipped to new users (managed by admin via F31):

- **Food & Dining:** Groceries, Restaurants, Street food/Snacks, Delivery
- **Transport:** Rickshaw/CNG, Ride-sharing, Fuel, Bus/Metro
- **Bills & Utilities:** Electricity, Gas, Water, Internet, Mobile recharge
- **Housing:** Rent, Maintenance
- **Health**, **Education**
- **Shopping:** Clothes, Electronics, Household
- **Entertainment**, **Personal Care**, **Subscriptions**
- **Family & Gifts**, **Donations/Zakat**, **Travel**
- **Fees & Charges** (cash-out, bank fees)
- **Other**
- **Income:** Salary, Business/Freelance, Gifts received, Investment returns, Refunds, Other

As built: `default_categories` seeded; `seed_user_categories` copies them to each user at sign-up
(and once for earlier users). `system_key` marks `fees`, `other`, `income_other`.

Missing: admin editing (F31).

### F14. Custom categories and subcategories `MVP` · Done

Spec:

- Create, rename, archive and reorder categories
- Icon and color per category
- Subcategories supported but collapsed by default (rarely used)

As built: Categories screen (from Settings) with expense/income lists, create/edit form, archived
list, reorder. Subcategories one level deep, share the parent's kind and color, collapsed by
default. Archiving a parent archives its live children; restore brings back exactly those. System
categories can be edited but never archived.

### F15. Auto-categorization `MVP` · Done

Spec:

- Suggests a category from note/merchant name
- Learns from user corrections
- Cloud AI categorization with privacy toggle (`cloud_ai_enabled`) and clean fallback

As built: `POST /api/ai/categorize` (Groq free tier, `qwen/qwen3.8-27b` default via
`GROQ_API_KEY`, bearer JWT, 200/day rate limit via `use_ai_quota`) classifies notes against the
user's live categories (preferring specific subcategories when clear) using `categorizePrompt` /
`parseCategorizeOutput` in core, with matching `category_rules` passed as contextual hints.
Hardcoded keyword matching was removed; Gemini stays reserved for all other AI tasks.
`useAutoCategory` calls the route live after a 600 ms typing pause and exposes `resolveNow` so
tapping Save immediately still waits for AI before saving. Only manual category picks call
`learn_category_rules`, avoiding noisy auto-pick feedback loops. When cloud AI is off, offline,
rate-limited or unavailable, Auto falls back cleanly to the kind's Other category.

## Data

- [4.2](../system-design.md#42-reference-data-admin-managed-readable-by-all-signed-in-users):
  `default_categories`. [4.3](../system-design.md#43-accounts-and-categories): `categories`.
  [4.7](../system-design.md#47-smart-features): `category_rules`, `ai_usage`.
- RPCs: `create_category`, `update_category`, `set_category_archived`, `reorder_categories`,
  `seed_user_categories`, `learn_category_rules`, `use_ai_quota`. Guards: `guard_category_update`,
  `check_category_parent`, `check_transaction_category`.

## Code

| Where                                                    | What                                        |
| -------------------------------------------------------- | ------------------------------------------- |
| `packages/core/src/categories.ts`, `categorize.ts`       | Schemas, icons, AI prompt/response helpers  |
| `apps/web/src/app/api/ai/categorize/route.ts`            | Cloud AI categorization endpoint (Groq)     |
| `packages/app/src/features/categories/`                  | Screens, form hooks, `useAutoCategory`      |
| `packages/app/src/features/transactions/form-hooks.ts`   | Live auto-pick + resolve-on-save + learning |
| `supabase/migrations/*_transactions_categories.sql`      | Tables, defaults, seeding                   |
| `supabase/migrations/*_category_rules_note_required.sql` | Learning rules                              |
| `supabase/migrations/*_category_management.sql`          | Management RPCs                             |

Routes: `/categories`, `/categories/archived`, `/categories/new/[kind]`, `/categories/[id]`,
`POST /api/ai/categorize`.

## Decisions

- 2026-10-29: Default categories ship with transactions; management UI is F14.
- 2026-10-31: Quick add category defaults to Auto.
- 2026-11-01: Category kind/parent fixed after creation; system ones never archived.
- 2026-11-01: Subcategories use parent color; archiving a parent archives its children.
- 2026-11-01: Subcategories collapsed by default (Categories screen and picker).
- 2026-11-23: Replaced hardcoded keyword rules with Groq free tier (`POST /api/ai/categorize`,
  `qwen/qwen3.8-27b`, keeping Gemini for all other AI tasks); manual user picks are stored in
  `category_rules` and sent as contextual hints to AI.
- 2026-11-23: AI detects live after a ~600 ms pause and resolves on Save if still pending; prefers
  specific subcategories when clear, parent otherwise; falls back to Other when AI is off or
  unavailable.

## Open questions

- None open.
