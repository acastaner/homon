import { useEffect, useRef, useState, type ReactNode } from 'react'

import { TempoSwatch } from '@/components/tempo-swatch'
import {
  formatCountdown,
  parisMoment,
  TEMPO_COLOUR_WORD,
  tomorrowMark,
  type Tempo,
  type TempoMark,
} from '@/lib/tempo'

const PANEL = 'rounded-md border border-line bg-surface'
const MINUTE = 60_000

/** The band's fills, from index.css: each token tinted towards `surface`, as the artboard mixes them. */
const SEGMENT: Record<TempoMark, string> = {
  blue: 'tempo-seg-blue',
  white: 'tempo-seg-white',
  red: 'tempo-seg-red',
  notAnnounced: 'tempo-seg-not-announced',
  unknown: 'tempo-seg-unknown',
}

/** Visible words under the band; the quiet pair are states, not colours, and look it. */
const MARK_WORD: Record<TempoMark, string> = {
  ...TEMPO_COLOUR_WORD,
  notAnnounced: 'Not announced yet',
  unknown: 'Unknown',
}

/*
 * The 18:00 cutoff and "usually around 11:00" are fixed copy, not settings (spec, Out of Scope): the
 * server decides Unknown at 18:00 Paris (TempoEndpoints.cs), and this only says so.
 */
const ANNOUNCED_AROUND = '11:00'
const ANNOUNCEMENT_CUTOFF = '18:00'

/**
 * The dashboard's Tempo section body (#30): the Day band, or the 503 sentence when the provider is
 * down and the server holds nothing for today. `tempo` is null only in that second case: the page
 * leaves the whole section out on a 204, while loading and on other errors (spec OQ-3).
 *
 * Keyed on `receivedAt`, so every fresh answer remounts the band with a clock anchored on that
 * answer's `now`. That is simpler and more honest than re-anchoring a running clock in an effect.
 */
export function TempoSectionBody({
  tempo,
  receivedAt,
  onDayEnded,
}: {
  tempo: Tempo | null
  /** When the payload arrived, by the browser's clock: React Query's `dataUpdatedAt`. */
  receivedAt: number
  /** Called once when the displayed time reaches the end of today's Tempo day (OQ-7). */
  onDayEnded: () => void
}) {
  if (tempo === null) {
    // The same panel and sentence as Weather's 503, as the artboard says.
    return (
      <div className={`${PANEL} px-4 py-3.5`}>
        <p className="text-[13.5px] text-muted">Tempo is temporarily unavailable.</p>
      </div>
    )
  }

  return <TempoDayBand key={receivedAt} tempo={tempo} receivedAt={receivedAt} onDayEnded={onDayEnded} />
}

/**
 * The displayed time, truncated to the minute: the server's `now` plus however long ago the answer
 * arrived. Never the browser's own wall clock, which may be hours out on a neglected wall tablet; only
 * the elapsed time is measured locally (spec, Clock). One timer, scheduled for the next minute
 * boundary of the displayed time, so the Now label and the countdown change together and at most
 * once a minute (OQ-6). Paris's offset is whole hours, so a UTC minute boundary is a Paris one.
 *
 * When the displayed time first reaches `dayEnd` by ticking, `onDayEnded` fires once and the clock
 * stops: the caller refetches, and the new answer remounts this with the next Tempo day. A band
 * mounted already past its end (a server whose clock disagrees with its own payload) does not refetch,
 * so it can never loop; the 15-minute refresh still recovers it.
 */
function useDisplayedMinute(offset: number, dayEnd: number, onDayEnded: () => void): number {
  const [minute, setMinute] = useState(() => floorToMinute(Date.now() + offset))
  const onDayEndedRef = useRef(onDayEnded)

  useEffect(() => {
    onDayEndedRef.current = onDayEnded
  })

  useEffect(() => {
    if (floorToMinute(Date.now() + offset) >= dayEnd) {
      return
    }

    let timer: ReturnType<typeof setTimeout>
    const schedule = () => {
      const exact = Date.now() + offset
      timer = setTimeout(() => {
        const next = floorToMinute(Date.now() + offset)
        setMinute(next)
        if (next >= dayEnd) {
          onDayEndedRef.current()
          return
        }
        schedule()
      }, MINUTE - (exact % MINUTE))
    }

    schedule()

    return () => clearTimeout(timer)
  }, [offset, dayEnd])

  return minute
}

function floorToMinute(at: number): number {
  return Math.floor(at / MINUTE) * MINUTE
}

function TempoDayBand({
  tempo,
  receivedAt,
  onDayEnded,
}: {
  tempo: Tempo
  receivedAt: number
  onDayEnded: () => void
}) {
  const todayStart = Date.parse(tempo.today.start)
  const todayEnd = Date.parse(tempo.today.end)
  const minute = useDisplayedMinute(Date.parse(tempo.now) - receivedAt, todayEnd, onDayEnded)
  // Held at the boundary until the refetch answers (OQ-7): "0 h 00 min", the tick on 06:00.
  const shown = Math.min(minute, todayEnd)

  // Where now falls in TODAY, then mapped onto the first half of the band (OQ-5). The halves are
  // drawn equal although a Tempo day lasts 23 or 25 hours on the DST weekends; measuring within
  // today alone puts 06:00 exactly on the middle boundary whatever the day's length.
  const fraction = Math.min(1, Math.max(0, (shown - todayStart) / (todayEnd - todayStart)))
  // The first half is (100% - the 2px gap) / 2 wide. The tick is 2px, so -1px centres it.
  const along = `${fraction} * (50% - 1px)`

  const todayMark: TempoMark = tempo.today.colour
  const nextMark = tomorrowMark(tempo.tomorrow)
  const countdown = formatCountdown(todayEnd - shown)

  const todayStartAt = parisMoment(tempo.today.start)
  const tomorrowStartAt = parisMoment(tempo.tomorrow.start)
  const tomorrowEndAt = parisMoment(tempo.tomorrow.end)

  // The no-break space keeps "by 18:00" on one line when the phone column wraps the line.
  const tomorrowLine =
    nextMark === 'notAnnounced'
      ? { visible: `usually around ${ANNOUNCED_AROUND}`, heard: `Tomorrow: not announced yet, usually around ${ANNOUNCED_AROUND}.` }
      : nextMark === 'unknown'
        ? { visible: `not announced by\u00a0${ANNOUNCEMENT_CUTOFF}`, heard: `Tomorrow: Unknown, not announced by ${ANNOUNCEMENT_CUTOFF}.` }
        : null

  const season = tempo.season

  return (
    <div className={PANEL}>
      <div className="px-3.5 pt-7 pb-3 sm:px-4 sm:pt-[30px] sm:pb-3.5">
        {/* The drawing. Every fact in it is said again in the text below, so it is hidden whole. */}
        <div aria-hidden="true">
          <div className="relative grid h-6 grid-cols-2 gap-0.5 sm:h-7">
            <div className={`rounded-[3px] ${SEGMENT[todayMark]}`} />
            <div className={`rounded-[3px] ${SEGMENT[nextMark]}`} />
            {/* The 1px `surface` ring is what keeps the tick visible on White: in the light theme White
                is `text` mixed into `surface`, a near-black fill the same ink as the tick, and in the
                dark theme a pale one. The ring separates the two in both themes, on every fill. */}
            <span
              className="absolute -top-1.5 -bottom-1.5 w-0.5 bg-text shadow-[0_0_0_1px_var(--color-surface)]"
              style={{ left: `calc(${along} - 1px)` }}
            />
            {/* Clamped by its own half-width so it never leaves the band near the left edge, as the
                artboard offsets it; the tick itself is never moved. */}
            <span
              className="mono absolute -top-6 -translate-x-1/2 text-[12px] leading-[17px] font-semibold whitespace-nowrap text-text"
              style={{ left: `clamp(2.25rem, calc(${along}), calc(100% - 2.25rem))` }}
            >
              Now {parisMoment(shown).time}
            </span>
          </div>
          <div className="mono mt-1.5 flex justify-between text-[12px] text-muted sm:text-[12.5px]">
            <span>{`${todayStartAt.weekdayShort} ${todayStartAt.time}`}</span>
            <span>{`${tomorrowStartAt.weekdayShort} ${tomorrowStartAt.time}`}</span>
            {/* The weekday alone on a phone, as the 412px artboard draws it: three full ticks crowd. */}
            <span>
              <span className="sm:hidden">{tomorrowEndAt.weekdayShort}</span>
              <span className="hidden sm:inline">{`${tomorrowEndAt.weekdayShort} ${tomorrowEndAt.time}`}</span>
            </span>
          </div>
        </div>
        <div className="mt-2.5 grid grid-cols-2 gap-0.5">
          <DayColumn
            label="Today"
            mark={todayMark}
            line={`ends in ${countdown}`}
            heard={`Today: ${MARK_WORD[todayMark]}, ends in ${countdown}.`}
          />
          <DayColumn
            label="Tomorrow"
            mark={nextMark}
            line={
              tomorrowLine?.visible ?? (
                <>
                  {`${tomorrowStartAt.weekdayShort} ${tomorrowStartAt.day} ${tomorrowStartAt.monthShort} ${tomorrowStartAt.time} `}
                  {/* Wrapped before the arrow on a phone, as drawn; one text run everywhere else. */}
                  <br className="sm:hidden" />
                  {`→ ${tomorrowEndAt.weekdayShort} ${tomorrowEndAt.time}`}
                </>
              )
            }
            heard={
              tomorrowLine?.heard ??
              `Tomorrow: ${MARK_WORD[nextMark]}, ${tomorrowStartAt.weekday} ${tomorrowStartAt.day} ${tomorrowStartAt.month} ${tomorrowStartAt.time} to ${tomorrowEndAt.weekday} ${tomorrowEndAt.time}.`
            }
          />
        </div>
      </div>
      {/* Left out until a fetch since the server started has returned counts (OQ-8). Totals are
          used plus left from the payload: the season's allowance is the provider's to state. */}
      {season === null ? null : (
        <p className="flex flex-wrap gap-x-[22px] gap-y-1 border-t border-line px-3.5 py-2.5 text-[12.5px] text-muted sm:px-4 sm:text-[13px]">
          <SeasonCount colour="Red" left={season.redRemaining} total={season.redUsed + season.redRemaining} />{' '}
          <SeasonCount colour="White" left={season.whiteRemaining} total={season.whiteUsed + season.whiteRemaining} />{' '}
          {/* From 640px up only, as the 412px artboard draws; a screen reader hears it at any width. */}
          <span aria-hidden="true" className="hidden sm:inline">
            Season {season.label}
          </span>
          <span className="sr-only">Season {season.label}.</span>
        </p>
      )}
    </div>
  )
}

/**
 * One column under a segment. What is drawn is abbreviated ("Mon 14 Dec", "→"), so it is hidden from
 * assistive technology and paired with one sentence that carries every fact once. No heading: the
 * section's <h2> is the only one, and e2e/dashboard-groups.spec.ts lists every level-2 heading on `/`.
 */
function DayColumn({
  label,
  mark,
  line,
  heard,
}: {
  label: string
  mark: TempoMark
  line: ReactNode
  heard: string
}) {
  const isQuiet = mark === 'notAnnounced' || mark === 'unknown'

  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span aria-hidden="true" className="text-[13px] text-muted">
        {label}
      </span>
      <span
        aria-hidden="true"
        className={
          isQuiet
            ? 'flex items-center gap-2 text-[15px] font-medium text-muted'
            : 'flex items-center gap-2 text-[15.5px] font-semibold sm:text-[17px]'
        }
      >
        <TempoSwatch colour={mark} />
        {/* Red in `down`, the way a Down service reads (US 19); the word, not only the swatch. */}
        <span className={mark === 'red' ? 'text-down' : undefined}>{MARK_WORD[mark]}</span>
      </span>
      <span aria-hidden="true" className="mono text-[12.5px] text-muted sm:text-[13px]">
        {line}
      </span>
      <span className="sr-only">{heard}</span>
    </div>
  )
}

/** "Red days left 18/22" on a desktop, "Red left 18/22" on a phone; heard as "Red days left: 18 of 22." */
function SeasonCount({ colour, left, total }: { colour: string; left: number; total: number }) {
  return (
    <>
      <span aria-hidden="true">
        {colour} <span className="hidden sm:inline">days </span>left <b className="mono font-medium text-text">{left}</b>
        <span className="mono">/{total}</span>
      </span>
      <span className="sr-only">{`${colour} days left: ${left} of ${total}.`}</span>
    </>
  )
}
