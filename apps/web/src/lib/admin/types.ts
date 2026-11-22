export type AdminUserRole = 'admin' | 'user'
export type AdminUserStatus = 'active' | 'suspended' | 'unverified'

export type AdminUserStats = {
  accounts: number
  transactions: number
  budgets: number
  loans: number
  contacts: number
}

export type AdminUserRecord = {
  id: string
  email: string | null
  displayName: string | null
  role: AdminUserRole
  status: AdminUserStatus
  emailConfirmedAt: string | null
  bannedUntil: string | null
  createdAt: string
  lastSignInAt: string | null
  onboardingCompletedAt: string | null
  displayCurrency: string | null
  theme: string | null
  cloudAiEnabled: boolean | null
  providers: string[]
  stats: AdminUserStats
}

export type AdminUsersSummary = {
  total: number
  admins: number
  suspended: number
  onboarded: number
}

export type AdminUsersResponse = {
  users: AdminUserRecord[]
  total: number
  page: number
  perPage: number
  currentUserId: string
  summary: AdminUsersSummary
}
