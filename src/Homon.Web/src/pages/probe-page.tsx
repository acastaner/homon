import { Link as RouterLink, useParams, useSearchParams } from 'react-router'

import { BackToDashboard } from '@/components/back-link'
import { LatencyChart } from '@/components/latency-chart'
import { StatusChip } from '@/components/status-chip'
import { ApiError } from '@/lib/api'
import { formatUptime } from '@/lib/format-uptime'
import { useProbeGroups } from '@/lib/probe-groups'
import {
  formatDuration,
  formatLatency,
  formatObservedAt,
  parseProbeRange,
  PROBE_RANGE_LABEL,
  PROBE_RANGES,
  useProbeHistory,
} from '@/lib/probe-detail'
import { useProbe } from '@/lib/probes'
import { readerDetail, readerFailureDetail } from '@/lib/reader-detail'
import { useSession } from '@/lib/session'
import { formatCheckedAt, messageChipWord, plotsLatency, PROBE_KIND_LABEL, type ProbeState } from '@/lib/status'
import { pageTitle, useDocumentTitle } from '@/lib/use-document-title'

// The plan-012 visual patterns, copied rather than imported — the design pass sanctioned this
// duplication for a shared *visual* pattern that is not yet a shared component (Slice E:
// "extract it once a third instance exists"). `weather-page.tsx` copies the same constants.
const H1 = 'text-[22px] font-semibold -tracking-[0.01em] sm:text-[26px]'
const PANEL = 'rounded-md border border-line bg-surface'
const SECTION_LABEL = 'text-[12px] font-semibold tracking-[0.12em] text-muted uppercase'
const TABLE_HEAD = 'text-[11.5px] font-semibold tracking-[0.08em] text-muted uppercase'
const TH = 'px-4 py-2 font-semibold'
const TD = 'px-4 py-3'
const TEXT_LINK = 'text-text underline decoration-line-strong underline-offset-[3px] hover:decoration-text'

/**
 * The range switch's buttons. `h-10` is the 40px tap-target floor `e2e/helpers.ts`'s
 * `expectTappable` enforces over every `<button>`; the `text-muted` / `border-line` pair is the
 * dashboard's own header button pair, so `e2e/contrast.spec.ts` has nothing new to police.
 */
const RANGE_BUTTON =
  'inline-flex h-10 items-center justify-center rounded-md border px-3 text-[13.5px] font-medium hover:border-line-strong hover:text-text'

/**
 * Copied from `dashboard-page.tsx`'s `detailClassName` (private there): the detail line's text
 * colour — `unstable`/`down` at 500 weight, `muted` otherwise.
 */
function detailClassName(state: ProbeState): string {
  if (state === 'down') {
    return 'font-medium text-down'
  }
  if (state === 'unstable') {
    return 'font-medium text-unstable'
  }
  return 'text-muted'
}

/**
 * One probe's page, reached from its name on the dashboard (plan 023): state and uptime, a large
 * latency graph for 24 hours, 7 days or 30 days, then — for an administrator only — how the probe
 * is configured, then the 50 most recent polls. Configuration sits above the polls because it is
 * short and answers "what is this probe?", where the polls are a long table.
 *
 * The history comes from the Reader-gated `/status/probes/{id}`, which never carries the host.
 * The configuration comes from the administrator-only `/probes/{id}` and is not even requested
 * for anyone else (D1), so a reader's browser never makes a call that would be refused.
 */
export function ProbePage() {
  const { id = '' } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const range = parseProbeRange(searchParams.get('range'))

  const { data: history, isError, error } = useProbeHistory(id, range)
  const session = useSession()
  const isAdministrator = session.data?.kind === 'administrator'

  useDocumentTitle(pageTitle(history?.name ?? 'Probe'))

  if (isError && error instanceof ApiError && error.status === 404) {
    return (
      <>
        <h1 className={`${H1} border-b border-line-strong pb-4`}>Probe not found</h1>
        <div className={`${PANEL} border-dashed border-line-strong px-4 py-3.5`}>
          <p className="text-[13.5px] text-muted">
            This probe no longer exists.{' '}
            <RouterLink to="/" className={TEXT_LINK}>
              Back to the dashboard
            </RouterLink>
          </p>
        </div>
      </>
    )
  }

  if (isError && history === undefined) {
    return (
      <div className={`${PANEL} px-4 py-3.5`}>
        <p className="text-[13.5px] text-muted">This probe could not be loaded.</p>
      </div>
    )
  }

  if (history === undefined) {
    return null
  }

  const shows = plotsLatency(history.kind)
  const totalPolls = history.latency.reduce((sum, bucket) => sum + bucket.polls, 0)
  // The same plain words the dashboard row uses (critique F5). No sparkline here, so an answering
  // probe says "Responding" without a figure — the chart below carries the figures.
  const detail = readerDetail(history)

  return (
    <>
      <BackToDashboard />

      <div className="flex flex-col gap-2 border-b border-line-strong pb-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <h1 className={H1}>{history.name}</h1>
          <StatusChip state={history.state} word={messageChipWord(history)} />
        </div>
        {/* Flat text, no per-value <span>, for the reason dashboard-page.tsx gives at its own
            "uptime, 30 days" line: the suites match a node's direct text, and nesting would
            make no element's own text equal the whole string. */}
        <p className="mono text-[13px] text-muted sm:text-sm">
          {formatUptime(history.uptimePercent)} uptime, 30 days · last check{' '}
          {formatCheckedAt(history.lastCheckedAt, new Date())}
        </p>
        {detail === null ? null : (
          <p title={history.detail ?? undefined} className={`text-[14px] ${detailClassName(history.state)}`}>
            {detail}
          </p>
        )}
        {history.message?.body == null ? null : (
          // Unclamped here: the server caps a reader-visible body at 2000 characters.
          <p className="text-[14px] break-words whitespace-pre-wrap text-muted">{history.message.body}</p>
        )}
      </div>

      {shows ? (
        <section aria-labelledby="probe-latency-heading" className="flex flex-col gap-3">
          <h2 id="probe-latency-heading" className={SECTION_LABEL}>
            Latency
          </h2>
          {/* aria-pressed is right HERE, unlike the dashboard's Arrange button: the buttons'
              names are stable ("7 days") and only which one is pressed changes. */}
          <div role="group" aria-label="Range" className="flex flex-wrap gap-2">
            {PROBE_RANGES.map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={option === range}
                onClick={() => {
                  // `replace`: the range is a view setting, not a navigation, so a reader who flips
                  // between ranges three times still gets back to the dashboard with one Back press.
                  setSearchParams(option === '24h' ? {} : { range: option }, { replace: true })
                }}
                className={`${RANGE_BUTTON} ${option === range ? 'border-line-strong text-text' : 'border-line text-muted'}`}
              >
                {PROBE_RANGE_LABEL[option]}
              </button>
            ))}
          </div>
          <div className={`${PANEL} p-4`}>
            <LatencyChart
              buckets={history.latency}
              bucketSeconds={history.bucketSeconds}
              rangeLabel={PROBE_RANGE_LABEL[range]}
              state={history.state}
            />
          </div>
          <p className="mono text-[13px] text-muted">
            {formatUptime(history.rangeUptimePercent)} uptime over the last {PROBE_RANGE_LABEL[range]} ·{' '}
            {totalPolls} {totalPolls === 1 ? 'check' : 'checks'}
          </p>
        </section>
      ) : null}

      {isAdministrator ? <ProbeConfiguration id={id} /> : null}

      <section aria-labelledby="probe-polls-heading" className="flex flex-col gap-3">
        <h2 id="probe-polls-heading" className={SECTION_LABEL}>
          Recent checks
        </h2>
        {history.recentObservations.length === 0 ? (
          <div className={`${PANEL} border-dashed border-line-strong px-4 py-3.5`}>
            <p className="text-[13.5px] text-muted">No checks yet.</p>
          </div>
        ) : (
          // The dashboard's fold (critique F15): a table from `lg` up, and below it the same
          // <table> with each row folded into two lines — result chip and time, then latency and
          // detail — instead of a table a phone had to scroll sideways. One markup, so the
          // `getByRole('row')` queries keep working; see dashboard-page.tsx's FOLD_TABLE.
          <div className={`${PANEL} overflow-hidden`}>
            <table aria-label="Recent checks" className="w-full border-collapse text-left max-lg:block">
              <thead className={`${TABLE_HEAD} max-lg:sr-only`}>
                <tr className="border-b border-line">
                  <th scope="col" className={TH}>
                    When
                  </th>
                  <th scope="col" className={TH}>
                    Result
                  </th>
                  {shows ? (
                    <th scope="col" className={`${TH} text-right`}>
                      Latency
                    </th>
                  ) : null}
                  <th scope="col" className={TH}>
                    Detail
                  </th>
                </tr>
              </thead>
              <tbody className="max-lg:block">
                {history.recentObservations.map((poll) => {
                  // A success needs no "HTTP 200" beside a Succeeded chip; a failure gets plain words.
                  const pollDetail =
                    poll.detail === null || (poll.succeeded && /^HTTP 2\d\d$/.test(poll.detail))
                      ? null
                      : poll.succeeded
                        ? poll.detail
                        : readerFailureDetail(poll.detail)

                  return (
                    <tr
                      key={poll.observedAt}
                      className="border-b border-line last:border-b-0 max-lg:grid max-lg:grid-cols-[auto_minmax(0,1fr)] max-lg:items-center max-lg:gap-x-3 max-lg:gap-y-1 max-lg:px-3.5 max-lg:py-3"
                    >
                      <td
                        className={`${TD} mono text-[13px] whitespace-nowrap text-muted max-lg:col-start-2 max-lg:row-start-1 max-lg:justify-self-end max-lg:p-0 max-lg:text-[12.5px]`}
                      >
                        {formatObservedAt(poll.observedAt)}
                      </td>
                      {/* The probe vocabulary's chip, not a bare "OK": glyph and word, the way
                          every other result in Homon reads. */}
                      <td className={`${TD} max-lg:col-start-1 max-lg:row-start-1 max-lg:p-0`}>
                        <StatusChip state={poll.succeeded ? 'up' : 'down'} word={poll.succeeded ? 'Succeeded' : 'Failed'} />
                      </td>
                      {shows ? (
                        <td className={`${TD} mono text-right text-[13px] max-lg:col-start-1 max-lg:row-start-2 max-lg:p-0 max-lg:text-left`}>
                          {poll.latencyMs === null ? '—' : formatLatency(poll.latencyMs)}
                        </td>
                      ) : null}
                      <td
                        title={pollDetail === poll.detail ? undefined : (poll.detail ?? undefined)}
                        className={`${TD} min-w-0 text-[14px] break-words text-muted max-lg:col-start-2 max-lg:row-start-2 max-lg:p-0 max-lg:text-[13.5px] ${shows ? '' : 'max-lg:col-span-2 max-lg:col-start-1'}`}
                      >
                        {pollDetail ?? ''}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  )
}

/**
 * The administrator's configuration block. A component of its own so that the two queries it
 * needs mount only for an administrator: `useProbeGroups` has no `enabled` switch, and a reader
 * must not make either call (D1).
 *
 * Never renders anything that could be a secret: a credential is the words "stored" or "not
 * set", and the API cannot send the secret anyway.
 */
function ProbeConfiguration({ id }: { id: string }) {
  const { data: probe, isError } = useProbe(id, { enabled: true })
  const { data: groups } = useProbeGroups()

  if (isError) {
    return (
      <section aria-labelledby="probe-configuration-heading" className="flex flex-col gap-3">
        <h2 id="probe-configuration-heading" className={SECTION_LABEL}>
          Configuration
        </h2>
        <div className={`${PANEL} px-4 py-3.5`}>
          <p className="text-[13.5px] text-muted">The configuration could not be loaded.</p>
        </div>
      </section>
    )
  }

  if (probe === undefined) {
    return null
  }

  const http = probe.kind === 'http' ? probe.http : null
  const groupNames = (groups ?? []).filter((group) => probe.groupIds.includes(group.id)).map((group) => group.name)

  const rows: { label: string; value: string; mono?: boolean }[] = [
    { label: 'Kind', value: PROBE_KIND_LABEL[probe.kind] },
    { label: probe.kind === 'message' ? 'Reporter' : 'Host', value: probe.host, mono: true },
  ]

  if (http !== null) {
    rows.push(
      { label: 'URL', value: `${http.useHttps ? 'https' : 'http'}://${probe.host}/${http.path}`, mono: true },
      { label: 'Method', value: http.method === 'get' ? 'GET' : 'HEAD' },
    )
  }

  rows.push(
    { label: 'Poll interval', value: `Every ${formatDuration(probe.pollIntervalSeconds)}` },
    {
      label: 'Failure threshold',
      value: probe.failureThreshold === 1 ? '1 poll' : `${String(probe.failureThreshold)} consecutive polls`,
    },
  )

  if (http !== null) {
    rows.push({ label: 'Timeout', value: `${String(http.timeoutSeconds)} s` })

    rows.push({
      label: 'Expected status',
      value:
        http.expectedStatusCode === null
          ? 'Any 2xx'
          : http.expectedStatusCodeNegate
            ? `Anything but ${String(http.expectedStatusCode)}`
            : String(http.expectedStatusCode),
    })

    if (http.expectedBodyText !== null && http.expectedBodyText !== '') {
      rows.push({
        label: 'Expected body',
        value: http.expectedBodyTextNegate
          ? `Does not contain "${http.expectedBodyText}"`
          : `Contains "${http.expectedBodyText}"`,
      })
    }

    if (http.useHttps) {
      rows.push({ label: 'TLS certificate', value: http.ignoreCertificateErrors ? 'Not validated' : 'Validated' })
    }

    rows.push({
      label: 'Credential',
      value:
        http.credential.type === 'bearer'
          ? http.credential.hasSecret
            ? 'Bearer token (stored)'
            : 'Bearer token (not set)'
          : http.credential.type === 'basic'
            ? `Basic, as ${http.credential.username ?? ''}`
            : 'None',
    })
  }

  rows.push(
    { label: 'Groups', value: groupNames.length === 0 ? 'None' : groupNames.join(', ') },
    { label: 'Paused', value: probe.isPaused ? 'Yes' : 'No' },
  )

  return (
    <section aria-labelledby="probe-configuration-heading" className="flex flex-col gap-3">
      <h2 id="probe-configuration-heading" className={SECTION_LABEL}>
        Configuration
      </h2>
      <dl className={`${PANEL} grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 px-4 py-3.5 text-[14px]`}>
        {rows.map((row) => (
          <div key={row.label} className="contents">
            <dt className="text-muted">{row.label}</dt>
            {/* `min-w-0` + `wrap-anywhere` rather than `break-words`: `overflow-wrap: break-word` does
                not lower an item's min-content, so in a `1fr` grid track an unbroken URL can hold the
                column open and push a phone sideways in a browser that honours that; `anywhere` does
                lower it. (Chromium at 412px wrapped it either way — see e2e/probe-page.spec.ts.) */}
            <dd className={row.mono ? 'mono min-w-0 wrap-anywhere' : 'min-w-0 wrap-anywhere'}>{row.value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-[13.5px] text-muted">
        <RouterLink to="/admin/probes" className={TEXT_LINK}>
          Edit under Admin → Probes
        </RouterLink>
      </p>
    </section>
  )
}
