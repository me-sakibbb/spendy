import type {
  CategoryRule,
  CategorySpending,
  CategoryTotal,
  ConnectorProvider,
  ContactSource,
  DayKey,
  DayTotal,
  EntryKind,
  FeePreset,
  FiatCurrency,
  LoanDirection,
  Month,
  NetWorthSnapshot,
  NoteAccountHistoryEntry,
  RecurringFreq,
  RecurringIntervalUnit,
  RecurringMode,
  SmsAiConfidence,
  SmsImportKind,
  SmsImportSourceType,
  SmsImportStatus,
  SmsParseMethod,
  SmsTransferDirection,
  TransactionKind,
  TransferPairEntry,
} from '@spendy/core'

/**
 * Where shared hooks read and write the ledger. Web uses the Supabase implementation
 * (supabase-ledger.ts); Android swaps in a local SQLite one once offline sync lands (F12),
 * so screens and hooks never know which store they're on.
 */

export type Category = {
  id: string
  parentId: string | null
  kind: EntryKind
  name: string
  icon: string
  color: string
  sortOrder: number
  archived: boolean
  systemKey: string | null
  defaultAccountId: string | null
}

export type Tag = { id: string; name: string }

export type LedgerTransaction = {
  id: string
  kind: TransactionKind
  accountId: string
  asset: string
  /** Signed minor units of `asset`. */
  amount: bigint
  /** Signed BDT poisha at transaction time. */
  baseAmount: bigint
  rateToBase: string | null
  /** Signed BDT poisha realized gain/loss on crypto sell legs (F34). */
  realizedPnlBase: bigint | null
  categoryId: string | null
  occurredAt: string
  note: string | null
  source: string
  updatedAt: string
  deleted: boolean
  tags: Tag[]
  /** Links the legs of a transfer, trade, or transaction + fee group. */
  groupId: string | null
  /** For `fee` rows in lists, the owning sibling leg's kind (expense, transfer_out, trade_out, loan_out, repay_out). */
  groupKind?: TransactionKind | null
  /** Links loan principal, repayment, and loan-fee rows to their loan (F28, F29). */
  loanId: string | null
  /** Links recurring-generated rows to their recurring rule (F10). */
  recurringRuleId?: string | null
  /** Links receivable receipts and disbursements (F53, F54). */
  receivableId?: string | null
  /** Links itemized disbursement payouts (F54). */
  disbursementItemId?: string | null
  /** Links split bill expense, fee, and friend loans (F55). */
  splitExpenseId?: string | null
  /**
   * In lists, a transfer's other leg (the in leg on an out row, and the reverse). Null for
   * everything else and on single-row reads.
   */
  peer: TransferPeer | null
}

export type TransferPeer = {
  accountId: string
  asset: string
  /** Signed minor units of `asset`. */
  amount: bigint
}

/** Activity filters (F9), already resolved to concrete ids and bounds. */
export type TransactionFilter = {
  /** ISO instants, `[start, end)`. */
  start: string
  end: string
  kinds?: TransactionKind[]
  /** Already expanded to include subcategories. */
  categoryIds?: string[]
  accountIds?: string[]
  tagIds?: string[]
  /** BDT poisha bounds on |base_amount|. */
  minBase?: bigint
  maxBase?: bigint
  search?: string
}

export type TransactionCursor = { occurredAt: string; id: string }

export type TransactionPage = {
  items: LedgerTransaction[]
  /** Null on the last page. */
  next: TransactionCursor | null
}

/** One expense/income row as written by quick add or edit. */
export type TransactionDraft = {
  id: string
  kind: EntryKind
  accountId: string
  /** Optional holding asset for portfolio accounts (defaults to the account's primary asset). */
  asset?: string
  /** Unsigned minor units; the sign comes from `kind`. */
  amount: bigint
  /** Unsigned minor units of the account's asset; 0 for no fee (non-cash expenses only). */
  fee?: bigint
  /** Fee leg id, used only when the fee leg is first written. */
  feeId?: string
  categoryId: string
  occurredAt: string
  note: string
  tags: string[]
  /** BDT per major unit; null lets the server use its latest rate. */
  rateToBase: string | null
  source: 'manual' | 'nl' | 'voice' | 'recurring' | 'sms'
  /** Client time of this write; last write wins (system-design 6). */
  updatedAt: string
}

/** The legs of one transfer group (F16, F17). Deleted legs are included, flagged. */
export type Transfer = {
  groupId: string
  out: LedgerTransaction
  in: LedgerTransaction
  /** The live fee leg, if any. */
  fee: LedgerTransaction | null
}

/** A whole transfer as written by the Add screen or its edit (F16, F17). */
export type TransferDraft = {
  groupId: string
  /** Leg ids, used only when the legs are first written. */
  outId: string
  inId: string
  feeId: string
  fromAccountId: string
  /** Optional holding asset for portfolio From accounts. */
  fromAsset?: string
  toAccountId: string
  /** Optional holding asset for portfolio To accounts. */
  toAsset?: string
  /** Unsigned minor units of the From account's asset. */
  amount: bigint
  /** Unsigned minor units of the To account's asset; equals `amount` for the same asset. */
  receivedAmount: bigint
  /** Unsigned minor units of the From account's asset; 0 for no fee. */
  fee: bigint
  /** The fee leg's note, e.g. the preset's name. Null for "Transfer fee". */
  feeNote: string | null
  /** Optional manual BDT-per-unit rate overrides for non-BDT legs (F35). */
  fromRate?: string | null
  toRate?: string | null
  occurredAt: string
  note: string
  source: 'manual' | 'nl' | 'voice' | 'recurring' | 'sms'
  /** Client time of this write; last write wins (system-design 6). */
  updatedAt: string
}

/** The legs of one crypto conversion / trade group (F36). Deleted legs are included, flagged. */
export type Trade = {
  groupId: string
  out: LedgerTransaction
  in: LedgerTransaction
  /** The live fee leg, if any. */
  fee: LedgerTransaction | null
}

/** A whole crypto conversion as written by the Convert screen or its edit (F36). */
export type TradeDraft = {
  groupId: string
  /** Leg ids, used only when the legs are first written. */
  outId: string
  inId: string
  feeId: string
  fromAccountId: string
  fromAsset: string
  toAccountId: string
  toAsset: string
  /** Unsigned minor units of `fromAsset`. */
  amount: bigint
  /** Unsigned minor units of `toAsset`. */
  receivedAmount: bigint
  /** Unsigned minor units of `fromAsset`; 0 for no fee. */
  fee: bigint
  occurredAt: string
  note: string
  /** Optional manual BDT-per-unit rate overrides; null lets the server derive/use live rates. */
  fromRate?: string | null
  toRate?: string | null
  source: 'manual' | 'nl' | 'voice' | 'recurring'
  /** Client time of this write; last write wins (system-design 6). */
  updatedAt: string
}

export type QuickAddDefaults = {
  accountId: string | null
  /** Most recently used category ids per kind, newest first. */
  recentCategoryIds: Record<EntryKind, string[]>
}

export type CategoryRecentAccount = {
  categoryId: string
  accountId: string
  usedAt: string
}

/** A new category (F14); the id comes from the client. */
export type CategoryDraft = {
  id: string
  kind: EntryKind
  /** Null for top level. A subcategory takes its parent's color (`color` is ignored). */
  parentId: string | null
  name: string
  icon: string
  color: string
}

/** Fields that can change after creation (F14). `color` is ignored for subcategories. */
export type CategoryChanges = { name: string; icon: string; color: string }

/** A month's budget (F18): one per category, or the overall budget (`categoryId` null). */
export type Budget = {
  id: string
  month: Month
  categoryId: string | null
  /** BDT poisha. */
  amountBase: bigint
  /** Accepted carry-over from last month (F21), signed BDT poisha. */
  rolloverBase: bigint
  source: BudgetSource
  updatedAt: string
}

export type BudgetSource = 'manual' | 'suggestion'

/** A budget as set by the budget sheet, copied from last month or accepted from a suggestion. */
export type BudgetDraft = {
  /** Used only when the budget is first created. */
  id: string
  categoryId: string | null
  /** Unsigned BDT poisha. */
  amountBase: bigint
  source: BudgetSource
}

export type BudgetItemSource = 'manual' | 'recurring' | 'suggestion'

/** A persisted planned transaction (expense or income) backing a month's category budget (F18). */
export type BudgetItem = {
  id: string
  month: Month
  kind: EntryKind
  categoryId: string
  /** Unsigned BDT poisha. */
  amountBase: bigint
  note: string | null
  source: BudgetItemSource
  recurringRuleId: string | null
  occurrenceCount: number | null
  updatedAt: string
}

export type BudgetItemDraft = {
  id: string
  kind: EntryKind
  categoryId: string
  /** Unsigned BDT poisha. */
  amountBase: bigint
  note: string | null
  source: BudgetItemSource
  recurringRuleId?: string | null
  occurrenceCount?: number | null
}

/** Live planned items for a month plus every recurring rule id already synced (incl. tombstones). */
export type BudgetItemsResult = {
  items: BudgetItem[]
  syncedRecurringRuleIds: string[]
}

/** A month-end carry-over choice (F21). `amountBase` is the signed leftover the server computed. */
export type RolloverDecision = {
  fromMonth: Month
  categoryId: string | null
  amountBase: bigint
  accepted: boolean
}

export type RolloverChoice = { categoryId: string | null; accepted: boolean }

export type DaySpending = { day: DayKey; spentBase: bigint }

/** A person you lend to or borrow from (F27). */
export type Contact = {
  id: string
  name: string
  phone: string | null
  source: ContactSource
  updatedAt: string
  deleted: boolean
}

export type ContactDraft = {
  id: string
  name: string
  phone: string | null
  source: ContactSource
  updatedAt: string
}

/** One repayment row on a loan (F29). `amount` is unsigned minor units of the loan's asset. */
export type LoanRepayment = {
  id: string
  loanId: string
  accountId: string
  asset: string
  /** Unsigned minor units of `asset` (the account's currency). */
  amount: bigint
  /** Unsigned minor units in the loan's currency (equals `amount` when same currency). */
  loanAmount: bigint
  /** Unsigned minor units of `asset` for the linked fee leg (repay_out only); 0n when none. */
  fee: bigint
  /** Unsigned BDT poisha at repayment time. */
  baseAmount: bigint
  /** Saved BDT-per-unit rate on the repayment ledger row (F35). */
  rateToBase: string | null
  occurredAt: string
  note: string | null
  updatedAt: string
}

/** One write-off / forgiven remainder row on a loan (F29). `amount` is unsigned minor units. */
export type LoanWriteOff = {
  id: string
  loanId: string
  asset: string
  kind: 'loan_writeoff_expense' | 'loan_writeoff_income'
  /** Unsigned minor units of `asset`. */
  amount: bigint
  /** Unsigned minor units in the loan's currency (equals `amount` when same currency). */
  loanAmount: bigint
  /** Unsigned BDT poisha at write-off time. */
  baseAmount: bigint
  occurredAt: string
  note: string | null
  updatedAt: string
}

/** One loan record with its live repayments (F28, F29). Status is derived in @spendy/core. */
export type Loan = {
  id: string
  contactId: string
  direction: LoanDirection
  /** Null when recorded with "None" (pre-existing/past loan not linked to an account). */
  accountId: string | null
  asset: string
  /** Unsigned minor units of `asset`. */
  principal: bigint
  /** Unsigned minor units of `asset` for the linked fee leg (lent only); 0n when none. */
  fee: bigint
  openedAt: string
  dueAt: string | null
  note: string | null
  /** Saved BDT-per-unit rate on the loan's principal ledger row (F35). */
  rateToBase: string | null
  splitExpenseId?: string | null
  updatedAt: string
  repayments: LoanRepayment[]
  writeOffs: LoanWriteOff[]
}

export type LoanDraft = {
  id: string
  /** Principal ledger row id, used only when the loan is first created (ignored if accountId is null). */
  txId: string
  contactId: string
  direction: LoanDirection
  /** Null for pre-existing loans that don't affect any account balance. */
  accountId: string | null
  /** Currency when `accountId` is null (BDT or USD); derived from the account otherwise. */
  asset: 'BDT' | 'USD'
  /** Unsigned minor units of the loan's asset. */
  principal: bigint
  /** Unsigned minor units of the account's asset; 0 for no fee (non-cash lent only). */
  fee?: bigint
  /** Fee leg id, used only when the fee leg is first written. */
  feeId?: string
  openedAt: string
  dueAt: string | null
  note: string
  rateToBase: string | null
  source: 'manual' | 'nl' | 'voice' | 'recurring' | 'sms'
  updatedAt: string
}

export type RepaymentDraft = {
  id: string
  loanId: string
  accountId: string
  /** Unsigned minor units of the account's asset. */
  amount: bigint
  /** Optional unsigned minor units in the loan's asset when account currency differs from loan currency. */
  loanAmount?: bigint | null
  /** Unsigned minor units of the account's asset; 0 for no fee (non-cash repay_out only). */
  fee?: bigint
  /** Fee leg id, used only when the fee leg is first written. */
  feeId?: string
  occurredAt: string
  note: string
  rateToBase: string | null
  source: 'manual' | 'nl' | 'voice' | 'recurring' | 'sms'
  updatedAt: string
  /** When true, closes any remaining balance on the loan as Loan Expense (lent) or Loan Income (borrowed). */
  closeLoan?: boolean
  /** Optional id for the write-off ledger row when `closeLoan` is true. */
  writeOffId?: string
}

export type LoanWriteOffDraft = {
  id: string
  loanId: string
  accountId: string | null
  occurredAt: string
  note: string | null
  rateToBase: string | null
  source: 'manual' | 'nl' | 'voice' | 'recurring' | 'sms'
  updatedAt: string
}

export const TRANSACTION_PAGE_SIZE = 50

export type LedgerRepository = {
  listTransactions(
    filter: TransactionFilter,
    cursor: TransactionCursor | null,
    limit?: number,
  ): Promise<TransactionPage>
  /** Null when the row doesn't exist or isn't the user's. Deleted rows are returned. */
  getTransaction(id: string): Promise<LedgerTransaction | null>
  /** Live `fee` leg linked to a transaction group, or null when none exists. */
  getGroupFee(groupId: string): Promise<LedgerTransaction | null>
  /** False when a newer edit of the same row already exists (last write wins). */
  saveTransaction(draft: TransactionDraft): Promise<boolean>
  deleteTransaction(id: string, updatedAt: string): Promise<boolean>
  restoreTransaction(id: string, updatedAt: string): Promise<boolean>
  /** Null when the group doesn't exist or isn't the user's. */
  getTransfer(groupId: string): Promise<Transfer | null>
  /** False when a newer edit exists or the transfer was deleted (last write wins). */
  saveTransfer(draft: TransferDraft): Promise<boolean>
  /** Deletes every live leg; restore brings back exactly those. */
  deleteTransfer(groupId: string, updatedAt: string): Promise<boolean>
  restoreTransfer(groupId: string, updatedAt: string): Promise<boolean>
  /** Null when the trade group doesn't exist or isn't the user's (F36). */
  getTrade(groupId: string): Promise<Trade | null>
  /** False when a newer edit exists or the trade was deleted (last write wins). */
  saveTrade(draft: TradeDraft): Promise<boolean>
  deleteTrade(groupId: string, updatedAt: string): Promise<boolean>
  restoreTrade(groupId: string, updatedAt: string): Promise<boolean>
  /** Active transfer fee presets from the catalog (F17), in catalog order. */
  listFeePresets(): Promise<FeePreset[]>
  /** All live categories (archived included, flagged), in display order. */
  listCategories(): Promise<Category[]>
  createCategory(draft: CategoryDraft): Promise<void>
  /** A parent's new color is copied to its subcategories. */
  updateCategory(id: string, changes: CategoryChanges): Promise<void>
  /** Archiving a parent archives its subcategories; restoring it brings them back. */
  setCategoryArchived(id: string, archived: boolean): Promise<void>
  /** One sibling list (a kind's top level, or one parent's subcategories) in its new order. */
  reorderCategories(ids: string[]): Promise<void>
  moveCategoryParent(id: string, parentId: string | null): Promise<void>
  setCategoryDefaultAccount(categoryId: string, accountId: string | null): Promise<void>
  /** Live tags whose name starts with `query` (all when empty), by name. */
  searchTags(query: string, limit: number): Promise<Tag[]>
  quickAddDefaults(): Promise<QuickAddDefaults>
  listCategoryRecentAccounts(): Promise<CategoryRecentAccount[]>
  /** Recent expense/income rows with non-empty notes for title-based account prediction. */
  listNoteAccountHistory(limit?: number): Promise<NoteAccountHistoryEntry[]>
  /** Recent completed transfer (out -> in) pairs for suggesting top-up sources. */
  listTransferPairs(limit?: number): Promise<TransferPairEntry[]>
  /** Learned auto-category rules for these note keywords only (never the whole table). */
  findCategoryRules(patterns: string[]): Promise<CategoryRule[]>
  /** Files a saved note's keywords under the category it was saved with (F15 learning). */
  learnCategoryRules(patterns: string[], categoryId: string, usedAt: string): Promise<void>
  /** A month's live budgets. */
  listBudgets(month: Month): Promise<Budget[]>
  /** Sets budgets of one month in one write; a removed budget is revived. Last write wins. */
  saveBudgets(month: Month, drafts: BudgetDraft[], updatedAt: string): Promise<void>
  /** False when it was already removed or has a newer edit. */
  deleteBudget(id: string, updatedAt: string): Promise<boolean>
  /** A month's live planned budget items plus synced recurring rule tombstones (F18). */
  listBudgetItems(month: Month): Promise<BudgetItemsResult>
  /** Upserts planned budget items for one month; idempotent for recurring auto-sync. */
  saveBudgetItems(month: Month, drafts: BudgetItemDraft[], updatedAt: string): Promise<void>
  /** Soft-deletes one planned budget item. */
  deleteBudgetItem(id: string, updatedAt: string): Promise<boolean>
  /** Spending (expenses + fees) per month and category, months `from` through `to`. */
  listSpending(from: Month, to: Month): Promise<CategorySpending[]>
  /** Spending (fees folded in) and income per month and category, `from` through `to` (F23-F26). */
  listMonthTotals(from: Month, to: Month): Promise<CategoryTotal[]>
  /** Spending (expenses + fees) on one Dhaka day. */
  daySpending(day: DayKey): Promise<bigint>
  /** Spending per Dhaka day, `from` through `to`; days without spending are left out. */
  listDaySpending(from: DayKey, to: DayKey): Promise<DaySpending[]>
  /** Spending (fees folded in) and income per Dhaka day and category, `from` through `to`. */
  listDayTotals(from: DayKey, to: DayKey): Promise<DayTotal[]>
  /** Recorded daily net worth snapshots (F40), `from` through `to`. */
  listNetWorthSnapshots(from: DayKey, to: DayKey): Promise<NetWorthSnapshot[]>
  /** Upserts today's live net worth snapshot (F40). */
  upsertNetWorthSnapshot(snapshot: {
    day: DayKey
    totalBase: bigint
    accountsBase: bigint
    receivablesBase: bigint
    payablesBase: bigint
  }): Promise<void>
  /** Rollover choices already made for a finished month. */
  listRolloverDecisions(fromMonth: Month): Promise<RolloverDecision[]>
  /** Carries (or skips) a finished month's leftovers into the next month's budgets. */
  decideRollovers(fromMonth: Month, choices: RolloverChoice[], updatedAt: string): Promise<void>
  /** All contacts (including soft-deleted ones referenced by historical loans, flagged). */
  listContacts(): Promise<Contact[]>
  saveContact(draft: ContactDraft): Promise<boolean>
  /** Batch import phone contacts (Android F27), deduplicated on the server. Returns count added. */
  importContacts(
    items: { id: string; name: string; phone: string | null }[],
    updatedAt: string,
  ): Promise<number>
  deleteContact(id: string, updatedAt: string): Promise<boolean>
  restoreContact(id: string, updatedAt: string): Promise<boolean>
  /** All live loans with their live repayments, newest opened first (F28, F29). */
  listLoans(): Promise<Loan[]>
  saveLoan(draft: LoanDraft): Promise<boolean>
  deleteLoan(id: string, updatedAt: string): Promise<boolean>
  restoreLoan(id: string, updatedAt: string): Promise<boolean>
  saveRepayment(draft: RepaymentDraft): Promise<boolean>
  writeOffLoanRemaining(draft: LoanWriteOffDraft): Promise<boolean>
  deleteRepayment(id: string, updatedAt: string): Promise<boolean>
  restoreRepayment(id: string, updatedAt: string): Promise<boolean>
  /** Wipes all financial data for the signed-in user and re-seeds default categories (F30). */
  resetUserData(): Promise<void>
  /** All live recurring rules, ordered by next due date ascending (F10). */
  listRecurringRules(): Promise<RecurringRule[]>
  saveRecurringRule(draft: RecurringRuleDraft): Promise<boolean>
  deleteRecurringRule(id: string, updatedAt: string): Promise<boolean>
  restoreRecurringRule(id: string, updatedAt: string): Promise<boolean>
  setRecurringRulePaused(id: string, paused: boolean, updatedAt: string): Promise<boolean>
  /** Confirms a due occurrence: writes a ledger transaction and advances next_due_date (F10). */
  confirmRecurringOccurrence(draft: ConfirmRecurringDraft): Promise<boolean>
  /** Skips the current due occurrence and advances next_due_date without logging (F10). */
  skipRecurringOccurrence(ruleId: string, updatedAt: string): Promise<boolean>

  // Transactional SMS & app notification reading (F51)
  listSmsSenders(): Promise<SmsSender[]>
  upsertSmsSender(draft: SmsSenderDraft): Promise<void>
  deleteSmsSender(id: string, updatedAt: string): Promise<void>
  updateSmsSenderWatermark(id: string, watermarkMs: number, updatedAt: string): Promise<void>
  listNotificationApps(): Promise<NotificationApp[]>
  upsertNotificationApp(draft: NotificationAppDraft): Promise<void>
  deleteNotificationApp(id: string, updatedAt: string): Promise<void>
  updateNotificationAppWatermark(id: string, watermarkMs: number, updatedAt: string): Promise<void>
  listPendingSmsImports(): Promise<SmsImport[]>
  listRecentAccountSmsImports(accountId: string, sinceIso: string): Promise<SmsImport[]>
  findExistingSmsHashes(hashes: string[]): Promise<string[]>
  insertSmsImports(drafts: SmsImportDraft[]): Promise<void>
  updateSmsImportPeerAccount(id: string, peerAccountId: string, updatedAt: string): Promise<void>
  updateSmsImportParsed(id: string, update: SmsImportParsedUpdate, updatedAt: string): Promise<void>
  markSmsImportConfirmed(
    id: string,
    transactionId: string,
    updatedAt: string,
    confirmed?: SmsImportConfirmedUpdate,
  ): Promise<void>
  dismissSmsImport(id: string, updatedAt: string): Promise<void>

  // App & device connectors (F56)
  listConnectors(): Promise<Connector[]>
  upsertConnector(draft: ConnectorDraft): Promise<void>
  deleteConnector(id: string, updatedAt: string): Promise<void>

  // Receivables & Disbursements (F53, F54)
  listReceivables(): Promise<Receivable[]>
  saveReceivable(draft: ReceivableDraft): Promise<boolean>
  deleteReceivable(id: string, updatedAt: string): Promise<boolean>
  restoreReceivable(id: string, updatedAt: string): Promise<boolean>
  recordReceivableReceipt(draft: ReceivableReceiptDraft): Promise<boolean>
  deleteReceivableReceipt(groupId: string, updatedAt: string): Promise<boolean>
  restoreReceivableReceipt(groupId: string, updatedAt: string): Promise<boolean>
  recordDisbursement(draft: DisbursementPayoutDraft): Promise<boolean>
  deleteDisbursement(id: string, updatedAt: string): Promise<boolean>
  restoreDisbursement(id: string, updatedAt: string): Promise<boolean>
  settleReceivableVariance(
    receivableId: string,
    accountId: string,
    occurredAt: string,
    updatedAt: string,
  ): Promise<boolean>
  createDirectIncomeWithDisbursement(draft: DirectIncomeDisbursementDraft): Promise<boolean>

  // Split Expenses (F55)
  getSplitExpense(id: string): Promise<SplitExpense | null>
  saveSplitExpense(draft: SplitExpenseDraft): Promise<boolean>
  deleteSplitExpense(id: string, updatedAt: string): Promise<boolean>
  restoreSplitExpense(id: string, updatedAt: string): Promise<boolean>
}

/** One recurring bill or income rule (F10). */
export type RecurringRule = {
  id: string
  kind: EntryKind
  accountId: string
  asset: string
  /** Unsigned minor units of `asset`. */
  amount: bigint
  categoryId: string
  note: string
  tags: string[]
  freq: RecurringFreq
  intervalUnit: RecurringIntervalUnit
  intervalCount: number
  byWeekday: number[] | null
  byMonthday: number | null
  nextDueDate: DayKey
  mode: RecurringMode
  remindDaysBefore: number
  endsAt: DayKey | null
  remainingOccurrences: number | null
  pausedAt: string | null
  lastPostedAt: string | null
  lastDueDate: DayKey | null
  occurrenceCount: number
  updatedAt: string
}

export type RecurringRuleDraft = {
  id: string
  kind: EntryKind
  accountId: string
  /** Optional holding asset for portfolio accounts. */
  asset?: string
  /** Unsigned minor units of the account's asset. */
  amount: bigint
  categoryId: string
  note: string
  tags: string[]
  freq: RecurringFreq
  intervalUnit: RecurringIntervalUnit
  intervalCount: number
  byWeekday: number[] | null
  byMonthday: number | null
  nextDueDate: DayKey
  mode: RecurringMode
  remindDaysBefore: number
  endsAt: DayKey | null
  remainingOccurrences: number | null
  updatedAt: string
}

export type ConfirmRecurringDraft = {
  ruleId: string
  txId: string
  /** Unsigned minor units of the selected account's asset (editable for variable bills). */
  amount: bigint
  accountId: string
  /** Optional holding asset for portfolio accounts. */
  asset?: string
  occurredAt: string
  note: string
  rateToBase: string | null
  updatedAt: string
}

/** Configured transactional SMS sender mapped to a Spendy account (F51). */
export type SmsSender = {
  id: string
  senderAddress: string
  normalizedAddress: string
  accountId: string
  label: string | null
  enabled: boolean
  watermarkMs: number
  createdAt: string
  updatedAt: string
}

export type SmsSenderDraft = {
  id: string
  senderAddress: string
  normalizedAddress: string
  accountId: string
  label: string | null
  enabled: boolean
  watermarkMs: number
  updatedAt: string
}

/** Configured Android app package mapped to a Spendy account for notification reading (F51). */
export type NotificationApp = {
  id: string
  packageName: string
  appName: string
  accountId: string
  label: string | null
  enabled: boolean
  watermarkMs: number
  createdAt: string
  updatedAt: string
}

export type NotificationAppDraft = {
  id: string
  packageName: string
  appName: string
  accountId: string
  label: string | null
  enabled: boolean
  watermarkMs: number
  updatedAt: string
}

/** Parsed or ignored SMS / notification entry in the review queue / dedupe log (F51). */
export type SmsImport = {
  id: string
  sourceType: SmsImportSourceType
  senderId: string | null
  notificationAppId: string | null
  connectorId: string | null
  connectorMeta: Record<string, unknown> | null
  senderAddress: string
  smsHash: string
  androidSmsId: string | null
  receivedAt: string
  rawBody: string | null
  status: SmsImportStatus
  kind: SmsImportKind | null
  transferDirection: SmsTransferDirection | null
  accountId: string | null
  peerAccountId: string | null
  asset: FiatCurrency | null
  amount: bigint | null
  fee: bigint
  title: string | null
  categoryId: string | null
  loanId: string | null
  contactId: string | null
  loanDirection: LoanDirection | null
  receivableId: string | null
  disbursementItemId: string | null
  recurringRuleId: string | null
  aiConfidence: SmsAiConfidence | null
  aiReason: string | null
  parseMethod: SmsParseMethod
  transactionId: string | null
  updatedAt: string
}

export type SmsImportDraft = {
  id: string
  sourceType: SmsImportSourceType
  senderId: string | null
  notificationAppId: string | null
  connectorId?: string | null
  connectorMeta?: Record<string, unknown> | null
  senderAddress: string
  smsHash: string
  androidSmsId: string | null
  receivedAt: string
  rawBody: string | null
  status: SmsImportStatus
  kind: SmsImportKind | null
  transferDirection: SmsTransferDirection | null
  accountId: string | null
  peerAccountId: string | null
  asset: FiatCurrency | null
  amount: bigint | null
  fee: bigint
  title: string | null
  categoryId: string | null
  loanId: string | null
  contactId: string | null
  loanDirection: LoanDirection | null
  receivableId: string | null
  disbursementItemId?: string | null
  recurringRuleId: string | null
  aiConfidence?: SmsAiConfidence | null
  aiReason?: string | null
  parseMethod: SmsParseMethod
  updatedAt: string
}

export type SmsImportParsedUpdate = {
  kind: SmsImportKind
  transferDirection: SmsTransferDirection | null
  peerAccountId: string | null
  asset: FiatCurrency
  amount: bigint
  fee: bigint
  title: string
  categoryId: string | null
  loanId: string | null
  contactId: string | null
  loanDirection: LoanDirection | null
  receivableId: string | null
  disbursementItemId?: string | null
  recurringRuleId: string | null
  aiConfidence?: SmsAiConfidence | null
  aiReason?: string | null
  parseMethod: SmsParseMethod
}

export type SmsImportConfirmedUpdate = {
  kind: SmsImportKind
  transferDirection: SmsTransferDirection | null
  accountId: string
  peerAccountId: string | null
  amount: bigint
  fee: bigint
  title: string
  categoryId: string | null
  loanId: string | null
  contactId: string | null
  loanDirection: LoanDirection | null
  receivableId: string | null
  disbursementItemId: string | null
  recurringRuleId: string | null
}

export type ConnectorConfig = {
  lastBalanceMinor?: string
  watchAppNotifications?: boolean
}

/** User-configured app or device connector (F56). */
export type Connector = {
  id: string
  provider: ConnectorProvider
  displayName: string
  accountId: string
  fundingAccountId: string | null
  externalId: string | null
  config: ConnectorConfig
  enabled: boolean
  lastSyncedAt: string | null
  watermarkMs: number
  updatedAt: string
}

export type ConnectorDraft = {
  id: string
  provider: ConnectorProvider
  displayName: string
  accountId: string
  fundingAccountId: string | null
  externalId: string | null
  config: ConnectorConfig
  enabled: boolean
  lastSyncedAt: string | null
  watermarkMs: number
  updatedAt: string
}

/** One planned disbursement recipient or lump-sum item on a receivable (F54). */
export type DisbursementItem = {
  id: string
  receivableId: string
  contactId: string | null
  recipientName: string
  plannedAmount: bigint
  dueAt: string | null
  note: string | null
  sortOrder: number
  updatedAt: string
}

export type DisbursementItemDraft = {
  id: string
  contactId: string | null
  recipientName: string
  plannedAmount: bigint
  dueAt: string | null
  note: string | null
}

/** One receipt event on a receivable (income leg + optional disburse_hold leg sharing groupId). */
export type ReceivableReceipt = {
  groupId: string
  receivableId: string
  accountId: string
  asset: string
  incomeTxId: string | null
  holdTxId: string | null
  incomeAmount: bigint
  holdAmount: bigint
  occurredAt: string
  note: string | null
  updatedAt: string
}

/** One disbursement payout (disburse_out + optional linked fee). */
export type DisbursementPayout = {
  id: string
  receivableId: string
  disbursementItemId: string | null
  accountId: string
  asset: string
  amount: bigint
  fee: bigint
  occurredAt: string
  note: string | null
  updatedAt: string
}

/** A receivable with its planned disbursement items, receipts, and payouts (F53, F54). */
export type Receivable = {
  id: string
  contactId: string | null
  payerName: string | null
  title: string
  categoryId: string
  asset: 'BDT' | 'USD'
  expectedAmount: bigint
  expectedAt: string | null
  note: string | null
  isDirectIncome: boolean
  settledAt: string | null
  updatedAt: string
  items: DisbursementItem[]
  receipts: ReceivableReceipt[]
  disbursements: DisbursementPayout[]
}

export type ReceivableDraft = {
  id: string
  title: string
  contactId: string | null
  payerName: string | null
  categoryId: string
  asset: 'BDT' | 'USD'
  expectedAmount: bigint
  expectedAt: string | null
  note: string | null
  items: DisbursementItemDraft[]
  updatedAt: string
}

export type ReceivableReceiptDraft = {
  receivableId: string
  groupId: string
  incomeTxId: string
  holdTxId: string
  accountId: string
  incomeAmount: bigint
  holdAmount: bigint
  occurredAt: string
  note: string | null
  rateToBase: string | null
  updatedAt: string
}

export type DisbursementPayoutDraft = {
  id: string
  receivableId: string
  disbursementItemId: string | null
  accountId: string
  amount: bigint
  fee: bigint
  feeId: string
  occurredAt: string
  note: string | null
  rateToBase: string | null
  updatedAt: string
}

export type DirectIncomeDisbursementDraft = {
  receivableId: string
  groupId: string
  incomeTxId: string
  holdTxId: string
  accountId: string
  categoryId: string
  totalAmount: bigint
  occurredAt: string
  note: string
  tags: string[]
  rateToBase: string | null
  payNow: boolean
  payAccountId: string | null
  items: DisbursementItemDraft[]
  updatedAt: string
}

/** A split expense record with its linked friend loans (F55). */
export type SplitExpense = {
  id: string
  groupId: string
  accountId: string
  asset: string
  totalAmount: bigint
  myShare: bigint
  categoryId: string
  occurredAt: string
  dueAt: string | null
  note: string
  splitMode: 'equal' | 'custom'
  updatedAt: string
  loans: Loan[]
}

export type SplitExpenseDraft = {
  id: string
  groupId: string
  expenseTxId: string
  feeTxId: string
  accountId: string
  categoryId: string
  totalAmount: bigint
  myShare: bigint
  fee: bigint
  occurredAt: string
  dueAt: string | null
  note: string
  tags: string[]
  splitMode: 'equal' | 'custom'
  participants: {
    contactId: string
    amount: bigint
    loanId: string
    txId: string
  }[]
  rateToBase: string | null
  updatedAt: string
}
