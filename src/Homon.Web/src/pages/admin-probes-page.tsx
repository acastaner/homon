import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { Ellipsis, Pause, Pencil, Play, Plus, RefreshCw, Trash2 } from 'lucide-react'

import {
  ALERT,
  BUTTON_PRIMARY,
  BUTTON_SECONDARY,
  COLUMN_HEAD,
  EMPTY_STATE,
  FIELD_INPUT,
  FIELD_LABEL,
  FIELDSET,
  INLINE_FORM,
  CARD_FORM,
  CHECKBOX,
  LEGEND,
  PANEL,
  ROW,
  ROW_CELLS,
  ROW_TINT,
} from '@/components/admin-classes'
import { AdminPageHeader } from '@/components/admin-page-header'
import { AdminSection } from '@/components/admin-section'
import { ConfirmStrip } from '@/components/confirm-strip'
import { IconButton, MoveButtons } from '@/components/icon-button'
import { PositionSelect } from '@/components/position-select'
import { StatusChip } from '@/components/status-chip'
import { problemDetail } from '@/lib/api'
import { countOf } from '@/lib/admin-summary'
import { formatDuration } from '@/lib/probe-detail'
import { type ProbeGroup, useProbeGroups, useSetProbeGroupMembers } from '@/lib/probe-groups'
import {
  moveToPosition,
  moveWithinSection,
  PROBE_KIND_SHORT,
  probeSections,
  probeTarget,
  type ProbeSection,
  type ProbeSectionRow,
} from '@/lib/probe-sections'
import {
  useCreateProbe,
  useDeleteProbe,
  usePollProbe,
  useProbes,
  useReorderProbes,
  useSetProbePaused,
  useUpdateProbe,
  type HttpProbeOptionsInput,
  type Probe,
} from '@/lib/probes'
import { useReporters } from '@/lib/reporters'
import { PROBE_KIND_LABEL } from '@/lib/status'
import { useCreateFormToggle } from '@/lib/use-create-form-toggle'
import { useDocumentTitle, pageTitle } from '@/lib/use-document-title'

/** Every kind the create form offers today — `smb`/`snmp` arrive with plans 004/005. */
const CREATABLE_KINDS: readonly ('ping' | 'http' | 'message')[] = ['ping', 'http', 'message']

/*
 * One grid per row, so every row and the header must share exactly this template or the columns
 * stop lining up — hence the fixed 320px action column rather than `auto`: ↑ ↓, a divider, Edit,
 * "Poll now" and "Pause" as words (critique F22: their names used to live only in `title`
 * tooltips, which a phone never shows), then Delete. The first column is 40px because the
 * position is a select (F40) and needs a 40px target. Below `lg` a row folds instead: position,
 * name and status on the first line, kind, target and interval on the second, ↑ ↓ and "More" on
 * the third, as the canvas's 412px artboard draws it. A table at that width would need a
 * sideways scroll for every row.
 */
const ROW_GRID =
  'grid grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 lg:grid-cols-[40px_116px_minmax(0,1.15fr)_72px_minmax(0,1.5fr)_64px_320px] lg:gap-x-3.5'

/** The quiet text button the row's "Poll now" and "Pause" use on a desktop: ICON_BUTTON's look, with a word. */
const ROW_TEXT_BUTTON =
  'inline-flex h-10 shrink-0 items-center gap-1.5 rounded-md border border-transparent px-2.5 text-[13px] font-medium text-muted hover:border-line-strong hover:bg-bg hover:text-text disabled:pointer-events-none disabled:opacity-40'

/*
 * The poll interval as a choice of sensible steps rather than a number of seconds to type
 * (critique F28): nobody thinks of "every 300", and a typed 301 was as valid as it was pointless.
 * Bounded by Probe.MinPollIntervalSeconds / MaxPollIntervalSeconds (15 s – 1 day), which the API
 * still validates. A stored value that is not one of these (set through the API) is kept as an
 * extra option, so opening the editor never silently changes it.
 */
const POLL_INTERVAL_STEPS: readonly number[] = [15, 30, 60, 120, 300, 600, 900, 1800, 3600, 21_600, 43_200, 86_400]

/** Probe.MinFailureThreshold..MaxFailureThreshold, offered as a choice so the field says what the number means. */
const FAILURE_THRESHOLD_STEPS: readonly number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]

/**
 * The probe admin page: every probe, sectioned and ordered exactly as the dashboard lays them out
 * by default (`probeSections`), each row with move / edit / poll now / pause / delete. Edit opens
 * the form inside the row; the add form waits at the bottom.
 */
export function AdminProbesPage() {
  useDocumentTitle(pageTitle('Probes', 'Admin'))

  const probes = useProbes()
  const groups = useProbeGroups()
  const reorder = useReorderProbes()
  const setMembers = useSetProbeGroupMembers()

  // Keyed by section AND probe: a probe in two groups is two rows, and only the one whose
  // button was pressed opens.
  const [editingKey, setEditingKey] = useState<string | null>(null)
  const [confirmingDeleteKey, setConfirmingDeleteKey] = useState<string | null>(null)

  const allProbes = probes.data ?? []
  const allGroups = groups.data ?? []
  const sections = probeSections(allProbes, allGroups)
  const isEditingARow = sections.some((section) =>
    section.rows.some((row) => rowKey(section, row) === editingKey),
  )
  const create = useCreateFormToggle({
    isEmpty: probes.isSuccess && allProbes.length === 0,
    firstFieldId: 'probe-name',
    buttonId: 'new-probe-button',
  })

  /** The "Position" select: straight to `index` (0-based) within the section. */
  function moveTo(section: ProbeSection, probeId: string, index: number) {
    const sectionIds = section.rows.map((row) => row.probe.id)
    const allIds = section.kind === 'group' ? sectionIds : allProbes.map((probe) => probe.id)
    const next = moveToPosition(allIds, sectionIds, probeId, index)

    if (next === null) {
      return
    }

    if (section.kind === 'group') {
      setMembers.mutate({ id: section.id, probeIds: next })
    } else {
      reorder.mutate(next)
    }
  }

  function move(section: ProbeSection, probeId: string, direction: -1 | 1) {
    const sectionIds = section.rows.map((row) => row.probe.id)

    if (section.kind === 'group') {
      const next = moveWithinSection(sectionIds, sectionIds, probeId, direction)

      if (next !== null) {
        setMembers.mutate({ id: section.id, probeIds: next })
      }

      return
    }

    const next = moveWithinSection(
      allProbes.map((probe) => probe.id),
      sectionIds,
      probeId,
      direction,
    )

    if (next !== null) {
      reorder.mutate(next)
    }
  }

  return (
    <>
      <AdminPageHeader
        title="Probes"
        description="Listed the way the dashboard lays them out: each group in its own order, then every probe not in a group. A probe in two groups appears in both, and can sit at a different place in each."
        count={`${countOf(allProbes.length, 'probe')} · ${countOf(allGroups.length, 'group')}`}
      >
        <Link to="/admin/probe-groups" className={BUTTON_SECONDARY}>
          Manage groups
        </Link>
        {isEditingARow ? null : (
          <button id={create.buttonId} type="button" onClick={create.open} className={BUTTON_PRIMARY}>
            <Plus aria-hidden="true" size={16} strokeWidth={2.25} />
            New probe
          </button>
        )}
      </AdminPageHeader>
      {sections.length === 0 ? (
        <p className={EMPTY_STATE}>No probes yet. Add one below.</p>
      ) : (
        sections.map((section) => (
          <ProbeSectionPanel
            key={section.id}
            section={section}
            editingKey={editingKey}
            confirmingDeleteKey={confirmingDeleteKey}
            groups={allGroups}
            onMove={(probeId, direction) => move(section, probeId, direction)}
            onMoveTo={(probeId, index) => moveTo(section, probeId, index)}
            onEdit={(key) => {
              setConfirmingDeleteKey(null)
              setEditingKey((current) => (current === key ? null : key))
            }}
            onDoneEditing={() => setEditingKey(null)}
            onAskDelete={(key) => {
              setEditingKey(null)
              setConfirmingDeleteKey((current) => (current === key ? null : key))
            }}
            onCancelDelete={() => setConfirmingDeleteKey(null)}
          />
        ))
      )}
      {/*
        Not rendered while a row is being edited: ProbeForm's inputs carry fixed ids, so two at
        once would hand both "Name" labels to whichever input came first, and an add form below
        an open editor is a second thing to type into that nobody asked for. Collapsed unless the
        list is empty or "New probe" opened it (critique F27).
      */}
      {isEditingARow || !create.isOpen ? null : (
        <ProbeForm key="new-probe" probe={null} groups={allGroups} variant="card" onDoneEditing={create.close} />
      )}
    </>
  )
}

function rowKey(section: ProbeSection, row: ProbeSectionRow): string {
  return `${section.id}:${row.probe.id}`
}

function ProbeSectionPanel({
  section,
  editingKey,
  confirmingDeleteKey,
  groups,
  onMove,
  onMoveTo,
  onEdit,
  onDoneEditing,
  onAskDelete,
  onCancelDelete,
}: {
  section: ProbeSection
  editingKey: string | null
  confirmingDeleteKey: string | null
  groups: ProbeGroup[]
  onMove: (probeId: string, direction: -1 | 1) => void
  onMoveTo: (probeId: string, index: number) => void
  onEdit: (key: string) => void
  onDoneEditing: () => void
  onAskDelete: (key: string) => void
  onCancelDelete: () => void
}) {
  return (
    <AdminSection
      id={`probe-section-${section.id}`}
      heading={section.heading}
      meta={
        <span className="flex items-center gap-3">
          {section.kind === 'group' ? countOf(section.rows.length, 'probe') : 'Not in any group'}
          <PauseAllButton section={section} />
        </span>
      }
    >
      {section.rows.length === 0 ? (
        <p className={EMPTY_STATE}>
          No probes in this group yet, so the dashboard leaves it out. Tick it under Groups when you add or edit a
          probe.
        </p>
      ) : (
        <div className={PANEL}>
          <div aria-hidden="true" className={`${ROW_GRID} ${COLUMN_HEAD}`}>
            <span className="text-right">#</span>
            <span>Status</span>
            <span>Probe</span>
            <span>Kind</span>
            <span>Target</span>
            <span className="text-right">Every</span>
            <span className="text-right">Actions</span>
          </div>
          <ol className="flex list-none flex-col">
            {section.rows.map((row, index) => {
              const key = rowKey(section, row)

              return (
                <ProbeRow
                  key={key}
                  row={row}
                  position={index + 1}
                  isFirst={index === 0}
                  isLast={index === section.rows.length - 1}
                  isEditing={editingKey === key}
                  isConfirmingDelete={confirmingDeleteKey === key}
                  groups={groups}
                  sectionSize={section.rows.length}
                  onMove={(direction) => onMove(row.probe.id, direction)}
                  onMoveTo={(target) => onMoveTo(row.probe.id, target)}
                  onEdit={() => onEdit(key)}
                  onDoneEditing={onDoneEditing}
                  onAskDelete={() => onAskDelete(key)}
                  onCancelDelete={onCancelDelete}
                />
              )
            })}
          </ol>
        </div>
      )}
    </AdminSection>
  )
}

/**
 * "Pause all" / "Resume all" for one section (critique F40): at forty probes, a maintenance window
 * on one host was forty presses. One request per probe, since there is no bulk endpoint and a
 * section is rarely more than a dozen; a probe that is also in another group is paused there too,
 * because pausing is a property of the probe, not of the row. Resume when every probe in the
 * section is already paused, Pause otherwise (it pauses only the ones still running).
 */
function PauseAllButton({ section }: { section: ProbeSection }) {
  const setPaused = useSetProbePaused()
  const [isPending, setIsPending] = useState(false)
  const probes = section.rows.map((row) => row.probe)

  if (probes.length < 2) {
    return null
  }

  const allPaused = probes.every((probe) => probe.isPaused)
  const targets = probes.filter((probe) => probe.isPaused === allPaused)

  async function run() {
    setIsPending(true)

    try {
      await Promise.all(targets.map((probe) => setPaused.mutateAsync({ id: probe.id, isPaused: !allPaused })))
    } catch {
      // The rows show what did and did not change once the list refetches; there is no partial
      // state here to undo.
    } finally {
      setIsPending(false)
    }
  }

  return (
    <button
      type="button"
      onClick={() => void run()}
      disabled={isPending}
      aria-label={`${allPaused ? 'Resume all' : 'Pause all'} in ${section.heading}`}
      className={ROW_TEXT_BUTTON}
    >
      {allPaused ? (
        <Play aria-hidden="true" size={14} strokeWidth={2} />
      ) : (
        <Pause aria-hidden="true" size={14} strokeWidth={2} />
      )}
      {allPaused ? 'Resume all' : 'Pause all'}
    </button>
  )
}

function ProbeRow({
  row,
  position,
  isFirst,
  isLast,
  isEditing,
  isConfirmingDelete,
  groups,
  sectionSize,
  onMove,
  onMoveTo,
  onEdit,
  onDoneEditing,
  onAskDelete,
  onCancelDelete,
}: {
  row: ProbeSectionRow
  position: number
  isFirst: boolean
  isLast: boolean
  isEditing: boolean
  isConfirmingDelete: boolean
  groups: ProbeGroup[]
  sectionSize: number
  onMove: (direction: -1 | 1) => void
  onMoveTo: (index: number) => void
  onEdit: () => void
  onDoneEditing: () => void
  onAskDelete: () => void
  onCancelDelete: () => void
}) {
  const { probe, alsoIn } = row
  const setPaused = useSetProbePaused()
  const pollProbe = usePollProbe()
  const deleteProbe = useDeleteProbe()
  const state = probe.isPaused ? 'paused' : probe.status
  const editorId = `probe-editor-${probe.id}`
  const confirmId = `probe-confirm-delete-${probe.id}`
  const moreId = `probe-more-${probe.id}`
  const [isMoreOpen, setIsMoreOpen] = useState(false)
  const pollTitle = probe.isPaused ? 'Unpause it first' : pollProbe.isPending ? 'Polling…' : undefined

  return (
    <li className={ROW}>
      <div className={`${ROW_GRID} ${ROW_CELLS} ${isEditing ? 'bg-bg' : (ROW_TINT[state] ?? '')}`}>
        <span className="col-start-1 row-start-1 flex justify-end lg:col-start-auto lg:row-start-auto">
          <PositionSelect name={probe.name} position={position} count={sectionSize} onMoveTo={onMoveTo} />
        </span>
        <span className="col-start-3 row-start-1 flex lg:col-start-auto lg:row-start-auto">
          <StatusChip state={state} />
        </span>
        <span className="col-start-2 row-start-1 flex min-w-0 items-baseline gap-2 lg:col-start-auto lg:row-start-auto">
          <Link
            to={`/probes/${probe.id}`}
            className={`truncate text-[15px] font-semibold no-underline hover:underline ${state === 'paused' ? 'text-muted' : 'text-text'}`}
          >
            {probe.name}
          </Link>
          {alsoIn.length > 0 ? (
            <span className="shrink-0 rounded-full border border-line-strong px-2 text-[12px] text-muted">
              also in {alsoIn.join(', ')}
            </span>
          ) : null}
        </span>
        {/* One line under the name below lg; three cells of the grid at lg (`contents`). */}
        {/*
          The target wraps below lg rather than truncating (critique F42): on a phone a long URL
          lost exactly the part — the path — that told two probes of one host apart, and a title
          tooltip is no help where nothing hovers. At lg it truncates to keep the row one line.
        */}
        <span className="col-span-2 col-start-2 flex min-w-0 gap-1.5 text-[13px] text-muted lg:contents">
          <span>{PROBE_KIND_SHORT[probe.kind]}</span>
          <span aria-hidden="true" className="lg:hidden">
            ·
          </span>
          <span className="mono min-w-0 break-all lg:truncate lg:break-normal" title={probeTarget(probe)}>
            {probeTarget(probe)}
          </span>
          <span aria-hidden="true" className="lg:hidden">
            ·
          </span>
          <span className="mono shrink-0 lg:text-right">{formatDuration(probe.pollIntervalSeconds)}</span>
        </span>
        <span className="col-span-3 flex items-center justify-end lg:col-span-1">
          <MoveButtons
            name={probe.name}
            isFirst={isFirst}
            isLast={isLast}
            onMove={onMove}
          />
          {/*
            Desktop: every action on the row, Poll now and Pause as words. Phone: ↑ ↓ stay (the
            one action a list page is for), the rest go behind a labelled "More" that opens them
            as a strip of worded buttons under the row (critique F22) — six 40px targets in a
            412px row left no room for names, and the names were tooltips.
          */}
          <span className="hidden items-center lg:flex">
            <IconButton
              icon={Pencil}
              label={`Edit ${probe.name}`}
              title="Edit"
              onClick={onEdit}
              aria-expanded={isEditing}
              aria-controls={isEditing ? editorId : undefined}
            />
            <PollNowButton probe={probe} isPending={pollProbe.isPending} title={pollTitle} onPoll={() => pollProbe.mutate(probe.id)} />
            <PauseButton probe={probe} isPending={setPaused.isPending} onToggle={() => setPaused.mutate({ id: probe.id, isPaused: !probe.isPaused })} />
            <IconButton
              icon={Trash2}
              tone="danger"
              label={`Delete ${probe.name}`}
              title="Delete"
              onClick={onAskDelete}
              aria-expanded={isConfirmingDelete}
              aria-controls={isConfirmingDelete ? confirmId : undefined}
            />
          </span>
          <button
            type="button"
            onClick={() => setIsMoreOpen((open) => !open)}
            aria-expanded={isMoreOpen}
            aria-controls={isMoreOpen ? moreId : undefined}
            aria-label={`More actions for ${probe.name}`}
            className={`${ROW_TEXT_BUTTON} aria-expanded:border-line-strong aria-expanded:bg-bg aria-expanded:text-text lg:hidden`}
          >
            <Ellipsis aria-hidden="true" size={16} strokeWidth={2} />
            More
          </button>
        </span>
      </div>
      {isMoreOpen ? (
        <div id={moreId} className="flex flex-wrap items-center justify-end gap-2 border-t border-line bg-bg px-3.5 py-2.5 lg:hidden">
          <button
            type="button"
            onClick={() => {
              setIsMoreOpen(false)
              onEdit()
            }}
            aria-label={`Edit ${probe.name}`}
            className={BUTTON_SECONDARY}
          >
            <Pencil aria-hidden="true" size={14} strokeWidth={2} />
            Edit
          </button>
          <button
            type="button"
            onClick={() => pollProbe.mutate(probe.id)}
            disabled={probe.isPaused || pollProbe.isPending}
            aria-busy={pollProbe.isPending || undefined}
            title={pollTitle}
            aria-label={`Poll now: ${probe.name}`}
            className={BUTTON_SECONDARY}
          >
            <RefreshCw aria-hidden="true" size={14} strokeWidth={2} className={pollProbe.isPending ? 'motion-safe:animate-spin' : undefined} />
            Poll now
          </button>
          <button
            type="button"
            onClick={() => setPaused.mutate({ id: probe.id, isPaused: !probe.isPaused })}
            disabled={setPaused.isPending}
            aria-label={`${probe.isPaused ? 'Unpause' : 'Pause'} ${probe.name}`}
            className={BUTTON_SECONDARY}
          >
            {probe.isPaused ? <Play aria-hidden="true" size={14} strokeWidth={2} /> : <Pause aria-hidden="true" size={14} strokeWidth={2} />}
            {probe.isPaused ? 'Unpause' : 'Pause'}
          </button>
          <button
            type="button"
            onClick={() => {
              setIsMoreOpen(false)
              onAskDelete()
            }}
            aria-label={`Delete ${probe.name}`}
            className={`${BUTTON_SECONDARY} text-down hover:border-down`}
          >
            <Trash2 aria-hidden="true" size={14} strokeWidth={2} />
            Delete
          </button>
        </div>
      ) : null}
      {/*
        A strip under the row rather than buttons swapped into the action cell: the cell is a fixed
        216px so the columns line up, and the question needs room to say that a probe in several
        groups leaves all of them — deleting from one section is not "remove from this group".
      */}
      {isConfirmingDelete ? (
        <ConfirmStrip
          id={confirmId}
          question={
            alsoIn.length > 0
              ? `Delete ${probe.name}? It also leaves ${alsoIn.join(', ')}.`
              : `Delete ${probe.name}?`
          }
          confirmLabel={`Confirm delete ${probe.name}`}
          cancelLabel={`Cancel delete ${probe.name}`}
          onConfirm={() => deleteProbe.mutate(probe.id, { onSuccess: onCancelDelete })}
          onCancel={onCancelDelete}
          isPending={deleteProbe.isPending}
        />
      ) : null}
      {/*
        A poll that ran shows in the row's chip whatever it found, Down included — that is not an
        error. What lands here is a poll that never ran (a 409: paused meanwhile, or already being
        polled) or a request that failed; without it the button would just stop spinning. It clears
        on the next press.
      */}
      {pollProbe.isError ? (
        <p role="alert" className="border-t border-down/40 bg-down-bg px-4 py-2.5 text-[13.5px] font-medium text-down">
          {problemDetail(pollProbe.error) ?? `Could not poll ${probe.name}. Try again.`}
        </p>
      ) : null}
      {isEditing ? (
        <div id={editorId}>
          <ProbeForm probe={probe} groups={groups} variant="inline" onDoneEditing={onDoneEditing} />
        </div>
      ) : null}
    </li>
  )
}


/**
 * "Poll now" as a word on the desktop row (critique F22). The visible words lead the accessible
 * name ("Poll now: NAS") so a voice user who says what they see reaches it (WCAG 2.5.3).
 */
function PollNowButton({
  probe,
  isPending,
  title,
  onPoll,
}: {
  probe: Probe
  isPending: boolean
  title: string | undefined
  onPoll: () => void
}) {
  return (
    <button
      type="button"
      onClick={onPoll}
      disabled={probe.isPaused || isPending}
      aria-busy={isPending || undefined}
      title={title}
      aria-label={`Poll now: ${probe.name}`}
      className={ROW_TEXT_BUTTON}
    >
      <RefreshCw aria-hidden="true" size={14} strokeWidth={2} className={isPending ? 'motion-safe:animate-spin' : undefined} />
      Poll now
    </button>
  )
}

/** "Pause" / "Unpause" as a word on the desktop row; named "Pause NAS", visible word first. */
function PauseButton({ probe, isPending, onToggle }: { probe: Probe; isPending: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      disabled={isPending}
      aria-label={`${probe.isPaused ? 'Unpause' : 'Pause'} ${probe.name}`}
      className={ROW_TEXT_BUTTON}
    >
      {probe.isPaused ? <Play aria-hidden="true" size={14} strokeWidth={2} /> : <Pause aria-hidden="true" size={14} strokeWidth={2} />}
      {probe.isPaused ? 'Unpause' : 'Pause'}
    </button>
  )
}

/**
 * Adds a probe (`variant="card"`, the panel at the bottom of the page) or edits one
 * (`variant="inline"`, opened inside that probe's row). Same fields either way; the inline one
 * drops the panel chrome and takes focus, since the button that opened it is right above.
 */
function ProbeForm({
  probe,
  groups,
  variant,
  onDoneEditing,
}: {
  probe: Probe | null
  groups: ProbeGroup[]
  variant: 'card' | 'inline'
  onDoneEditing: () => void
}) {
  const createProbe = useCreateProbe()
  const updateProbe = useUpdateProbe()
  const isEditing = probe !== null
  const isInline = variant === 'inline'
  const Heading = isInline ? 'h3' : 'h2'
  const nameRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (isInline) {
      nameRef.current?.focus()
    }
  }, [isInline])

  const [name, setName] = useState(probe?.name ?? '')
  const [host, setHost] = useState(probe?.host ?? '')
  const [pollIntervalSeconds, setPollIntervalSeconds] = useState(probe?.pollIntervalSeconds ?? 60)
  const [failureThreshold, setFailureThreshold] = useState(probe?.failureThreshold ?? 2)
  const [groupIds, setGroupIds] = useState<string[]>(probe?.groupIds ?? [])

  // Kind is only ever chosen on the create form — a probe's kind cannot change after
  // creation (ProbeEndpoints ignores it on PUT), so the edit form renders it as text below
  // instead of this state. Unused while editing.
  const [kind, setKind] = useState<'ping' | 'http' | 'message'>(
    probe?.kind === 'http' || probe?.kind === 'message' ? probe.kind : 'ping',
  )

  // HTTP fieldset state — seeded from the probe's own options when editing an HTTP probe,
  // otherwise the domain's own defaults (HttpProbeOptions.cs). Harmless to hold even when
  // the probe is not HTTP; buildHttpPayload() below only reads it when isHttp is true.
  const [method, setMethod] = useState<'head' | 'get'>(probe?.http?.method ?? 'get')
  const [path, setPath] = useState(probe?.http?.path ?? '')
  const [useHttps, setUseHttps] = useState(probe?.http?.useHttps ?? false)
  const [ignoreCertificateErrors, setIgnoreCertificateErrors] = useState(
    probe?.http?.ignoreCertificateErrors ?? false,
  )
  const [timeoutSeconds, setTimeoutSeconds] = useState(probe?.http?.timeoutSeconds ?? 10)
  const [expectedStatusCode, setExpectedStatusCode] = useState(
    probe?.http?.expectedStatusCode !== null && probe?.http?.expectedStatusCode !== undefined
      ? String(probe.http.expectedStatusCode)
      : '',
  )
  const [expectedStatusCodeNegate, setExpectedStatusCodeNegate] = useState(
    probe?.http?.expectedStatusCodeNegate ?? false,
  )
  const [expectedBodyText, setExpectedBodyText] = useState(probe?.http?.expectedBodyText ?? '')
  const [expectedBodyTextNegate, setExpectedBodyTextNegate] = useState(
    probe?.http?.expectedBodyTextNegate ?? false,
  )
  const [credentialType, setCredentialType] = useState<'none' | 'bearer' | 'basic'>(
    probe?.http?.credential.type ?? 'none',
  )
  const [credentialUsername, setCredentialUsername] = useState(probe?.http?.credential.username ?? '')
  const [secret, setSecret] = useState('')
  const hasStoredSecret = probe?.http?.credential.hasSecret ?? false
  // Reveal the secret input immediately unless there is something to replace — the "Replace
  // credential" affordance plan 003's Step 6 asks for (never pre-fill a stored secret).
  const [replaceCredential, setReplaceCredential] = useState(!hasStoredSecret)

  const mutation = isEditing ? updateProbe : createProbe
  const isHttp = isEditing ? probe.kind === 'http' : kind === 'http'
  const isMessage = isEditing ? probe.kind === 'message' : kind === 'message'

  // Only fetched while the form is actually offering reporters: src/test/fetch.ts throws on an
  // undeclared path, so an unconditional query here would force every existing probe-page test
  // to declare /api/v1/reporters. See useReporters' own comment.
  const reporters = useReporters({ enabled: isMessage })
  const showSecretInput = credentialType !== 'none' && (!hasStoredSecret || replaceCredential)

  function toggleGroup(id: string) {
    setGroupIds((current) => (current.includes(id) ? current.filter((g) => g !== id) : [...current, id]))
  }

  function buildHttpPayload(): HttpProbeOptionsInput | undefined {
    if (!isHttp) {
      return undefined
    }

    const trimmedPath = path.trim()
    const trimmedExpectedStatus = expectedStatusCode.trim()
    const trimmedExpectedBody = expectedBodyText.trim()

    return {
      method,
      path: trimmedPath,
      useHttps,
      ignoreCertificateErrors,
      timeoutSeconds,
      expectedStatusCode: trimmedExpectedStatus === '' ? null : Number(trimmedExpectedStatus),
      expectedStatusCodeNegate,
      // A HEAD response has no body — ProbeEndpoints 400s a HEAD probe with a body
      // expectation, so this never sends one regardless of leftover form state.
      expectedBodyText: method === 'head' || trimmedExpectedBody === '' ? null : trimmedExpectedBody,
      expectedBodyTextNegate,
      credential: {
        type: credentialType,
        username: credentialType === 'basic' ? credentialUsername.trim() : null,
        ...(showSecretInput ? { secret } : {}),
      },
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    const trimmedName = name.trim()
    const trimmedHost = host.trim()
    const http = buildHttpPayload()

    if (isEditing && probe) {
      updateProbe.mutate(
        {
          id: probe.id,
          name: trimmedName,
          host: trimmedHost,
          pollIntervalSeconds,
          failureThreshold,
          groupIds,
          http,
        },
        { onSuccess: onDoneEditing },
      )
      return
    }

    createProbe.mutate(
      { name: trimmedName, host: trimmedHost, kind, pollIntervalSeconds, failureThreshold, groupIds, http },
      {
        onSuccess: () => {
          setName('')
          setHost('')
          setKind('ping')
          setPollIntervalSeconds(60)
          setFailureThreshold(2)
          setGroupIds([])
          setMethod('get')
          setPath('')
          setUseHttps(false)
          setIgnoreCertificateErrors(false)
          setTimeoutSeconds(10)
          setExpectedStatusCode('')
          setExpectedStatusCodeNegate(false)
          setExpectedBodyText('')
          setExpectedBodyTextNegate(false)
          setCredentialType('none')
          setCredentialUsername('')
          setSecret('')
          setReplaceCredential(true)
          // The new row is the confirmation; the card form folds away (critique F27).
          onDoneEditing()
        },
      },
    )
  }

  // A stored interval outside the steps (set through the API) stays selectable rather than being
  // silently rounded the first time the editor is opened.
  const intervalOptions = POLL_INTERVAL_STEPS.includes(pollIntervalSeconds)
    ? POLL_INTERVAL_STEPS
    : [...POLL_INTERVAL_STEPS, pollIntervalSeconds].toSorted((a, b) => a - b)

  return (
    <form
      onSubmit={onSubmit}
      aria-labelledby="probe-form-heading"
      className={isInline ? INLINE_FORM : CARD_FORM}
    >
      <Heading id="probe-form-heading" className={isInline ? 'text-[14px] font-semibold' : 'text-[15px] font-semibold'}>
        {isEditing ? `Edit ${probe.name}` : 'New probe'}
      </Heading>
      {isEditing ? (
        <p className="text-[14px] text-muted">Kind: {PROBE_KIND_LABEL[probe.kind]} — cannot be changed after creation.</p>
      ) : null}
      {/*
        As many 180px-or-wider columns as fit: the add form has five base fields and the editor
        four (kind is fixed once created), so a fixed column count leaves one of them stranded on
        a row of its own.
      */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,180px),1fr))] gap-4">
        <p className="flex flex-col gap-1">
          <label htmlFor="probe-name" className={FIELD_LABEL}>
            Name
          </label>
          <input
            ref={nameRef}
            id="probe-name"
            name="name"
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
            className={FIELD_INPUT}
          />
        </p>
        {/*
          A message probe adds no per-kind fieldset, unlike 003/004/005 — it has no options at all,
          because what it watches is a reporter and when it next expects to hear from it is the
          reporter's own business. What it replaces instead is this control: `Probe.Host` holds the
          reporter's identifier (plan 021's Decision 3), which the API validates against an existing
          reporter, so a free-text field here would be a way to typo a probe into permanent Unknown.
          Any later kind whose host is a chosen thing rather than a typed one follows this shape.
        */}
        {isMessage ? (
          reporters.data?.length ? (
            <p className="flex flex-col gap-1">
              <label htmlFor="probe-host" className={FIELD_LABEL}>
                Reporter
              </label>
              <select
                id="probe-host"
                name="host"
                required
                value={host}
                onChange={(event) => setHost(event.target.value)}
                className={FIELD_INPUT}
              >
                <option value="">Choose a reporter</option>
                {reporters.data.map((reporter) => (
                  <option key={reporter.id} value={reporter.identifier}>
                    {reporter.name}
                  </option>
                ))}
              </select>
            </p>
          ) : (
            <p className="text-[14px] text-muted">
              No reporters yet.{' '}
              <Link
                to="/admin/reporters"
                className="text-text underline decoration-line-strong underline-offset-[3px] hover:decoration-text"
              >
                Add a reporter
              </Link>{' '}
              before adding a message probe.
            </p>
          )
        ) : (
          <p className="flex flex-col gap-1">
            {/* Not "Host" (critique F28): for an HTTP probe it is only the server part of the URL. */}
            <label htmlFor="probe-host" className={FIELD_LABEL}>
              Host name or IP address
            </label>
            <input
              id="probe-host"
              name="host"
              required
              value={host}
              onChange={(event) => setHost(event.target.value)}
              className={FIELD_INPUT}
            />
          </p>
        )}
        {isEditing ? null : (
          <p className="flex flex-col gap-1">
            <label htmlFor="probe-kind" className={FIELD_LABEL}>
              Kind
            </label>
            <select
              id="probe-kind"
              name="kind"
              value={kind}
              onChange={(event) => setKind(event.target.value as 'ping' | 'http' | 'message')}
              className={FIELD_INPUT}
            >
              {CREATABLE_KINDS.map((option) => (
                <option key={option} value={option}>
                  {PROBE_KIND_LABEL[option]}
                </option>
              ))}
            </select>
          </p>
        )}
        <p className="flex flex-col gap-1">
          <label htmlFor="probe-poll-interval" className={FIELD_LABEL}>
            Check every
          </label>
          <select
            id="probe-poll-interval"
            name="pollIntervalSeconds"
            value={pollIntervalSeconds}
            onChange={(event) => setPollIntervalSeconds(Number(event.target.value))}
            className={FIELD_INPUT}
          >
            {intervalOptions.map((seconds) => (
              <option key={seconds} value={seconds}>
                {formatDuration(seconds)}
              </option>
            ))}
          </select>
        </p>
        <p className="flex flex-col gap-1">
          {/* "Failure threshold" said nothing about what crossing it does (critique F28). */}
          <label htmlFor="probe-failure-threshold" className={FIELD_LABEL}>
            Mark down after
          </label>
          <select
            id="probe-failure-threshold"
            name="failureThreshold"
            value={failureThreshold}
            onChange={(event) => setFailureThreshold(Number(event.target.value))}
            className={FIELD_INPUT}
          >
            {FAILURE_THRESHOLD_STEPS.map((count) => (
              <option key={count} value={count}>
                {count === 1 ? '1 failed check' : `${String(count)} failed checks in a row`}
              </option>
            ))}
          </select>
        </p>
      </div>
      {isHttp ? (
        // 004 (SMB) and 005 (SNMP) add a sibling fieldset here, keyed the same way, rather
        // than restructuring this block — see plan 003's Step 6 and its Maintenance notes.
        <fieldset id="probe-http-fieldset" className={FIELDSET}>
          <legend className={LEGEND}>HTTP</legend>
          <p className="flex flex-col gap-1">
            <label htmlFor="probe-http-method" className={FIELD_LABEL}>
              Method
            </label>
            <select
              id="probe-http-method"
              value={method}
              onChange={(event) => setMethod(event.target.value as 'head' | 'get')}
              className={FIELD_INPUT}
            >
              <option value="get">GET</option>
              <option value="head">HEAD</option>
            </select>
          </p>
          <p className="flex flex-col gap-1">
            <label htmlFor="probe-http-path" className={FIELD_LABEL}>
              Path
            </label>
            <input
              id="probe-http-path"
              required
              value={path}
              onChange={(event) => setPath(event.target.value)}
              className={FIELD_INPUT}
            />
          </p>
          {/*
            The address the fields add up to (critique F28): host, path and the HTTPS box are three
            separate controls, and the URL they make was only visible after saving, in the row.
          */}
          {host.trim() !== '' ? (
            <p className="text-[13px] text-muted">
              Requests <span className="mono break-all text-text">{`${useHttps ? 'https' : 'http'}://${host.trim()}/${path.trim().replace(/^\/+/, '')}`}</span>
            </p>
          ) : null}
          <p className="flex flex-col gap-1">
            <label htmlFor="probe-http-timeout" className={FIELD_LABEL}>
              Timeout (seconds)
            </label>
            <input
              id="probe-http-timeout"
              type="number"
              min={1}
              max={25}
              required
              value={timeoutSeconds}
              onChange={(event) => setTimeoutSeconds(Number(event.target.value))}
              className={FIELD_INPUT}
            />
          </p>
          <p>
            <label className="flex items-center gap-2 text-[14px] text-text">
              <input
                type="checkbox"
                checked={useHttps}
                onChange={(event) => setUseHttps(event.target.checked)}
                className={CHECKBOX}
              />
              Use HTTPS
            </label>
          </p>
          <p>
            <label className="flex items-center gap-2 text-[14px] text-text">
              <input
                type="checkbox"
                checked={ignoreCertificateErrors}
                onChange={(event) => setIgnoreCertificateErrors(event.target.checked)}
                className={CHECKBOX}
              />
              Skip certificate validation (self-signed certificates)
            </label>
          </p>
          <p className="flex flex-col gap-1">
            <label htmlFor="probe-http-expected-status" className={FIELD_LABEL}>
              Expected status code
            </label>
            <input
              id="probe-http-expected-status"
              type="number"
              value={expectedStatusCode}
              onChange={(event) => setExpectedStatusCode(event.target.value)}
              className={FIELD_INPUT}
            />
          </p>
          <p>
            <label className="flex items-center gap-2 text-[14px] text-text">
              <input
                type="checkbox"
                checked={expectedStatusCodeNegate}
                onChange={(event) => setExpectedStatusCodeNegate(event.target.checked)}
                className={CHECKBOX}
              />
              Treat that status code as unexpected instead
            </label>
          </p>
          {method === 'get' ? (
            <>
              <p className="flex flex-col gap-1">
                <label htmlFor="probe-http-expected-body" className={FIELD_LABEL}>
                  Expected body text
                </label>
                <input
                  id="probe-http-expected-body"
                  value={expectedBodyText}
                  onChange={(event) => setExpectedBodyText(event.target.value)}
                  className={FIELD_INPUT}
                />
              </p>
              <p>
                <label className="flex items-center gap-2 text-[14px] text-text">
                  <input
                    type="checkbox"
                    checked={expectedBodyTextNegate}
                    onChange={(event) => setExpectedBodyTextNegate(event.target.checked)}
                    className={CHECKBOX}
                  />
                  Treat that body text as unexpected instead
                </label>
              </p>
            </>
          ) : null}
          <fieldset className={FIELDSET}>
            <legend className={LEGEND}>Credential</legend>
            <p className="flex flex-col gap-1">
              <label htmlFor="probe-http-credential-type" className={FIELD_LABEL}>
                Credential type
              </label>
              <select
                id="probe-http-credential-type"
                value={credentialType}
                onChange={(event) => setCredentialType(event.target.value as 'none' | 'bearer' | 'basic')}
                className={FIELD_INPUT}
              >
                <option value="none">None</option>
                <option value="bearer">Bearer token</option>
                <option value="basic">Basic auth</option>
              </select>
            </p>
            {credentialType === 'basic' ? (
              <p className="flex flex-col gap-1">
                <label htmlFor="probe-http-credential-username" className={FIELD_LABEL}>
                  Username
                </label>
                <input
                  id="probe-http-credential-username"
                  required
                  value={credentialUsername}
                  onChange={(event) => setCredentialUsername(event.target.value)}
                  className={FIELD_INPUT}
                />
              </p>
            ) : null}
            {credentialType !== 'none' ? (
              showSecretInput ? (
                <p className="flex flex-col gap-1">
                  <label htmlFor="probe-http-credential-secret" className={FIELD_LABEL}>
                    {credentialType === 'bearer' ? 'Bearer token' : 'Password'}
                  </label>
                  <input
                    id="probe-http-credential-secret"
                    type="password"
                    value={secret}
                    onChange={(event) => setSecret(event.target.value)}
                    className={FIELD_INPUT}
                  />
                  {hasStoredSecret ? (
                    <button
                      type="button"
                      onClick={() => {
                        setReplaceCredential(false)
                        setSecret('')
                      }}
                      className={`${BUTTON_SECONDARY} w-fit`}
                    >
                      Keep the current secret
                    </button>
                  ) : null}
                </p>
              ) : (
                <p className="text-[14px] text-muted">
                  A secret is already set.{' '}
                  <button type="button" onClick={() => setReplaceCredential(true)} className={`${BUTTON_SECONDARY} ml-1`}>
                    Replace credential
                  </button>
                </p>
              )
            ) : null}
          </fieldset>
        </fieldset>
      ) : null}
      <fieldset className={FIELDSET}>
        <legend className={LEGEND}>Groups</legend>
        {groups.length === 0 ? (
          <p className="text-[14px] text-muted">
            No groups yet. <Link to="/admin/probe-groups" className="text-text underline decoration-line-strong underline-offset-[3px] hover:decoration-text">Add one</Link>.
          </p>
        ) : (
          // Pills in a wrapping row rather than one checkbox per line: a household with six groups
          // otherwise spends six lines of every editor on them. The whole pill is the label, so it
          // is the 40px target, not the 16px box inside it.
          <p className="flex flex-wrap gap-2">
            {groups.map((group) => (
              <label
                key={group.id}
                className="inline-flex h-10 items-center gap-2 rounded-full border border-line px-3.5 text-[14px] text-text hover:border-line-strong has-checked:border-line-strong has-checked:bg-bg"
              >
                <input
                  type="checkbox"
                  checked={groupIds.includes(group.id)}
                  onChange={() => toggleGroup(group.id)}
                  className={CHECKBOX}
                />
                {group.name}
              </label>
            ))}
          </p>
        )}
      </fieldset>
      {mutation.isError ? <p role="alert" className={ALERT}>{problemDetail(mutation.error) ?? 'Could not save the probe. Try again.'}</p> : null}
      <p className="flex gap-2">
        <button type="submit" disabled={mutation.isPending} className={BUTTON_PRIMARY}>
          {isEditing ? 'Save changes' : 'Add probe'}
        </button>
        {/* The card form has a Cancel too now that it opens on demand (critique F27). */}
        <button type="button" onClick={onDoneEditing} className={BUTTON_SECONDARY}>
          Cancel
        </button>
      </p>
    </form>
  )
}
