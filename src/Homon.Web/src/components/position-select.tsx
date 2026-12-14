/**
 * A row's "#" cell, as a select of every position in its list (critique F40). ↑ and ↓ stay for
 * the one-step nudge; this is the long move, which at forty probes would otherwise be twenty
 * presses of ↓. Drawn as the plain mono number it replaces until hovered or focused, so the
 * column still reads as a count, not a column of form fields.
 *
 * A list of one has nowhere to go, so it gets the bare number and no control.
 *
 * Named "Position of NAS" (plus `labelSuffix`, " in Storage", where the same probe can be a row in
 * two sections), so a screen reader hears what the number is and which row it moves.
 */
export function PositionSelect({
  name,
  position,
  count,
  onMoveTo,
  labelSuffix = '',
}: {
  name: string
  /** 1-based. */
  position: number
  count: number
  /** Receives the 0-based index to move to. */
  onMoveTo: (index: number) => void
  labelSuffix?: string
}) {
  const label = String(position).padStart(2, '0')

  if (count <= 1) {
    return <span className="mono text-right text-[13px] text-muted">{label}</span>
  }

  return (
    <select
      aria-label={`Position of ${name}${labelSuffix}`}
      title="Move to position"
      value={position}
      onChange={(event) => onMoveTo(Number(event.target.value) - 1)}
      className="mono h-10 w-full cursor-pointer appearance-none rounded-md border border-transparent bg-transparent px-1 text-right text-[13px] text-muted hover:border-line-strong hover:bg-bg hover:text-text focus-visible:border-line-strong focus-visible:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-text"
    >
      {Array.from({ length: count }, (_, index) => (
        <option key={index} value={index + 1}>
          {String(index + 1).padStart(2, '0')}
        </option>
      ))}
    </select>
  )
}
