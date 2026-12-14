import { lazy, Suspense } from 'react'
import { Outlet, Route, Routes, useLocation } from 'react-router'

import { AppShell } from '@/components/app-shell'
import { RequireAdministrator } from '@/components/require-administrator'
import { DashboardPage } from '@/pages/dashboard-page'
import { PagePage } from '@/pages/page-page'
import { SignInPage } from '@/pages/sign-in-page'
import { ProbePage } from '@/pages/probe-page'
import { WeatherPage } from '@/pages/weather-page'

// The admin pages are code-split: the family never loads them, and every one of them is
// a table-and-form the dashboard bundle has no use for. Named exports everywhere else, so
// each lazy import maps the name onto the `default` React.lazy expects.
const AdminHomePage = lazy(() => import('@/pages/admin-home-page').then((m) => ({ default: m.AdminHomePage })))
const AdminProbesPage = lazy(() => import('@/pages/admin-probes-page').then((m) => ({ default: m.AdminProbesPage })))
const AdminProbeGroupsPage = lazy(() =>
  import('@/pages/admin-probe-groups-page').then((m) => ({ default: m.AdminProbeGroupsPage })),
)
const AdminLinksPage = lazy(() => import('@/pages/admin-links-page').then((m) => ({ default: m.AdminLinksPage })))
const AdminPagesPage = lazy(() => import('@/pages/admin-pages-page').then((m) => ({ default: m.AdminPagesPage })))
const AdminPageEditorPage = lazy(() =>
  import('@/pages/admin-page-editor-page').then((m) => ({ default: m.AdminPageEditorPage })),
)
const AdminReportersPage = lazy(() =>
  import('@/pages/admin-reporters-page').then((m) => ({ default: m.AdminReportersPage })),
)
const AdminApiKeysPage = lazy(() => import('@/pages/admin-api-keys-page').then((m) => ({ default: m.AdminApiKeysPage })))
const AdminWeatherPage = lazy(() => import('@/pages/admin-weather-page').then((m) => ({ default: m.AdminWeatherPage })))
const AdminAlertsPage = lazy(() => import('@/pages/admin-alerts-page').then((m) => ({ default: m.AdminAlertsPage })))
const AdminTempoPage = lazy(() => import('@/pages/admin-tempo-page').then((m) => ({ default: m.AdminTempoPage })))

/**
 * The route table. Everything lives under one `AppShell` (header, main, footer); the admin
 * subtree is additionally gated by `RequireAdministrator`, which renders a sign-in prompt in
 * place rather than redirecting — the URL a person typed is the URL they should keep.
 */
export default function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<DashboardPage />} />
        <Route path="pages/:slug" element={<PagePage />} />
        {/* A reader route, so statically imported like the dashboard and the pages view —
            only the admin subtree is code-split. Reached from the dashboard's Weather
            widget, not from the banner, whose two-item navigation must stay one row on a
            phone (docs/design-brief.md, Shell). */}
        <Route path="weather" element={<WeatherPage />} />
        {/* A reader route, statically imported; reached from a dashboard row's name (plan 023). */}
        <Route path="probes/:id" element={<ProbePage />} />
        <Route path="admin/sign-in" element={<SignInPage />} />
        <Route
          path="admin"
          element={
            <RequireAdministrator>
              <Suspense fallback={null}>
                <AdminOutlet />
              </Suspense>
            </RequireAdministrator>
          }
        >
          <Route index element={<AdminHomePage />} />
          <Route path="probes" element={<AdminProbesPage />} />
          <Route path="probe-groups" element={<AdminProbeGroupsPage />} />
          <Route path="links" element={<AdminLinksPage />} />
          <Route path="pages" element={<AdminPagesPage />} />
          <Route path="pages/new" element={<AdminPageEditorPage />} />
          <Route path="pages/:id" element={<AdminPageEditorPage />} />
          <Route path="reporters" element={<AdminReportersPage />} />
          <Route path="api-keys" element={<AdminApiKeysPage />} />
          <Route path="weather" element={<AdminWeatherPage />} />
          <Route path="alerts" element={<AdminAlertsPage />} />
          <Route path="tempo" element={<AdminTempoPage />} />
        </Route>
        {/* An unknown path is the dashboard, not a bare 404: on a home dashboard there is nothing
            better to show, and a stale bookmark should land somewhere useful. But it says so
            (critique F17) — silently showing the dashboard at /nas-old made a mistyped or stale
            link look like it had worked. */}
        <Route
          path="*"
          element={
            <>
              <UnknownRouteNotice />
              <DashboardPage />
            </>
          }
        />
      </Route>
    </Routes>
  )
}

/** The admin subtree's outlet, wrapped so `RequireAdministrator` has a single child to gate. */
function AdminOutlet() {
  return <Outlet />
}

/**
 * The one line above the dashboard when the address matched nothing. A plain panel in the
 * empty-state treatment, not role="alert": nothing went wrong that the reader must act on, and
 * role="status" in this app belongs to the session check.
 */
function UnknownRouteNotice() {
  const { pathname } = useLocation()

  return (
    <p className="rounded-md border border-dashed border-line-strong bg-surface px-4 py-3 text-[13.5px] text-muted">
      There is no page at <span className="mono break-all text-text">{pathname}</span>, so here is the dashboard
      instead.
    </p>
  )
}
