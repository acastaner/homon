import { Link } from 'react-router'
import { ChevronLeft } from 'lucide-react'

/**
 * "‹ Admin" above every admin section page's title (critique F26): the SPA has no admin sidebar,
 * so without it the only way up from Admin → Probes was the banner or the browser's Back. One
 * component so every page says it the same way; the page editor points it at Pages instead.
 *
 * Named "Back to Admin" for assistive tech, not just "Admin": the banner already has a link
 * called "Admin", and two links with one name that go to the same place but sit in different
 * landmarks read as a duplicate. The visible word is still inside the name (WCAG 2.5.3), so
 * "click Admin" by voice still lands on it.
 */
export function AdminBackLink({ to = '/admin', label = 'Admin' }: { to?: string; label?: string }) {
  return (
    <Link
      to={to}
      aria-label={`Back to ${label}`}
      className="-ml-1 inline-flex min-h-8 w-fit items-center gap-1 rounded-md px-1 text-[13px] text-muted no-underline hover:text-text"
    >
      <ChevronLeft aria-hidden="true" size={14} strokeWidth={2} />
      {label}
    </Link>
  )
}
