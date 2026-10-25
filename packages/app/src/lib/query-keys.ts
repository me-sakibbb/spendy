/** TanStack Query keys. User-scoped keys include the user id so accounts never share cache. */
export const queryKeys = {
  profile: (userId: string | undefined) => ['profile', userId] as const,
  accounts: (userId: string | undefined) => ['accounts', userId] as const,
  assetTemplates: ['asset-templates'] as const,
  rates: ['rates'] as const,
  preferencesDraft: ['preferences-draft'] as const,
}
