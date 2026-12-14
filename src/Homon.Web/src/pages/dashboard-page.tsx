import { useState, type MouseEvent, type ReactNode } from 'react'
import { Check, ChevronRight, CircleHelp, Pause, TriangleAlert, X } from 'lucide-react'
import { Link as RouterLink } from 'react-router'

import { CollapsibleSection } from '@/components/collapsible-section'
import { Sparkline } from '@/components/sparkline'
import { StatusChip } from '@/components/status-chip'
import { TempoSectionBody } from '@/components/tempo-day-band'
import { ApiError } from '@/lib/api'
import { useCollapsedSections } from '@/lib/collapsed-sections'
import { formatUptime } from '@/lib/format-uptime'
import { useLinks } from '@/lib/links'
import { usePublishedPages } from '@/lib/pages'
import { readerDetail } from '@/lib/reader-detail'
import { orderSections, useSectionOrder } from '@/lib/section-order'
import {
  dashboardSections,
  formatCheckedAt,
  messageChipWord,
  plotsLatency,
  summariseProbeStates,
  useStatus,
  type DashboardSection,
  type ProbeState,
  type StatusProbe,
  type StatusTotals,
} from '@/lib/status'
import { useTempo } from '@/lib/tempo'
import { useIsPhoneViewport } from '@/lib/use-media-query'
import { useDocumentTitle, pageTitle } from '@/lib/use-document-title'
import {
  formatForecastDay,
  formatHighLow,
  HIGH_LOW_LABEL,
  unitSymbol,
  useWeather,
  weatherConditionIcon,
  WEATHER_CONDITION_LABEL,
  windUnit,
  type Weather,
} from '@/lib/weather'

/** The row tint / paused hatch utilities from index.css, keyed by state (docs/design-
 * brief.md's Status chip component rule — "Row" column of the state table). */
function rowStateClassName(state: ProbeState): string {
  switch (state) {
    case 'down':
      return 'row-tint-down'
    case 'unstable':
      return 'row-tint-unstable'
    case 'paused':
      return 'row-paused'
    default:
      return ''
  }
}

/** The detail cell's text colour — `unstable`/`down` at 500 weight, `muted` otherwise
 * (docs/design-brief.md's Status chip component rule). */
function detailClassName(state: ProbeState): string {
  if (state === 'down') {
    return 'font-medium text-down'
  }
  if (state === 'unstable') {
    return 'font-medium text-unstable'
  }
  return 'text-muted'
}


const PANEL = 'rounded-md border border-line bg-surface'

/**
 * The page-level Reorder controls at the foot of the page. `h-10` is the 40px tap-target floor `e2e/helpers.ts`'s
 * `expectTappable` enforces over every <button> on `/` — `e2e/refresh.spec.ts` runs it on this very
 * page. Not cosmetic; do not shrink it. The `text-muted` / `border-line` pair is the one the stat
 * strip beside it already uses, which is what keeps `e2e/contrast.spec.ts` (axe's `color-contrast`
 * over this page, both schemes) green without a new token.
 */
const HEADER_BUTTON =
  'inline-flex h-10 shrink-0 items-center justify-center rounded-md border border-line px-3 text-[13.5px] font-medium text-muted hover:border-line-strong hover:text-text disabled:pointer-events-none disabled:opacity-50'

/**
 * One dashboard section, whatever it holds — a probe group, the ungrouped rest, Links, Pages,
 * Weather. Everything the page renders goes through this list so that ordering
 * (`lib/section-order.ts`) has one flat thing to permute, rather than four hard-coded JSX blocks in
 * a fixed sequence.
 *
 * An array, not a map keyed by id: the ordering algebra consumes a list, nothing here ever wants one
 * section by id (the only lookups are "what is above me" and "what is below me", which are
 * `ordered[index - 1]` and `ordered[index + 1]`), and the conditional Pages section is an array
 * spread rather than a `present` flag every consumer would have to remember to honour.
 *
 * Declared here and not in `lib/status.ts` because it holds a `ReactNode`, and that module is
 * React-free.
 */
interface SectionSlot {
  id: string
  headingId: string
  /** What the <h2> says. May carry a suffix — see `label`. */
  heading: string
  /** The stable name the move buttons are addressed by. Differs from `heading` for Weather only. */
  label: string
  /** Shown beside the heading while collapsed. Probe sections only. */
  summary?: string
  /** Quiet text at the right of the header row. Tempo's "Paris time" only. */
  meta?: string
  body: ReactNode
}

/** The id of a probe's row in one section — what the verdict line's names jump to. */
function probeRowId(sectionId: string, probeId: string): string {
  return `probe-row-${sectionId}-${probeId}`
}

/*
 * The probe table's two layouts, in CSS only (critique F1). From `lg` up it is the brief's table —
 * `table-fixed` over one shared <colgroup>, so every section's Detail column starts at the same x
 * however long its own names are (F3). Below `lg` the very same <table> folds each row into the
 * brief's two lines: name and chip, then detail · uptime · 60×18 sparkline, with the header row
 * kept for screen readers only and Checked dropped.
 *
 * ONE markup for both rather than a <ul> on phone, deliberately: every unit and Playwright query
 * on this page addresses rows and cells (`getByRole('row', { name })`, the "30 days" cell by
 * index), and a second, phone-only structure would have split each of them in two. Playwright
 * computes roles from the element, not from its CSS `display`, so the rows stay rows.
 * `lib/use-media-query.ts`'s PHONE_MEDIA_QUERY is the same breakpoint as these `max-lg:` utilities.
 */
const FOLD_TABLE = 'w-full border-collapse text-left max-lg:block lg:table-fixed'
const FOLD_ROW =
  'scroll-mt-6 border-t border-line max-lg:grid max-lg:min-h-[60px] max-lg:grid-cols-[minmax(0,1fr)_auto_6rem] max-lg:items-center max-lg:gap-x-3 max-lg:gap-y-1 max-lg:px-3.5 max-lg:py-3 max-lg:first:border-t-0'
const CELL = 'px-4 py-3 max-lg:p-0'

/**
 * The probe table, or the "No probes yet" onboarding panel, lifted into a function so the slot list
 * below stays readable. A plain function and not a component: there is no new component identity
 * for React to reconcile across a reorder.
 */
function probeSectionBody(section: DashboardSection, now: Date, isPhone: boolean): ReactNode {
  if (section.probes.length === 0) {
    return (
      <div className={`${PANEL} border-dashed border-line-strong px-4 py-3.5`}>
        <p className="text-[13.5px] text-muted">
          No probes yet. An administrator adds them under{' '}
          <RouterLink to="/admin/probes" className="text-text underline decoration-line-strong underline-offset-[3px] hover:decoration-text">
            Admin → Probes
          </RouterLink>
          .
        </p>
      </div>
    )
  }

  return (
    // overflow-hidden, not overflow-x-auto: neither layout can be wider than the panel any more
    // (fixed layout never grows past 100%, and the fold is a grid), and it clips the tinted rows to
    // the panel's 6px corners.
    <div className={`${PANEL} overflow-hidden`}>
      <table className={FOLD_TABLE}>
        <colgroup>
          <col className="w-[132px]" />
          <col className="w-[26%]" />
          <col />
          <col className="w-24" />
          {/* 120px, not the brief's 92px: under `table-fixed` the width includes the cell's 16px
              padding each side, and 92 left an 88px sparkline running into Last check. */}
          <col className="w-[120px]" />
          <col className="w-[120px]" />
        </colgroup>
        <thead className="max-lg:sr-only">
          <tr className="text-[11.5px] font-semibold tracking-[0.08em] text-muted uppercase">
            <th scope="col" className="px-4 py-2 font-semibold">
              Status
            </th>
            <th scope="col" className="px-4 py-2 font-semibold">
              Service
            </th>
            <th scope="col" className="px-4 py-2 font-semibold">
              Detail
            </th>
            <th scope="col" className="px-4 py-2 text-right font-semibold">
              Uptime
            </th>
            <th scope="col" className="px-4 py-2 font-semibold">
              30 days
            </th>
            <th scope="col" className="px-4 py-2 font-semibold">
              Last check
            </th>
          </tr>
        </thead>
        <tbody className="max-lg:block">
          {section.probes.map((probe) => {
            const detail = readerDetail(probe)

            return (
              <tr key={probe.id} id={probeRowId(section.id, probe.id)} className={`${FOLD_ROW} ${rowStateClassName(probe.state)}`}>
                <td className={`${CELL} max-lg:col-start-3 max-lg:row-start-1 max-lg:justify-self-end`}>
                  {/*
                    A message probe borrows the chip's glyphs and colours under the vocabulary
                    docs/design-brief.md set aside for backup outcomes — Succeeded / Warning / Failed
                    — via the `word` prop that component has been carrying for exactly this since
                    plan 012. The word comes from what the reporter claimed, not from the colour: a
                    reporter that claimed nothing has "Reported" to say for itself, not "Succeeded".
                  */}
                  <StatusChip state={probe.state} word={messageChipWord(probe)} />
                </td>
                {/*
                  The name is a link to the probe's own page (plan 023, D9). Its text is exactly the
                  name, so every unit and e2e row/name query is unaffected, and the colour pair is the
                  one Links already uses, so contrast is unaffected too.
                */}
                <td className={`${CELL} min-w-0 text-[15px] font-semibold break-words max-lg:col-span-2 max-lg:col-start-1 max-lg:row-start-1 max-lg:text-[15.5px]`}>
                  <RouterLink
                    to={`/probes/${probe.id}`}
                    className="text-text underline decoration-line-strong underline-offset-[3px] hover:decoration-text"
                  >
                    {probe.name}
                  </RouterLink>
                </td>
                <td
                  className={`${CELL} min-w-0 text-[14px] break-words max-lg:col-start-1 max-lg:row-start-2 max-lg:text-[13.5px] ${detailClassName(probe.state)}`}
                >
                  {/* What a reader can act on, in plain words (lib/reader-detail.ts, F4/F5); the
                      runner's own words stay one hover away for the administrator. */}
                  {detail === null ? null : <span title={probe.detail ?? undefined}>{detail}</span>}
                  {/*
                    The reporter's own words, and only when its reporter is reader-visible — the
                    server sends null otherwise and caps what it does send at 2000 characters (plan
                    021, Decision 11). No colour of its own: it inherits the cell's, so this adds no
                    new text-on-tint pair for e2e/contrast.spec.ts to police. Clamped to three lines
                    because even 2000 characters would make one row taller than the panel.
                  */}
                  {probe.message?.body != null ? (
                    <span className="mt-1 block line-clamp-3 break-words whitespace-pre-wrap text-[13px]">
                      {probe.message.body}
                    </span>
                  ) : null}
                </td>
                <td className={`${CELL} mono text-right text-[14px] max-lg:col-start-2 max-lg:row-start-2 max-lg:text-[13px]`}>
                  {formatUptime(probe.uptimePercent)}
                </td>
                <td className={`${CELL} max-lg:col-start-3 max-lg:row-start-2 max-lg:justify-self-end`}>
                  {plotsLatency(probe.kind) ? (
                    <Sparkline samples={probe.sparkline} state={probe.state} size={isPhone ? 'inline' : 'table'} />
                  ) : null}
                </td>
                <td className={`${CELL} text-[13px] text-muted max-lg:hidden`}>{formatCheckedAt(probe.lastCheckedAt, now)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/** The weather panel and its four states: not configured, temporarily unavailable, loaded, loading. */
function weatherSectionBody(
  weather: Weather | null | undefined,
  isWeatherError: boolean,
  weatherError: unknown,
): ReactNode {
  if (weather === null) {
    return (
      <div className={`${PANEL} border-dashed border-line-strong px-4 py-3.5`}>
        <p className="text-[13.5px] text-muted">
          No weather location yet — an administrator sets it under Admin →{' '}
          <RouterLink to="/admin/weather" className="text-text underline decoration-line-strong underline-offset-[3px] hover:decoration-text">
            Weather
          </RouterLink>
        </p>
      </div>
    )
  }

  if (isWeatherError && weatherError instanceof ApiError && weatherError.status === 503) {
    return (
      <div className={`${PANEL} px-4 py-3.5`}>
        <p className="text-[13.5px] text-muted">Weather is temporarily unavailable.</p>
      </div>
    )
  }

  if (!weather) {
    return null
  }

  const CurrentIcon = weatherConditionIcon(weather.current.condition)

  return (
    <div className={PANEL}>
      {/* One link wraps the data and stops short of the attribution below it: nesting the
          Open-Meteo anchor inside this one would be invalid HTML, and the credit has to stay
          independently reachable. The accessible name says where it goes, not what it shows. */}
      <RouterLink
        to="/weather"
        aria-label={weather.place ? `Weather for ${weather.place}, full forecast` : 'Weather, full forecast'}
        className="block rounded-md p-4 no-underline hover:bg-bg"
      >
        <div className="flex items-start gap-3.5 pb-3">
          <CurrentIcon aria-hidden="true" strokeWidth={1.5} className="size-10 shrink-0 text-muted" />
          <div className="flex flex-col gap-0.5">
            <p className="flex flex-wrap items-baseline gap-x-3">
              <span className="mono text-[28px] leading-none font-medium sm:text-[30px]">
                {Math.round(weather.current.temperature)}
                {unitSymbol(weather.units)}
              </span>
              {/* Today's extremes in the one high/low format (critique F12), labelled once
                  here for a screen reader; the current temperature beside it carries the unit. */}
              <span title={HIGH_LOW_LABEL} className="mono text-[17px] leading-none font-medium text-muted">
                <span className="sr-only">{HIGH_LOW_LABEL}: </span>
                {formatHighLow(weather.today.high, weather.today.low)}
              </span>
            </p>
            <p className="text-[14px] text-muted">
              {WEATHER_CONDITION_LABEL[weather.current.condition]} · Wind{' '}
              {Math.round(weather.current.windSpeed)} {windUnit(weather.units)} · Feels like{' '}
              {Math.round(weather.current.apparentTemperature)}
              {unitSymbol(weather.units)}
            </p>
          </div>
          <ChevronRight aria-hidden="true" strokeWidth={2} className="ml-auto size-[18px] shrink-0 text-muted" />
        </div>
        <ul className="divide-y divide-line">
          {/* The widget shows three days, not all seven: the forecast grew with plan 020 and
              this panel is a glance, not the page behind it. */}
          {weather.forecast.slice(0, 3).map((day) => {
            const DayIcon = weatherConditionIcon(day.condition)
            return (
              <li key={day.date} className="flex items-center gap-2.5 py-2 text-[14px]">
                <span className="w-10 text-muted">{formatForecastDay(day.date)}</span>
                <DayIcon aria-hidden="true" strokeWidth={1.75} className="size-5 shrink-0 text-muted" />
                <span>{WEATHER_CONDITION_LABEL[day.condition]}</span>
                <span className="mono ml-auto font-medium">{formatHighLow(day.high, day.low)}</span>
              </li>
            )
          })}
        </ul>
      </RouterLink>
      <p className="px-4 pb-3.5 text-[12.5px] text-muted">
        Weather data by{' '}
        <a
          href="https://open-meteo.com/"
          target="_blank"
          rel="noopener noreferrer"
          className="text-text underline decoration-line-strong underline-offset-[3px] hover:decoration-text"
        >
          Open-Meteo.com
        </a>
      </p>
    </div>
  )
}

/** `NAS`, `NAS and Router`, `NAS, Router and Printer` — names as links to their rows. */
function NameList({ probes, onJump }: { probes: readonly StatusProbe[]; onJump: (probe: StatusProbe, event: MouseEvent<HTMLAnchorElement>) => void }) {
  return probes.map((probe, index) => (
    <span key={probe.id}>
      {index === 0 ? '' : index === probes.length - 1 ? ' and ' : ', '}
      <a
        href={`#probe-${probe.id}`}
        onClick={(event) => onJump(probe, event)}
        className="underline decoration-current/50 underline-offset-[3px] hover:decoration-current"
      >
        {probe.name}
      </a>
    </span>
  ))
}

const VERDICT_LINE = 'flex items-start gap-2 text-[18px] leading-snug font-semibold sm:text-[20px]'
const VERDICT_GLYPH = 'mt-[3px] size-5 shrink-0 sm:mt-1'

/**
 * The answer to "is anything broken?", before anything else on the page (critique F2): the
 * two-second, across-the-room test in PRODUCT.md. Glyph and word in the status colour, never colour
 * alone; each failing probe named, linking to its row, because a down probe in the fourth section
 * can sit a long scroll below the fold. The tint is the brief's own row tint, so the down/unstable
 * text pair on it is one e2e/contrast.spec.ts already measures on the rows.
 *
 * Counted over `status.probes`, like the stat strip — a probe shared by two groups is one probe.
 * Nothing at all with zero probes: the Services section's own onboarding panel says it better.
 */
function Verdict({
  probes,
  totals,
  onJump,
}: {
  probes: readonly StatusProbe[]
  totals: StatusTotals
  onJump: (probe: StatusProbe, event: MouseEvent<HTMLAnchorElement>) => void
}) {
  if (probes.length === 0) {
    return null
  }

  const down = probes.filter((probe) => probe.state === 'down')
  const unstable = probes.filter((probe) => probe.state === 'unstable')

  if (down.length > 0 || unstable.length > 0) {
    return (
      <div
        id="dashboard-verdict"
        className={`flex flex-col gap-1.5 rounded-md border px-4 py-3 ${
          down.length > 0 ? 'row-tint-down border-down/40' : 'row-tint-unstable border-unstable/40'
        }`}
      >
        {down.length > 0 ? (
          <p className={`${VERDICT_LINE} text-down`}>
            <X aria-hidden="true" strokeWidth={2.5} className={VERDICT_GLYPH} />
            <span>
              {down.length} down: <NameList probes={down} onJump={onJump} />
            </span>
          </p>
        ) : null}
        {unstable.length > 0 ? (
          <p className={`${VERDICT_LINE} text-unstable`}>
            <TriangleAlert aria-hidden="true" strokeWidth={2.5} className={VERDICT_GLYPH} />
            <span>
              {unstable.length} unstable: <NameList probes={unstable} onJump={onJump} />
            </span>
          </p>
        ) : null}
      </div>
    )
  }

  // Nothing down and nothing unstable. What is left is up, not yet checked, or paused.
  const notUp = [
    totals.unknown > 0 ? `${String(totals.unknown)} not checked yet` : null,
    totals.paused > 0 ? `${String(totals.paused)} paused` : null,
  ].filter((part) => part !== null)

  const [Glyph, colour, text] =
    totals.up > 0
      ? [Check, 'text-up', notUp.length === 0 ? `All ${String(totals.up)} up` : `${String(totals.up)} up, nothing down`]
      : totals.unknown > 0
        ? [CircleHelp, 'text-unknown', 'Waiting for the first checks']
        : [Pause, 'text-muted', `All ${String(totals.paused)} paused`]
  const tail = totals.up > 0 ? notUp : totals.unknown > 0 && totals.paused > 0 ? [`${String(totals.paused)} paused`] : []

  return (
    <p id="dashboard-verdict" className={`${VERDICT_LINE} flex-wrap`}>
      <span className={`inline-flex items-start gap-2 ${colour}`}>
        <Glyph aria-hidden="true" strokeWidth={2.5} className={VERDICT_GLYPH} />
        {text}
      </span>
      {tail.length === 0 ? null : <span className="text-[15px] font-normal text-muted sm:text-base sm:leading-8">· {tail.join(' · ')}</span>}
    </p>
  )
}

/**
 * `5 up · 1 unstable · 1 down · 1 paused · 99.44% uptime, 30 days` — the brief's stat strip:
 * mono values in `text`, `muted` labels, and the unstable and down values in their status colours
 * when they are not zero (a red "0" reads as an alarm). Every probe counts once, however many
 * groups hold it. The unit suite reads this line through its whole `textContent`, which is what
 * lets the values be their own elements (the earlier `getByText` matcher could only see a node's
 * direct text, and kept this line one colour).
 */
function StatValue({ count, colour }: { count: number; colour: string }) {
  return <span className={count > 0 ? `font-semibold ${colour}` : 'text-text'}>{count}</span>
}

function StatStrip({ totals }: { totals: StatusTotals }) {
  return (
    <p className="mono text-[13px] text-muted sm:text-sm">
      <StatValue count={totals.up} colour="text-text" /> up · <StatValue count={totals.unstable} colour="text-unstable" /> unstable ·{' '}
      <StatValue count={totals.down} colour="text-down" /> down · <StatValue count={totals.paused} colour="text-text" /> paused ·{' '}
      <span className="text-text">{formatUptime(totals.uptimePercent)}</span> uptime, 30 days
    </p>
  )
}

/**
 * Moves Weather up to sit right after Tempo (or first, with no Tempo) on a phone — see the
 * comment at `knownSectionIds`. Works on ids and on slots alike; desktop gets the list untouched.
 */
function idOf(item: string | { id: string }): string {
  return typeof item === 'string' ? item : item.id
}

function withWeatherFirstOnPhone<T extends string | { id: string }>(items: readonly T[], isPhone: boolean): T[] {
  const weather = items.find((item) => idOf(item) === 'weather')

  if (!isPhone || weather === undefined) {
    return [...items]
  }

  const rest = items.filter((item) => item !== weather)
  const at = rest.findIndex((item) => idOf(item) !== 'tempo')

  return at === -1 ? [...rest, weather] : [...rest.slice(0, at), weather, ...rest.slice(at)]
}

/**
 * The family's page: a stat strip and a one-line verdict, then every section in the order this browser's reader put them
 * in — one per probe group, the ungrouped rest when there is one, Links, Pages when anything is
 * published, and Weather. `dashboardSections` decides the probe split and the labels;
 * `lib/section-order.ts` decides the sequence and remembers it.
 */
export function DashboardPage() {
  useDocumentTitle(pageTitle('Dashboard'))

  const status = useStatus()
  const isPhone = useIsPhoneViewport()
  const sections = dashboardSections(status.data, { phone: isPhone })
  const totals = status.data?.totals
  const now = new Date()
  // Five minutes, not the status board's thirty seconds: links and pages change only when an
  // administrator edits them. The banner's Refresh button covers the impatient case.
  const { data: links = [] } = useLinks({ refetchInterval: 5 * 60 * 1000, refetchOnWindowFocus: true })
  const { data: pages = [] } = usePublishedPages({ refetchInterval: 5 * 60 * 1000, refetchOnWindowFocus: true })
  const { data: weather, isError: isWeatherError, error: weatherError } = useWeather()
  const tempo = useTempo()
  // Present only with data in hand or on a 503 (spec OQ-3). Absent on 204 (the module is off), while
  // the first answer is pending — a household not on Tempo must never see a section flash in and out
  // on every load — and on any other error with nothing held, because a 500 or a dropped connection
  // cannot say whether the module is on. With data held, a failed refetch keeps showing it.
  const isTempoUnavailable = tempo.isError && tempo.error instanceof ApiError && tempo.error.status === 503
  const showsTempo = (tempo.data !== undefined && tempo.data !== null) || (tempo.data === undefined && isTempoUnavailable)

  const { collapsed, toggle } = useCollapsedSections()
  const { order, swap, reset } = useSectionOrder()

  // Arrange mode is deliberately NOT persisted: it is a mode you are in, not a preference you hold.
  // A browser that reopened the dashboard mid-arrangement would greet a reader who only wanted to
  // know whether the NAS is up with two extra controls on every section.
  const [isArranging, setIsArranging] = useState(false)

  // Every id that CAN be a section, in natural order — not only what is on screen right now.
  // `pages` vanishes when nothing is published and `ungrouped` vanishes when every probe is grouped
  // (plan 019), and neither pruning (lib/collapsed-sections.ts) nor ordering (lib/section-order.ts)
  // may forget a reader's choice because a section is temporarily absent.
  //
  // Built from `status.data.groups` with 'ungrouped' as a LITERAL, deliberately not from `sections`:
  // `sections` no longer contains the ungrouped section when it is empty, so deriving this from it
  // would drop 'ungrouped' from the prune list and wipe that section's remembered collapse and
  // order slot on the very next press of any other section's control. `null` until /status has
  // answered — see lib/collapsed-sections.ts for why pruning early is destructive.
  //
  // On a phone Weather comes second, straight after Tempo (critique F13): it is the other thing a
  // reader opens the page for, and at the bottom it sat some 1500px down. The verdict line above the
  // sections already answers "is anything broken?", so the services lose nothing by moving below
  // it. It is the NATURAL order that changes, not a stored one, so a reader's own arrangement still
  // wins on any screen.
  const knownSectionIds =
    status.data === undefined
      ? null
      : withWeatherFirstOnPhone(
          ['tempo', ...status.data.groups.map((group) => group.id), 'ungrouped', 'links', 'pages', 'weather'],
          isPhone,
        )

  const slots: SectionSlot[] = [
    // First in the natural order, as the Tempo artboard draws it above Services (spec OQ-1): a
    // household switches it on to notice a Red day from across the room. Absent like Pages when
    // there is nothing to show, which is why 'tempo' heads `knownSectionIds` above — a reader's
    // collapse and order for it survive the module being switched off for a while.
    ...(showsTempo
      ? [
          {
            id: 'tempo',
            headingId: 'tempo-heading',
            heading: 'Tempo',
            label: 'Tempo',
            meta: 'Paris time',
            body: (
              <TempoSectionBody
                tempo={tempo.data ?? null}
                receivedAt={tempo.dataUpdatedAt}
                onDayEnded={() => void tempo.refetch()}
              />
            ),
          },
        ]
      : []),
    ...sections.map((section) => ({
      id: section.id,
      headingId: section.headingId,
      heading: section.heading,
      label: section.heading,
      summary: summariseProbeStates(section.probes),
      body: probeSectionBody(section, now, isPhone),
    })),
    {
      id: 'links',
      headingId: 'links-heading',
      heading: 'Links',
      label: 'Links',
      body:
        links.length === 0 ? (
          <div className={`${PANEL} border-dashed border-line-strong px-4 py-3.5`}>
            <p className="text-[13.5px] text-muted">
              No links yet. An administrator adds them under Admin →{' '}
              <RouterLink to="/admin/links" className="text-text underline decoration-line-strong underline-offset-[3px] hover:decoration-text">
                Links
              </RouterLink>
            </p>
          </div>
        ) : (
          <ul className={`${PANEL} divide-y divide-line px-4`}>
            {links.map((link) => (
              <li key={link.id} className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-baseline sm:gap-3">
                <a
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${link.title} (opens in a new tab)`}
                  className="text-[15px] font-semibold text-text underline decoration-line-strong underline-offset-[3px] hover:decoration-text"
                >
                  {link.title}
                </a>
                {link.description ? <span className="text-[14px] text-muted">{link.description}</span> : null}
              </li>
            ))}
          </ul>
        ),
    },
    // Absent entirely when nothing is published, exactly as before — which is why 'pages' stays in
    // `knownSectionIds` above, so its slot in the stored order survives the absence.
    ...(pages.length > 0
      ? [
          {
            id: 'pages',
            headingId: 'pages-heading',
            heading: 'Pages',
            label: 'Pages',
            body: (
              <ul className={`${PANEL} divide-y divide-line px-4`}>
                {pages.map((page) => (
                  <li key={page.slug} className="py-2.5">
                    <RouterLink
                      to={`/pages/${page.slug}`}
                      className="text-[15px] font-semibold text-text underline decoration-line-strong underline-offset-[3px] hover:decoration-text"
                    >
                      {page.title}
                    </RouterLink>
                  </li>
                ))}
              </ul>
            ),
          },
        ]
      : []),
    {
      id: 'weather',
      headingId: 'weather-heading',
      heading: `Weather${weather?.place ? ` · ${weather.place}` : ''}`,
      // NOT the heading: that carries the configured place, which is household data.
      label: 'Weather',
      body: weatherSectionBody(weather, isWeatherError, weatherError),
    },
  ]

  const ordered = orderSections(withWeatherFirstOnPhone(slots, isPhone), order)

  // The verdict's names jump to the probe's row in the first section on screen that holds it,
  // opening that section first when the reader had folded it away — a link to a hidden row would
  // do nothing at all. Focus goes to the row's name link, so a keyboard user lands where they
  // were sent.
  function jumpToProbe(probe: StatusProbe, event: MouseEvent<HTMLAnchorElement>) {
    const slot = ordered.find((candidate) => sections.some((section) => section.id === candidate.id && section.probes.includes(probe)))

    if (slot === undefined) {
      return
    }

    event.preventDefault()

    if (collapsed.has(slot.id)) {
      toggle(slot.id, knownSectionIds)
    }

    window.requestAnimationFrame(() => {
      const row = document.getElementById(probeRowId(slot.id, probe.id))
      row?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      row?.querySelector('a')?.focus({ preventScroll: true })
    })
  }

  return (
    <>
      <div className="flex flex-col gap-2 border-b border-line-strong pb-4 sm:flex-row sm:items-baseline sm:justify-between sm:gap-8">
        {/* The <h1> keeps its own text and nothing else — e2e/layout.spec.ts and e2e/admin.spec.ts
            both match `heading, level: 1, name: 'Dashboard'` exactly. */}
        <h1 className="text-[22px] font-semibold -tracking-[0.01em] sm:text-[26px]">Dashboard</h1>
        {totals ? <StatStrip totals={totals} /> : null}
      </div>
      {totals && status.data ? <Verdict probes={status.data.probes} totals={totals} onJump={jumpToProbe} /> : null}
      {/* A direct child of the fragment, NOT wrapped in a <div>: app-shell.tsx makes <main> a
          `flex flex-col gap-8` and these sections are its own flex children, so a wrapper would
          collapse every gap between sections into one. */}
      {ordered.map((slot, index) => {
        // The neighbours are the sections VISIBLE above and below, never the neighbouring stored
        // ids — a reader pressing "up" means "above what I can see".
        const above = ordered[index - 1]
        const below = ordered[index + 1]

        return (
          <CollapsibleSection
            key={slot.id}
            headingId={slot.headingId}
            heading={slot.heading}
            label={slot.label}
            collapsed={collapsed.has(slot.id)}
            onToggle={() => toggle(slot.id, knownSectionIds)}
            summary={slot.summary}
            meta={slot.meta}
            arrange={
              isArranging
                ? {
                    canMoveUp: above !== undefined,
                    canMoveDown: below !== undefined,
                    onMoveUp: () => {
                      if (above !== undefined) {
                        swap(slot.id, above.id, knownSectionIds)
                      }
                    },
                    onMoveDown: () => {
                      if (below !== undefined) {
                        swap(slot.id, below.id, knownSectionIds)
                      }
                    },
                  }
                : undefined
            }
          >
            {slot.body}
          </CollapsibleSection>
        )
      })}
      {/* Rearranging is a once-in-a-while preference, so it sits after the content rather than
          beside the page title, where it was the second-strongest thing on the page and said
          nothing about what it did (critique F14). The sentence beside it is that explanation.
          The accessible name states the ACTION, not the state — the reasoning written down in
          components/theme-toggle.tsx — so no aria-pressed: swapping the text to "Done" is the
          whole announcement. h-10 is the 40px floor e2e/helpers.ts's expectTappable enforces. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line pt-4">
        <button type="button" onClick={() => setIsArranging(!isArranging)} className={HEADER_BUTTON}>
          {isArranging ? 'Done' : 'Reorder sections'}
        </button>
        {/* One page-level Reset, not one per section: the action clears a single key, and N
            buttons sharing the accessible name "Reset order" is an instant strict-mode
            ambiguity in Playwright. */}
        {isArranging ? (
          <button type="button" onClick={reset} disabled={order.length === 0} className={HEADER_BUTTON}>
            Reset order
          </button>
        ) : null}
        <p className="text-[13px] text-muted">
          {isArranging
            ? 'Move sections with the arrows beside their headings.'
            : 'Changes the order on this device only.'}
        </p>
      </div>
    </>
  )
}
