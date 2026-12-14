import type { ProbeKind, ProbeState } from '@/lib/status'

/**
 * Plain words for the detail line readers see (critique F4, F5).
 *
 * The probe runners write their detail for an administrator — "HTTP 200", "ping: TimedOut",
 * "connection failed: No route to host" — and the dashboard used to show it verbatim to a
 * household that includes children and grandparents. This turns the shapes the runners are known
 * to write (`HttpProbeRunner`, `PingProbeRunner`, `ProbePoller`) into a sentence, and keeps the
 * code in brackets where it is the one thing an administrator glancing at the same screen needs.
 * Anything it does not recognise passes through unchanged: a new runner's wording is still shown,
 * just not translated, which beats inventing a meaning for it.
 *
 * Translated in the browser rather than on the server because the stored detail is also what the
 * administrator's own pages and the alert e-mails show, and those want the raw words.
 */
export function readerFailureDetail(detail: string): string {
  const http = /^HTTP (\d{3})(?: \(expected (not )?(\d{3})\))?$/.exec(detail)

  if (http !== null) {
    const code = Number(http[1])
    const what =
      code >= 500
        ? 'The service reported an error'
        : code >= 400
          ? 'The service refused the request'
          : code >= 300
            ? 'The service redirected somewhere else'
            : 'The service gave an unexpected answer'

    return `${what} (HTTP ${http[1]})`
  }

  if (detail.startsWith('ping: ')) {
    return detail === 'ping: TimedOut' ? 'No reply' : 'Not reachable'
  }

  const timeout = /^timeout after (\d+) s$/.exec(detail)

  if (timeout !== null) {
    return `No answer within ${timeout[1]} s`
  }

  if (detail === 'probe timed out') {
    return 'No answer in time'
  }

  if (detail.startsWith('connection failed:')) {
    return 'Could not connect'
  }

  if (detail.startsWith('TLS certificate error:')) {
    return 'Certificate problem'
  }

  if (detail.startsWith('body contained "') || detail.startsWith('body did not contain "')) {
    return 'The page did not look as expected'
  }

  if (detail.startsWith('credentials unreadable') || detail.startsWith('probe runner threw:')) {
    return 'The check could not run — the administrator needs to look'
  }

  return detail
}

/** `12 ms`, `1.3 s` — rounded for a reader, who wants "fast or slow", not the third digit. */
function roughLatency(ms: number): string {
  return ms < 1000 ? `${String(Math.max(1, Math.round(ms)))} ms` : `${(ms / 1000).toFixed(1)} s`
}

/**
 * The detail a dashboard row and the probe page's header show a reader.
 *
 * - A probe that is answering says so, with how fast: a ping probe used to leave the widest column
 *   empty (F4) and an HTTP one said "HTTP 200" (F5). The figure is the latest point of the 30-day
 *   sparkline — the mean of the most recent day that had a successful check — hence "about".
 * - A failing probe gets `readerFailureDetail`.
 * - Message probes are left alone: their detail is the reporter's own summary, written for the
 *   household by whoever wrote the script.
 * - Paused and never-checked probes say nothing; their chip already does.
 */
export function readerDetail(probe: {
  kind: ProbeKind
  state: ProbeState
  detail: string | null
  sparkline?: readonly number[]
}): string | null {
  if (probe.kind === 'message') {
    return probe.detail
  }

  if (probe.state === 'paused' || probe.state === 'unknown') {
    return null
  }

  const answering = probe.detail === null || /^HTTP 2\d\d$/.test(probe.detail)

  if (probe.state === 'up' || (probe.state === 'unstable' && answering)) {
    const latest = probe.sparkline?.at(-1)
    return latest === undefined ? 'Responding' : `Responding in about ${roughLatency(latest)}`
  }

  return probe.detail === null ? null : readerFailureDetail(probe.detail)
}
