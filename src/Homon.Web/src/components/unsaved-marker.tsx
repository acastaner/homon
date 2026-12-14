import { CircleDot } from 'lucide-react'

/**
 * "◉ Unsaved changes", beside a form's Save button while what is on screen differs from what is
 * stored (critique F31). Glyph and word, never colour alone; unstable-toned because nothing is
 * wrong yet, there is only something left to do.
 *
 * The wrapper is a polite live region that is always rendered, so the words are announced once
 * when they appear rather than on every keystroke, and nothing is announced on page load.
 */
export function UnsavedMarker({ isDirty }: { isDirty: boolean }) {
  return (
    <span role="status" className="inline-flex min-h-10 items-center">
      {isDirty ? (
        <span className="inline-flex items-center gap-1.5 text-[13px] text-text">
          <CircleDot aria-hidden="true" size={14} strokeWidth={2.25} className="text-unstable" />
          Unsaved changes
        </span>
      ) : null}
    </span>
  )
}
