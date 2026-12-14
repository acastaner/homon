import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { apiFetch } from '@/lib/api'
import { CLOCK } from '@/lib/format-clock'

/** Mirrors the TempoColour enum in Homon.Domain/Tempo/TempoColour.cs. */
export type TempoColour = 'blue' | 'white' | 'red'

/** The order the page draws the colours in, dearest first; the API stores them in the same order. */
export const TEMPO_COLOURS: readonly TempoColour[] = ['red', 'white', 'blue']

/** The colour word, beside its swatch everywhere: a colour is never shown by hue alone. */
export const TEMPO_COLOUR_WORD: Record<TempoColour, string> = { blue: 'Blue', white: 'White', red: 'Red' }

/**
 * Mirrors TempoResponse in Homon.Api/Endpoints/TempoEndpoints.cs, the reader payload the dashboard
 * section (#30) reads. Every instant carries Paris's offset and is computed by the server: the
 * browser does no time-zone arithmetic, so a DST change cannot shift a span.
 */
export interface Tempo {
  today: { date: string; colour: TempoColour; start: string; end: string }
  tomorrow: {
    date: string
    /** `unknown` is "still not announced at 18:00 Paris"; never read it as a colour. */
    state: 'announced' | 'notAnnounced' | 'unknown'
    colour: TempoColour | null
    start: string
    end: string
  }
  season: { label: string; redUsed: number; redRemaining: number; whiteUsed: number; whiteRemaining: number } | null
  /** The server's instant; place the Now tick and countdowns from this, not the browser's clock. */
  now: string
}

/** Mirrors TempoLastFetchResponse in TempoEndpoints.cs. */
export interface TempoLastFetch {
  at: string
  succeeded: boolean
  detail: string | null
  /** Null when the fetch got no days. */
  today: TempoColour | null
  /** Null on a fetch that got the days means tomorrow was not announced yet. */
  tomorrow: TempoColour | null
}

/** Mirrors TempoSettingsResponse in TempoEndpoints.cs. */
export interface TempoSettings {
  isEnabled: boolean
  alertColours: TempoColour[]
  lastFetch: TempoLastFetch | null
}

/** Mirrors TempoSettingsRequest in TempoEndpoints.cs. */
export interface TempoSettingsInput {
  isEnabled: boolean
  alertColours: TempoColour[]
}

/** `['tempo']` is the reader payload; invalidating it also invalidates the settings beneath it. */
export const TEMPO_QUERY_KEY = ['tempo'] as const
export const TEMPO_SETTINGS_QUERY_KEY = ['tempo', 'settings'] as const

/** `GET /tempo`: `null` while the module is off (204), so the dashboard can leave Tempo out. */
export async function fetchTempo(): Promise<Tempo | null> {
  return (await apiFetch<Tempo | undefined>('/tempo')) ?? null
}

/**
 * The reader payload the dashboard's Tempo section draws (#30). The same cadence as `useWeather`:
 * fifteen minutes, because tomorrow is announced once a day and the server polls on its own
 * schedule, so anything shorter re-reads the same row; and on window focus, so a wall tablet woken
 * after the announcement shows it at once. The admin page's save and Fetch now invalidate this key,
 * and the banner's Refresh invalidates every query, so the dashboard follows both for free.
 */
export function useTempo() {
  return useQuery({
    queryKey: TEMPO_QUERY_KEY,
    queryFn: fetchTempo,
    refetchInterval: 15 * 60 * 1000,
    refetchOnWindowFocus: true,
  })
}

export function useTempoSettings() {
  return useQuery({
    queryKey: TEMPO_SETTINGS_QUERY_KEY,
    queryFn: () => apiFetch<TempoSettings>('/tempo/settings'),
  })
}

export function useSaveTempoSettings() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: TempoSettingsInput) =>
      apiFetch<TempoSettings>('/tempo/settings', { method: 'PUT', body: JSON.stringify(input) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: TEMPO_QUERY_KEY }),
  })
}

export function useFetchTempoNow() {
  const queryClient = useQueryClient()

  return useMutation({
    // The body is empty but deliberately present: apiFetch only sets the JSON content type when
    // there is one, and the endpoint rejects a POST that does not carry it (the CSRF guard).
    mutationFn: () => apiFetch<TempoLastFetch>('/tempo/fetch', { method: 'POST', body: '{}' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: TEMPO_QUERY_KEY }),
  })
}

/**
 * A last-fetch time in Paris time, followed on screen by a "Paris" marker: "Sun 13 Dec, 10:45",
 * with the year only when it is not the current one. The one deliberate exception to §3.30's rule
 * that admin stamps follow the reader's zone: §3.33 puts everything Tempo in Paris time, because
 * that is the zone the tariff's days are cut in. The locale is still the reader's, so no test may
 * pin the text; the `<time>` around it keeps the ISO instant. `now` is a parameter for tests.
 */
export function formatParisStamp(iso: string, now: Date = new Date()): string {
  const date = new Date(iso)

  return date.toLocaleString(undefined, {
    timeZone: 'Europe/Paris',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...CLOCK,
    ...(parisYear(date) !== parisYear(now) ? { year: 'numeric' } : {}),
  })
}

/** The year as Paris reads it: on New Year's Eve evening, UTC and Paris disagree. */
function parisYear(value: Date): string {
  return new Intl.DateTimeFormat('en', { timeZone: 'Europe/Paris', year: 'numeric' }).format(value)
}

/** A Tempo colour, or one of the two marks for a tomorrow that has none yet. */
export type TempoMark = TempoColour | 'notAnnounced' | 'unknown'

/** What tomorrow's segment and swatch show: its colour once announced, else its state. */
export function tomorrowMark(tomorrow: Tempo['tomorrow']): TempoMark {
  return tomorrow.state === 'announced' && tomorrow.colour !== null
    ? tomorrow.colour
    : tomorrow.state === 'unknown'
      ? 'unknown'
      : 'notAnnounced'
}

/*
 * The dashboard section's dates (#30, OQ-4). British English, deliberately not the reader's locale
 * as formatParisStamp uses: these sit inside English sentences ("Monday 14 December 06:00 to
 * Tuesday 06:00") whose order must not change with the browser, and the tests pin them. Always
 * Europe/Paris and a 24-hour clock, because a Tempo day is cut at 06:00 Paris (§3.33). The browser
 * only formats instants the server computed; it never adds hours to find a boundary.
 */
const PARIS_PARTS = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Paris',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

/** One Paris instant, taken apart: "Monday", "Mon", "14", "December", "Dec", "06:00". */
export interface ParisMoment {
  weekday: string
  weekdayShort: string
  day: string
  month: string
  monthShort: string
  time: string
}

export function parisMoment(at: number | string): ParisMoment {
  const parts = PARIS_PARTS.formatToParts(typeof at === 'string' ? Date.parse(at) : at)
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((candidate) => candidate.type === type)?.value ?? ''
  const weekday = part('weekday')
  const month = part('month')

  return {
    weekday,
    weekdayShort: weekday.slice(0, 3),
    day: part('day'),
    month,
    monthShort: month.slice(0, 3),
    time: `${part('hour')}:${part('minute')}`,
  }
}

const TEMPO_DAY_PARTS = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
})

/**
 * "Monday 14 December" from a Tempo day's ISO date ("2026-12-14"), in the same British English as
 * parisMoment (#31, OQ-5). Formatted in UTC from UTC midnight, so the date alone decides the result
 * and no time-zone shift can move it to a neighbouring day.
 */
export function formatTempoDay(date: string): string {
  const parts = TEMPO_DAY_PARTS.formatToParts(Date.parse(`${date}T00:00:00Z`))
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((candidate) => candidate.type === type)?.value ?? ''

  return `${part('weekday')} ${part('day')} ${part('month')}`
}

/**
 * "15 h 40 min" from a span in milliseconds: always hours, and minutes on two digits, so "0 h 40 min"
 * in the last hour and "24 h 10 min" on the 25-hour October day read the same way (OQ-6). Callers
 * pass whole minutes; anything negative reads as zero.
 */
export function formatCountdown(milliseconds: number): string {
  const minutes = Math.max(0, Math.floor(milliseconds / 60_000))

  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`
}
