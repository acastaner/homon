import type { ReactNode } from 'react'

/*
 * The one control for "this feature is on" (critique F24): Tempo's "Show Tempo on the
 * dashboard", Alerts' "Send alert emails" and a page's "Published" all use it, where they used
 * to be a switch on one page and a browser checkbox on the other two. Choices that are not an
 * on/off for a whole feature (which groups, which colours) stay checkboxes, styled by `CHECKBOX`.
 *
 * A native checkbox with role="switch" (Tempo's OQ-12): keyboard-operable with no custom
 * handling, named by its label, and still found by `getByLabel(...)` and `.check()`. Transparent
 * and laid exactly over the track rather than `sr-only`: an `sr-only` input sits under the track,
 * so a pointer (or Playwright's `.check()`) aimed at the input hits the track instead and never
 * toggles it. The track is drawn from the input's state through `peer-*`, and the focus ring is
 * drawn on the track because the input itself is invisible. The state is also the knob's
 * position and fill, never colour alone.
 *
 * `hint` renders muted under the label and is tied to the input with aria-describedby, so the
 * consequence of the setting is read with it.
 */
export function Switch({
  checked,
  onChange,
  label,
  hint,
  id,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  label: ReactNode
  hint?: ReactNode
  /** Needed only with a hint, to tie it to the input. */
  id?: string
}) {
  const hintId = hint && id ? `${id}-hint` : undefined
  return (
    <span className="flex flex-col gap-1">
      <label className="relative flex min-h-10 w-fit cursor-pointer items-center gap-3">
        <input
          id={id}
          type="checkbox"
          role="switch"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          aria-describedby={hintId}
          className="peer absolute top-1/2 left-0 z-10 m-0 h-5 w-9 -translate-y-1/2 cursor-pointer opacity-0"
        />
        <span
          aria-hidden="true"
          className="relative h-5 w-9 shrink-0 rounded-full border border-line-strong bg-bg transition-colors peer-checked:border-text peer-checked:bg-text peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-text after:absolute after:top-0.5 after:left-0.5 after:size-3.5 after:rounded-full after:bg-muted after:transition-transform peer-checked:after:translate-x-4 peer-checked:after:bg-bg motion-reduce:transition-none motion-reduce:after:transition-none"
        />
        <span className="text-[14px] font-medium text-text">{label}</span>
      </label>
      {hint ? (
        <span id={hintId} className="text-[13px] text-muted">
          {hint}
        </span>
      ) : null}
    </span>
  )
}
