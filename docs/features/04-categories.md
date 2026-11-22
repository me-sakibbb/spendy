# 4. Categories

Release: `MVP` · Status: Partial (F13, F14 done; F15 on-device done, cloud fallback pending)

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

### F15. Auto-categorization `MVP` · Partial

Spec:

- Suggests a category from note/merchant name
- Learns from user corrections
- Simple matching on-device; fuzzy cases via cloud AI

As built: `suggestCategory` (core) scores learned rules, then category names, then built-in
keywords, falling back to Other. `learn_category_rules` runs after a save (unless auto fell back
to Other). Web fetches only the rules for the note's keywords.

Missing: cloud AI fallback (`/api/ai/categorize`), planned with F11.

## Data

- [4.2](../system-design.md#42-reference-data-admin-managed-readable-by-all-signed-in-users):
  `default_categories`. [4.3](../system-design.md#43-accounts-and-categories): `categories`.
  [4.7](../system-design.md#47-smart-features): `category_rules`.
- RPCs: `create_category`, `update_category`, `set_category_archived`, `reorder_categories`,
  `seed_user_categories`, `learn_category_rules`. Guards: `guard_category_update`,
  `check_category_parent`, `check_transaction_category`.

## Code

| Where                                                    | What                              |
| -------------------------------------------------------- | --------------------------------- |
| `packages/core/src/categories.ts`, `categorize.ts`       | Schemas, icons, `suggestCategory` |
| `packages/app/src/features/categories/`                  | Screens, form hooks               |
| `supabase/migrations/*_transactions_categories.sql`      | Tables, defaults, seeding         |
| `supabase/migrations/*_category_rules_note_required.sql` | Learning rules                    |
| `supabase/migrations/*_category_management.sql`          | Management RPCs                   |

Routes: `/categories`, `/categories/archived`, `/categories/new/[kind]`, `/categories/[id]`.

## Decisions

- 2026-10-29: Default categories ship with transactions; management UI is F14.
- 2026-10-31: Quick add category defaults to Auto (on-device + learning; cloud in F11).
- 2026-11-01: Category kind/parent fixed after creation; system ones never archived.
- 2026-11-01: Subcategories use parent color; archiving a parent archives its children.
- 2026-11-01: Subcategories collapsed by default (Categories screen and picker).

## Open questions

- None open. F15 cloud fallback questions are tracked with F11 in [03-transactions.md](03-transactions.md).
