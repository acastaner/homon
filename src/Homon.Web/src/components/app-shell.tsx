import { Lock } from 'lucide-react'
import { Link, Outlet, useLocation } from 'react-router'

import { RefreshIndicator } from '@/components/refresh-indicator'
import { ThemeToggle } from '@/components/theme-toggle'
import { useMeta } from '@/lib/meta'
import { useSession, useSignOut } from '@/lib/session'
import { useIsPhoneViewport } from '@/lib/use-media-query'

const NAV_ITEM = 'flex h-full items-center gap-1.5 border-b-2 text-[15px] font-medium no-underline'

/**
 * The page frame every route renders inside: a banner with the site navigation, the main
 * region, and a footer naming the release.
 *
 * Landmarks and accessible names are the contract with the tests — `getByRole('banner')`,
 * `getByRole('navigation', { name: 'Site' })`, `getByRole('main')` — and the design pass must
 * keep them. The outer `<div>` below is not a landmark-changing element (only
 * article/aside/main/nav/section strip a nested `<header>`'s implicit `banner` role), so it
 * is safe for layout only.
 *
 * **The banner is one row at every width** (docs/design-brief.md's Banner rule; critique F9). On a
 * phone the refresh control and "Signed in · Sign out" used to wrap the banner onto a second and
 * third row; they now move to the top of the page, right-aligned above the page header, which is
 * where the brief puts them. ONE instance, placed by `useIsPhoneViewport`, never a
 * `hidden`/`sm:flex` pair: jsdom applies no stylesheet, so both copies of a pair would resolve and
 * every strict-mode `getByRole`/`getByText` on them would throw. jsdom has no `matchMedia`, so the
 * unit suites always see the desktop placement.
 *
 * "Signed in", not "Signed in as {email}" (F20): this banner is on the household's screens too,
 * and the administrator's address is nothing a reader needs to read. The admin home says who.
 */
export function AppShell() {
  const session = useSession()
  const meta = useMeta()
  const signOut = useSignOut()
  const isPhone = useIsPhoneViewport()
  const { pathname } = useLocation()

  const inAdmin = pathname === '/admin' || pathname.startsWith('/admin/')
  const isAdministrator = session.data?.kind === 'administrator'

  const pageControls = (
    <div className="flex flex-wrap items-center justify-end gap-3">
      <RefreshIndicator />
      {session.data ? (
        <p className="flex items-center gap-2 text-[13px] text-muted">
          <span>Signed in</span>
          <button
            type="button"
            onClick={() => signOut.mutate()}
            disabled={signOut.isPending}
            className="inline-flex h-10 items-center justify-center rounded-md border border-line px-3 text-[13px] font-medium text-text hover:border-line-strong disabled:pointer-events-none disabled:opacity-50"
          >
            Sign out
          </button>
        </p>
      ) : null}
    </div>
  )

  return (
    <div className="flex min-h-screen flex-col bg-bg text-text">
      <header className="flex h-[52px] shrink-0 items-center gap-x-6 border-b border-line-strong bg-surface px-4 sm:h-14 sm:gap-x-8 sm:px-12">
        <p className="shrink-0">
          <Link to="/" className="text-[17px] font-bold no-underline sm:text-lg">
            Homon
          </Link>
        </p>
        <nav aria-label="Site" className="flex h-full items-center">
          <ul className="flex h-full list-none items-center gap-5 sm:gap-6">
            <li className="h-full">
              {/*
                Current on every reader page, not only on `/` (critique F7): the weather, probe
                and written pages are reached from the dashboard and belong to it, and a banner
                with nothing marked left a reader on them with no sense of where they were.
                `aria-current="page"` only on `/` itself; "true" says "you are within this" on the
                sub-pages without claiming the link points at the page on screen.
              */}
              <Link
                to="/"
                aria-current={pathname === '/' ? 'page' : inAdmin ? undefined : 'true'}
                className={`${NAV_ITEM} ${inAdmin ? 'border-transparent text-muted hover:text-text' : 'border-text text-text'}`}
              >
                Dashboard
              </Link>
            </li>
            <li className="h-full">
              {/*
                The padlock is the demotion for readers (critique F10): Admin is for one person,
                and a grandparent tapping it should expect a lock, not be surprised by a password
                form. Aria-hidden — the link's name stays "Admin" — and gone once signed in.
              */}
              <Link
                to="/admin"
                aria-current={inAdmin ? 'page' : undefined}
                className={`${NAV_ITEM} ${inAdmin ? 'border-text text-text' : 'border-transparent text-muted hover:text-text'}`}
              >
                Admin
                {isAdministrator ? null : <Lock aria-hidden="true" strokeWidth={2} className="size-3.5" />}
              </Link>
            </li>
          </ul>
        </nav>
        <div className="ml-auto flex shrink-0 items-center gap-3">
          {isPhone ? null : pageControls}
          <ThemeToggle />
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-[1240px] flex-1 flex-col gap-8 px-4 pt-5 pb-8 sm:gap-8 sm:px-8 sm:pt-8 sm:pb-12 xl:px-0">
        {/* -mb-4: it is the page header's own row, 16px above it rather than a whole section gap. */}
        {isPhone ? <div className="-mt-1 -mb-4">{pageControls}</div> : null}
        <Outlet />
      </main>
      <footer className="mono border-t border-line px-4 py-3.5 text-[12px] text-muted sm:px-12">
        <p>
          Homon {import.meta.env.VITE_APP_VERSION || 'dev'}
          {meta.data ? ` · API ${meta.data.release}` : null}
        </p>
      </footer>
    </div>
  )
}
