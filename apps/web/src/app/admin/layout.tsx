import { redirect } from 'next/navigation'
import type { ReactNode } from 'react'

import { AdminShell } from '@/components/admin/admin-shell'
import { verifyAdmin } from '@/lib/admin/auth'

/**
 * Web-only Admin layout (F31, F32). Re-verifies admin status on the server (including a live
 * `user_roles` check) in addition to `proxy.ts` before rendering any admin route.
 */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const check = await verifyAdmin()
  if (!check.ok) {
    redirect('/')
  }
  return <AdminShell adminEmail={check.ctx.email}>{children}</AdminShell>
}
