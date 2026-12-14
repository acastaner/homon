import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { RefreshCw, TriangleAlert } from 'lucide-react'

import {
  ALERT,
  BUTTON_PRIMARY,
  BUTTON_SECONDARY,
  CARD_FORM,
  COLUMN_HEAD,
  EMPTY_STATE,
  FIELDSET,
  LEGEND,
  NOTICE,
  NOTICE_ICON,
  NOTICE_LINK,
  PANEL,
  ROW,
  ROW_CELLS,
} from '@/components/admin-classes'
import { AdminPageHeader } from '@/components/admin-page-header'
import { AdminSection } from '@/components/admin-section'
import { StatusChip } from '@/components/status-chip'
import { TempoSwatch } from '@/components/tempo-swatch'
import { useAlertSettings } from '@/lib/alerts'
import { problemDetail } from '@/lib/api'
import {
  TEMPO_COLOURS,
  TEMPO_COLOUR_WORD,
  formatParisStamp,
  useFetchTempoNow,
  useSaveTempoSettings,
  useTempoSettings,
  type TempoColour,
  type TempoLastFetch,
} from '@/lib/tempo'
import { useDocumentTitle, pageTitle } from '@/lib/use-document-title'

/*
 * One grid for the Last fetch head and its row, so they line up (the design's 132px / 1fr / 1.4fr).
 * Below `lg` the row folds as drawn for a phone: the time and the chip on the first line, what the
 * fetch said on the second, and the column head is gone.
 */
const FETCH_GRID =
  'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 lg:grid-cols-[132px_minmax(0,1fr)_minmax(0,1.4fr)] lg:gap-x-3.5'

/**
 * Admin → Tempo (`docs/design/tempo/tempo.html`, "Admin → Tempo", approved as drawn): the module's
 * switch and alert colours, what the last fetch saw, and Fetch now. Nothing here talks to a Tempo
 * provider; the server does that and stores what it fetched (docs/ARCHITECTURE.md §3.33).
 */
export function AdminTempoPage() {
  useDocumentTitle(pageTitle('Tempo', 'Admin'))

  const settings = useTempoSettings()
  const saveSettings = useSaveTempoSettings()
  const fetchNow = useFetchTempoNow()
  // Only for the "alert emails are off" notice (#31). Administrator-only, as this page is.
  const alertSettings = useAlertSettings()

  const [isEnabled, setIsEnabled] = useState(false)
  const [alertColours, setAlertColours] = useState<TempoColour[]>([])

  // Fills the form once the stored settings load, and again after each save or fetch refreshes them.
  useEffect(() => {
    if (settings.data) {
      setIsEnabled(settings.data.isEnabled)
      setAlertColours(settings.data.alertColours)
    }
  }, [settings.data])

  function toggleColour(colour: TempoColour, checked: boolean) {
    const next = checked ? [...alertColours, colour] : alertColours.filter((existing) => existing !== colour)

    // Kept in the drawn order, so what is sent reads the way the page does.
    setAlertColours(TEMPO_COLOURS.filter((candidate) => next.includes(candidate)))
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    saveSettings.mutate({ isEnabled, alertColours })
  }

  // The saved state, not the unsaved switch: fetching for a module the server still has off would
  // only earn a 409 (§3.32's Poll now is disabled for a paused probe the same way).
  const isSavedOn = settings.data?.isEnabled ?? false
  const lastFetch = settings.data?.lastFetch ?? null

  return (
    <>
      <AdminPageHeader
        title="Tempo"
        description="The EDF Tempo tariff colour, for households on that contract. Off by default; when off, the dashboard shows nothing."
      >
        <button
          type="button"
          onClick={() => fetchNow.mutate()}
          disabled={!isSavedOn || fetchNow.isPending}
          className={BUTTON_SECONDARY}
        >
          <RefreshCw
            aria-hidden="true"
            size={16}
            strokeWidth={2}
            className={fetchNow.isPending ? 'animate-spin motion-reduce:animate-none' : undefined}
          />
          Fetch now
        </button>
      </AdminPageHeader>
      {fetchNow.isError ? (
        <p role="alert" className={ALERT}>
          {problemDetail(fetchNow.error) ?? 'Could not fetch the Tempo days. Try again.'}
        </p>
      ) : null}
      {settings.isError ? (
        <p role="alert" className={ALERT}>
          Could not load the Tempo settings. Reload the page to try again.
        </p>
      ) : null}
      <AdminSection
        id="tempo-last-fetch"
        heading="Last fetch"
        meta={<span className="hidden lg:inline">Polled from 10:30 to 18:00, Paris time, until tomorrow is announced</span>}
      >
        {settings.isSuccess && lastFetch === null ? (
          <p className={EMPTY_STATE}>
            No fetch yet. Homon fetches as soon as Tempo is switched on, then polls each day until tomorrow is
            announced.
          </p>
        ) : lastFetch !== null ? (
          <div className={PANEL}>
            <div aria-hidden="true" className={`${FETCH_GRID} ${COLUMN_HEAD}`}>
              <span>Result</span>
              <span>When</span>
              <span>What it said</span>
            </div>
            <ul aria-label="Last fetch result" className="flex list-none flex-col">
              <li className={ROW}>
                <LastFetchRow lastFetch={lastFetch} />
              </li>
            </ul>
          </div>
        ) : null}
      </AdminSection>
      <form onSubmit={onSubmit} aria-labelledby="tempo-form-heading" className={CARD_FORM}>
        <h2 id="tempo-form-heading" className="text-[15px] font-semibold">
          Settings
        </h2>
        {/*
          A native checkbox with role="switch" (OQ-12): keyboard-operable with no custom handling, and
          named by its label. Visually hidden; the track beside it is drawn from its state through
          `peer-*`, and its focus ring is drawn on the track.
        */}
        <label className="flex min-h-10 w-fit cursor-pointer items-center gap-3">
          <input
            type="checkbox"
            role="switch"
            checked={isEnabled}
            onChange={(event) => setIsEnabled(event.target.checked)}
            className="peer sr-only"
          />
          <span
            aria-hidden="true"
            className="relative h-5 w-9 shrink-0 rounded-full border border-line-strong bg-bg transition-colors peer-checked:border-text peer-checked:bg-text peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-text after:absolute after:top-0.5 after:left-0.5 after:size-3.5 after:rounded-full after:bg-muted after:transition-transform peer-checked:after:translate-x-4 peer-checked:after:bg-bg motion-reduce:transition-none motion-reduce:after:transition-none"
          />
          <span className="text-[13px] font-medium">Show Tempo on the dashboard</span>
        </label>
        {/* `min-w-0`: a fieldset's default minimum width is its content's (as on the Alerts page). */}
        <fieldset className={`${FIELDSET} min-w-0`}>
          <legend className={LEGEND}>Email me when tomorrow is</legend>
          <div className="-my-2 flex flex-col">
            {TEMPO_COLOURS.map((colour) => (
              <label key={colour} className="flex min-h-10 w-fit cursor-pointer items-center gap-2.5 text-[14px]">
                <input
                  type="checkbox"
                  checked={alertColours.includes(colour)}
                  onChange={(event) => toggleColour(colour, event.target.checked)}
                  className="size-4 accent-text"
                />
                <TempoSwatch colour={colour} />
                {TEMPO_COLOUR_WORD[colour]}
              </label>
            ))}
          </div>
          {/* Dropped on a phone, as drawn: the fieldset's legend already says what it does. */}
          <p className="hidden text-[13px] text-muted lg:block">
            One email per announced day, sent to the Alerts recipients as soon as the colour is known.
          </p>
        </fieldset>
        {/*
          Only once the alert settings have answered with alert emails off (#31, OQ-6), whatever the
          Tempo switch says: an administrator about to switch Tempo on learns before saving that no
          email would go out. Nothing while loading or after a failed read, so it never flashes for a
          household whose alert emails are on. Plain text, no live-region role (OQ-7).
        */}
        {alertSettings.data?.isEnabled === false ? (
          <p className={NOTICE}>
            <TriangleAlert aria-hidden="true" strokeWidth={2.25} className={NOTICE_ICON} />
            <span>
              Alert emails are off, so nothing will be sent. Turn them on under Admin →{' '}
              <Link to="/admin/alerts" className={NOTICE_LINK}>
                Alerts
              </Link>
              .
            </span>
          </p>
        ) : null}
        {saveSettings.isError ? (
          <p role="alert" className={ALERT}>
            {problemDetail(saveSettings.error) ?? 'Could not save the Tempo settings. Try again.'}
          </p>
        ) : null}
        <p>
          <button type="submit" disabled={saveSettings.isPending} className={BUTTON_PRIMARY}>
            Save
          </button>
        </p>
      </form>
    </>
  )
}

function LastFetchRow({ lastFetch }: { lastFetch: TempoLastFetch }) {
  return (
    <div className={`${FETCH_GRID} ${ROW_CELLS}`}>
      <span className="col-start-2 row-start-1 flex lg:col-start-auto lg:row-start-auto">
        {lastFetch.succeeded ? <StatusChip state="up" word="OK" /> : <StatusChip state="down" word="Failed" />}
      </span>
      <span className="col-start-1 row-start-1 mono min-w-0 text-[13px] lg:col-start-auto lg:row-start-auto lg:text-[13.5px]">
        <time dateTime={lastFetch.at} title={lastFetch.at}>
          {formatParisStamp(lastFetch.at)}
        </time>{' '}
        <span className="text-muted">Paris</span>
      </span>
      <span className="col-span-2 flex min-w-0 flex-col gap-0.5 text-[13.5px] lg:col-span-1 lg:text-[14px]">
        {lastFetch.today !== null ? <WhatItSaid today={lastFetch.today} tomorrow={lastFetch.tomorrow} /> : null}
        {lastFetch.detail !== null ? <span className="text-down">{lastFetch.detail}</span> : null}
      </span>
    </div>
  )
}

/** "Today ■ Blue · Tomorrow ■ Red", or "… · Tomorrow not announced yet": words always, swatches beside them. */
function WhatItSaid({ today, tomorrow }: { today: TempoColour; tomorrow: TempoColour | null }) {
  return (
    // Plain inline text, not flex: flex items drop the spaces around "·", and the line should wrap
    // like a sentence on a narrow phone.
    <span>
      Today <TempoSwatch colour={today} /> <ColourWord colour={today} /> · Tomorrow{' '}
      {tomorrow !== null ? (
        <>
          <TempoSwatch colour={tomorrow} /> <ColourWord colour={tomorrow} />
        </>
      ) : (
        <span className="text-muted">not announced yet</span>
      )}
    </span>
  )
}

/** Red is the one word that carries weight and colour, as drawn: it is the day that costs. */
function ColourWord({ colour }: { colour: TempoColour }) {
  return colour === 'red' ? <span className="font-semibold text-down">Red</span> : <span>{TEMPO_COLOUR_WORD[colour]}</span>
}
