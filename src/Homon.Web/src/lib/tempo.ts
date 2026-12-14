import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { apiFetch } from '@/lib/api'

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
    hour: '2-digit',
    minute: '2-digit',
    ...(parisYear(date) !== parisYear(now) ? { year: 'numeric' } : {}),
  })
}

/** The year as Paris reads it: on New Year's Eve evening, UTC and Paris disagree. */
function parisYear(value: Date): string {
  return new Intl.DateTimeFormat('en', { timeZone: 'Europe/Paris', year: 'numeric' }).format(value)
}
