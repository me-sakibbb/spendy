/** Paths shared by both routers (Next app router on web, Expo Router on Android). */
export const ROUTES = {
  home: '/',
  activity: '/activity',
  activityReminders: '/activity?view=reminders',
  activityFilters: '/activity/filters',
  /** Recurring bills & income (F10) live in the Activity tab behind Transactions | Reminders | Recurring. */
  recurring: '/activity?view=recurring',
  recurringNew: '/recurring/new',
  recurringDetail: (id: string) => `/recurring/${id}`,
  recurringEdit: (id: string) => `/recurring/${id}/edit`,
  add: '/add',
  addFromSmsImport: (id: string) => `/add?smsImportId=${encodeURIComponent(id)}`,
  addWithCategory: (categoryId: string) => `/add?category=${encodeURIComponent(categoryId)}`,
  addTransfer: (params?: { fromAccountId?: string; toAccountId?: string }) => {
    const query = new URLSearchParams({ mode: 'transfer' })
    if (params?.fromAccountId) query.set('from', params.fromAccountId)
    if (params?.toAccountId) query.set('to', params.toAccountId)
    return `/add?${query.toString()}`
  },
  budgets: '/budgets',
  budgetsExpense: '/budgets/expense',
  budgetsItemNew: (params?: {
    kind?: 'expense' | 'income'
    categoryId?: string
    amountBase?: bigint
    itemId?: string
  }) => {
    const query = new URLSearchParams()
    if (params?.kind) query.set('kind', params.kind)
    if (params?.categoryId) query.set('categoryId', params.categoryId)
    if (params?.amountBase !== undefined && params.amountBase > 0n) {
      query.set('amount', params.amountBase.toString())
    }
    if (params?.itemId) query.set('itemId', params.itemId)
    const qs = query.toString()
    return qs ? `/budgets/add?${qs}` : '/budgets/add'
  },
  /** Reports (F23-F26) live in the Budgets tab, behind its Budgets | Reports switch. */
  reports: '/budgets?view=reports',
  money: '/money',
  /** Loans (F27-F29) live in the Money tab, behind its Accounts | Receivables | Loans switch. */
  loans: '/money?view=loans',
  /** Receivables & Disbursements (F53-F54) live in the Money tab. */
  receivables: '/money?view=receivables',
  receivableNew: '/receivables/new',
  receivable: (id: string) => `/receivables/${id}`,
  receivableEdit: (id: string) => `/receivables/${id}/edit`,
  /** Split bill detail (F55). */
  split: (id: string) => `/splits/${id}`,
  loanNew: '/loans/new',
  loanNewWith: (params: { direction?: 'lent' | 'borrowed'; contactId?: string }) => {
    const query = new URLSearchParams()
    if (params.direction) query.set('direction', params.direction)
    if (params.contactId) query.set('contact', params.contactId)
    const qs = query.toString()
    return qs ? `/loans/new?${qs}` : '/loans/new'
  },
  loan: (id: string) => `/loans/${id}`,
  loanEdit: (id: string) => `/loans/${id}/edit`,
  contacts: '/contacts',
  contact: (id: string) => `/contacts/${id}`,
  settings: '/settings',
  smsSettings: '/settings/sms',
  connectors: '/settings/connectors',
  categoryAccounts: '/settings/category-accounts',
  admin: '/admin',
  welcome: '/welcome',
  getStarted: '/get-started',
  signIn: '/sign-in',
  signUp: '/sign-up',
  verifyEmail: '/verify-email',
  forgotPassword: '/forgot-password',
  resetPassword: '/reset-password',
  onboarding: '/onboarding',
  accountNew: '/accounts/new',
  accountNewOfType: (type: string) => `/accounts/new?type=${encodeURIComponent(type)}`,
  accountsArchived: '/accounts/archived',
  accountGroup: (type: string) => `/accounts/group/${encodeURIComponent(type)}`,
  account: (id: string) => `/accounts/${id}`,
  accountEdit: (id: string) => `/accounts/${id}/edit`,
  accountReconcile: (id: string, asset?: string) =>
    asset
      ? `/accounts/${id}/reconcile?asset=${encodeURIComponent(asset)}`
      : `/accounts/${id}/reconcile`,
  cryptoConvert: '/crypto/convert',
  cryptoConvertWith: (params: { accountId?: string; fromAsset?: string; toAsset?: string }) => {
    const query = new URLSearchParams()
    if (params.accountId) query.set('account', params.accountId)
    if (params.fromAsset) query.set('from', params.fromAsset)
    if (params.toAsset) query.set('to', params.toAsset)
    const qs = query.toString()
    return qs ? `/crypto/convert?${qs}` : '/crypto/convert'
  },
  transaction: (id: string) => `/transactions/${id}`,
  categories: '/categories',
  categoriesArchived: '/categories/archived',
  categoryNew: (kind: 'expense' | 'income') => `/categories/new/${kind}`,
  category: (id: string) => `/categories/${id}`,
} as const
