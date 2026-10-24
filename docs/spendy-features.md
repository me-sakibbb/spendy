# Spendy: Feature Breakdown

**App name:** Spendy
**Stack:** Next.js (web) + React Native (mobile) + Supabase + Vercel, in a monorepo with shared types, validation and business logic.
**Goal:** Make logging income and spending effortless so overspending stops. The app always answers "what can I still spend today?"
**Currency:** BDT base currency. Live USD/BDT rate by default, with manual override.

**Release tags:** `MVP` (weeks 1-3) · `v1.1` (week 4) · `v2` (after launch)

---

## Core 5 (the heart of v1)

1. Fast income/expense logging: **F8, F11**
2. Asset accounts, balances and transfers with fees: **F4, F16, F17**
3. Auto-categorization with default categories: **F13, F15**
4. Budgets with daily safe-to-spend: **F18, F19**
5. Monthly summary report with insights: **F23**

---

## 1. Auth and Security

### F1. Email authentication `MVP`

- Supabase email/password sign up and login
- Password reset and email verification
- Session handling on web and mobile

### F2. App lock `MVP`

- Optional biometric or PIN lock on mobile
- Auto-lock after inactivity

### F3. Per-user data isolation `MVP`

- Row-level security (RLS) on every table
- Users can only read and write their own data
- Admin role is separate from regular users

---

## 2. Asset Sources (Wallets)

### F4. Account types and multiple accounts `MVP`

- Types: Cash, Mobile wallet (bKash, Nagad, Rocket), Bank, Crypto exchange (Binance), Custom
- Multiple accounts per type (several banks, home cash vs pocket cash)
- Icon, color and display order per account

### F5. Balance management `MVP`

- Opening balance on creation
- Archive an account (history is kept)
- Reconcile / adjust balance to match reality (creates an adjustment entry)

### F6. Net worth dashboard `MVP`

- Total across all accounts, with per-account balances
- Crypto valued at live prices (full valuation arrives with F33)
- Net worth = account balances + money owed to you (receivables) - money you owe (payables)
- Lending or borrowing never changes net worth, only moves value between accounts and receivables/payables

### F7. Admin-managed asset source templates `MVP`

- Users add accounts by picking from a catalog the admin maintains
- Template defines name, type, icon and default fee rules
- Users can still create a custom account

---

## 3. Transactions

### F8. Quick add transaction `MVP`

- Types: expense, income (transfer is F16)
- Fields: amount, account, category, date/time, note, tags
- Optimized for speed: few taps, smart defaults (last used account, recent categories)

### F9. Edit, delete, search and filter `MVP`

- Edit and soft-delete any entry
- Filter by date range, category, account, tag, amount range, type
- Free-text search on notes

### F10. Recurring transactions `MVP`

- Daily, weekly, monthly and custom schedules
- For rent, salary and subscriptions
- Reminder before due; confirm or auto-post

### F11. Natural-language quick add `MVP`

- Type or speak: "Lunch 250 bkash" becomes a drafted transaction
- User reviews and confirms before saving
- Simple parsing (amount, date) on-device; complex phrasing via cloud AI

### F12. Offline-first logging and sync `MVP`

- Log transactions with no connection
- Local database on mobile (SQLite / WatermelonDB)
- Client-generated UUIDs, a pending-changes queue, soft deletes
- Auto-sync when connection returns
- Conflict rule: last write wins, using timestamps
- Visible sync status indicator

---

## 4. Categories

### F13. Default category set `MVP`

Shipped to new users (managed by admin via F31):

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

### F14. Custom categories and subcategories `MVP`

- Create, rename, archive and reorder categories
- Icon and color per category
- Subcategories supported but collapsed by default (rarely used)

### F15. Auto-categorization `MVP`

- Suggests a category from note/merchant name
- Learns from user corrections
- Simple matching on-device; fuzzy cases via cloud AI

---

## 5. Transfers

### F16. Transfers between accounts `MVP`

- Move money between any two of the user's accounts
- Not counted as income or spending in reports
- Edit and delete keep both account balances consistent

### F17. Transfer fees `MVP`

- Fee types: fixed, percentage, tiered
- Presets such as bKash cash-out
- Fee is recorded as its own expense under "Fees & Charges"
- Fee presets come from the admin catalog (F31); users can override

---

## 6. Budgets

### F18. Monthly budgets `MVP`

- Budget per category plus an overall monthly budget
- Created manually or from suggestions (F22)

### F19. Daily safe-to-spend `MVP`

- Calculation: remaining budget ÷ days left in month
- Recalculated daily and shown on the dashboard

### F20. Budget alerts and daily summary `MVP`

- Push alert at 80% and 100% of a budget
- Daily summary notification (spent today, safe-to-spend tomorrow)

### F21. Rollover prompt `MVP`

- At month end, ask: "Carry over 2,300 from Food?"
- Per-category choice; nothing rolls over automatically

### F22. Budget suggestions `MVP`

- Based on the past 3-6 months of spending per category
- User accepts, edits or ignores each suggestion

---

## 7. Reports (MVP set)

### F23. Monthly summary `MVP` ⭐

- Income, spending, savings, savings rate
- Comparison to previous month
- Short insight text (cloud AI optional)

### F24. Category breakdown `MVP` ⭐

- Chart plus ranked list, with drill-down to transactions

### F25. Budget vs actual `MVP` ⭐

- Per category and overall, with progress bars and overspend highlights
- This is the most important report for stopping overspending

### F26. Cash flow `MVP` ⭐

- Income vs expense over time

---

## 8. Loans (Borrow / Lend)

### F27. Contacts `MVP`

- Add manually or import from phone contacts
- Per-contact running balance (who owes whom)

### F28. Loan records `MVP`

- Record lent or borrowed amounts per contact, with notes and date
- Separate entry per loan
- Each loan is linked to an account: lending **decreases** that account's balance, borrowing **increases** it
- The loan is tracked as a receivable (owed to you) or payable (you owe), so **net worth does not change**
- Loans are never counted as income or spending in reports

### F29. Repayments, due dates and reminders `MVP`

- Partial repayments with remaining balance
- Each repayment is linked to an account: repayment received **increases** the account, repayment made **decreases** it
- Repayments reduce the receivable/payable, so net worth stays unchanged
- Due dates with push reminders
- Loan status: open, partially paid, settled

---

## 9. Settings

### F30. App settings and data export `MVP`

- Dark mode
- Base currency BDT, English only
- CSV export of transactions
- Toggle for cloud AI features (privacy control)

---

## 10. Admin Panel

### F31. Catalog management `MVP`

- Manage asset source templates (name, type, icon, fee rules)
- Manage fee presets (e.g. bKash cash-out)
- Manage default categories shipped to new users

### F32. User and role management `MVP`

- View users, suspend or reactivate
- Role-based access: admin vs user
- Basic support tools

---

## 11. v1.1 Features (week 4)

### F33. Crypto holdings with live prices `v1.1`

- Binance account broken into BTC, USDT and other coins the user picks
- Live prices via Binance public API, with caching
- Holdings valued in BDT

### F34. Crypto cost basis and profit/loss `v1.1`

- Buy price tracking per coin
- Simple average-cost method to start
- P&L per coin and total

### F35. Live FX rate with override `v1.1`

- Live USD/BDT by default (free FX API)
- Manual rate can be entered per entry

### F36. Crypto conversions `v1.1`

- BDT → USDT → BTC and similar
- Rate and fee recorded, gain/loss calculated automatically

### F37. Receipt scanning `v1.1`

- Photo in, AI extracts amount, merchant and date, then suggests a category
- User confirms before saving

### F38. Insights and anomaly alerts `v1.1`

- Unusual spending warnings
- Pacing alerts ("you're 20% over budget pace")
- Overspending warnings

### F39. Savings goals `v1.1`

- Target amount and deadline
- Suggested monthly contribution and progress tracking

### F40. Extended reports `v1.1`

- Net worth over time ⭐ (crypto at live value)
- Month vs month comparison
- Weekly and yearly views
- Daily spending heatmap

### F41. PDF and Excel export `v1.1`

- Export reports and transaction lists

### F42. Loan statements sharing `v1.1`

- Share a link or message to a contact: "you owe me X"

### F43. Loan interest `v1.1`

- Optional interest on a loan, simple calculation

---

## 12. v2 Features (after launch)

### F44. AI chat assistant `v2`

- Ask questions: "How much did I spend on food last month?"

### F45. Financial health score `v2`

- Dashboard score based on savings rate, budget adherence, and debt

### F46. Spending forecast `v2`

- Projected month-end balance and spending

### F47. Additional budget styles `v2`

- 50/30/20 rule
- Zero-based / envelope budgeting
- Category limits remain the default

### F48. Split expenses `v2`

- Split a transaction between people

### F49. Attachments and location `v2`

- Photos and location on a transaction

### F50. Backup and restore `v2`

- User-initiated full backup and restore

### F51. SMS parsing `v2`

- Android SMS reading for bKash/bank to auto-create entries (Play Store approval not guaranteed)
- Fallback: paste or share an SMS into the app and AI parses it

### F52. Admin analytics `v2`

- Aggregate usage stats

---

## Technical Requirements (not features)

| ID  | Requirement                                                                                   |
| --- | --------------------------------------------------------------------------------------------- |
| T1  | Store money as integers (poisha) or exact decimals, never floats; higher precision for crypto |
| T2  | Offline sync design: UUIDs, queue, soft deletes, last-write-wins (see F12)                    |
| T3  | RLS on every table; rate-limit AI endpoints; AI keys kept server-side only                    |
| T4  | Monorepo with shared types, validation and business logic across web and mobile               |
| T5  | Live prices cached (Binance public API, free FX API)                                          |
| T6  | Push notifications on mobile; scheduled jobs via Supabase cron or Vercel cron                 |
| T7  | Send minimum necessary data to cloud AI; user can disable it (F30)                            |

## AI Split

- **On-device (small, low-risk):** simple categorization from learned corrections, amount/date parsing, duplicate detection
- **Cloud:** complex natural-language logging, receipt scanning, insights, budget suggestions, chat assistant, forecasts

## Build Order Recommendation

1. F1, F3, F4, F5, F8, F12 (auth, security, accounts, transactions and offline sync, the riskiest parts first)
2. F13-F17 (categories, transfers, fees)
3. F18-F22 (budgets)
4. F23-F26 (reports)
5. F27-F29, F30 (loans, settings)
6. F31-F32 (admin panel)
7. F2, F6, F7, F9, F10, F11 (remaining MVP polish)
8. v1.1 (F33-F43), then v2 (F44-F52)

## Risks and Assumptions

- One month solo is tight; v1.1 is split out so the MVP ships first.
- SMS reading (F51) depends on Google Play approval, hence v2 with a paste-in fallback.
- Crypto P&L (F34) starts with simple average cost; more complex methods later.
- Loans move account balances (lend = account down, borrow = account up) but are balanced by a receivable/payable, so net worth is unaffected and they never count as income or spending.
- Interest on loans (F43), if used, is the only part that counts as income or expense.
