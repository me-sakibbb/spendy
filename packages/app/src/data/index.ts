// Server-safe entry (no React): the ledger contract and its Supabase implementation, so route
// handlers in apps/web read through the same code as the apps.
export * from './ledger'
export { createSupabaseLedger } from './supabase-ledger'
