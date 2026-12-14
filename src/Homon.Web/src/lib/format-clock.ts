/**
 * The one clock Homon shows (critique F11): 24-hour, two-digit, "06:45" and "18:45", whatever
 * the reader's locale would pick by default. The forecast's hourly rows arrive from the API as
 * "HH:mm", the latency chart's axis and the Tempo day boundaries (06:00 Paris) are 24-hour
 * already; a locale-default 12-hour "6:45 PM" beside them read as two different products. So the
 * hour cycle is fixed and only the locale's separators and the date parts around it stay the
 * reader's.
 *
 * Spread `CLOCK` into any `toLocaleString` options that include a time, rather than writing
 * `hour: '2-digit', minute: '2-digit'` again: without `hourCycle` an en-US reader gets 12-hour.
 * `hourCycle` rather than `hour12: false`, because `hour12: false` renders midnight as "24:00"
 * in some engines.
 */
export const CLOCK = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } as const satisfies Intl.DateTimeFormatOptions

/** A time of day alone, "18:45", in the reader's time zone unless `timeZone` says otherwise. */
export function formatClock(value: Date | string, timeZone?: string): string {
  return new Date(value).toLocaleTimeString(undefined, { ...CLOCK, ...(timeZone ? { timeZone } : {}) })
}
