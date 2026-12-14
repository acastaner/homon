import type { ReactNode } from 'react'

import { AdminBackLink } from '@/components/admin-back-link'

/**
 * The header every admin page opens with: the h1 and a sentence on the left, a count and the
 * page's actions on the right, a strong rule underneath. Lifted from the Probes page (plan 024)
 * so the eight pages that followed it stop re-typing the markup.
 *
 * Every page but Admin's own front door opens with "‹ Admin" (critique F26), which is `back`'s
 * default. The page editor points it at Pages, its parent; the admin home passes `null`.
 */
export function AdminPageHeader({
  title,
  description,
  count,
  back = { to: '/admin', label: 'Admin' },
  children,
}: {
  title: string
  description?: ReactNode
  count?: string
  back?: { to: string; label: string } | null
  children?: ReactNode
}) {
  return (
    <div className="flex flex-col gap-4 border-b border-line-strong pb-4 lg:flex-row lg:items-end lg:justify-between">
      <div className="flex flex-col gap-1.5">
        {back ? <AdminBackLink to={back.to} label={back.label} /> : null}
        <h1 className="text-[22px] font-semibold -tracking-[0.01em] sm:text-[26px]">{title}</h1>
        {description ? <p className="max-w-[680px] text-[14px] text-muted">{description}</p> : null}
      </div>
      {count !== undefined || children ? (
        <div className="flex flex-wrap items-center gap-3">
          {count !== undefined ? <span className="mono text-[13px] text-muted">{count}</span> : null}
          {children}
        </div>
      ) : null}
    </div>
  )
}

/**
 * Scrolls a field into view and puts the cursor in it. The header's "New X" button calls it (via
 * `useCreateFormToggle`) once the collapsed add form has opened.
 */
export function jumpToField(inputId: string) {
  const input = document.getElementById(inputId)
  // Optional-called: jsdom has no scrollIntoView, and a test that clicks "New X" should not need a stub.
  input?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
  input?.focus({ preventScroll: true })
}
