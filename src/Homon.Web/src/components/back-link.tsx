import { ChevronLeft } from 'lucide-react'
import { Link as RouterLink } from 'react-router'

/**
 * "‹ Dashboard" above a reader sub-page's title: the probe page, the weather page and an
 * administrator-written page (critique F8). One component because three copies had already
 * started to drift. `h-10` is the 40px tap-target floor; `-ml-1` puts the chevron's optical edge
 * on the page's left edge instead of the icon box's. `-mb-6` because it is always a direct child
 * of app-shell's `<main>`, a `gap-8` column: it belongs to the title under it, 8px away, not 32px.
 */
export function BackToDashboard() {
  return (
    <RouterLink to="/" className="-mb-6 -ml-1 inline-flex h-10 w-fit items-center gap-1 text-[13.5px] text-muted no-underline hover:text-text">
      <ChevronLeft aria-hidden="true" className="size-4" />
      Dashboard
    </RouterLink>
  )
}
