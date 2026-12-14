import { useEffect, useRef, useState } from 'react'

import { jumpToField } from '@/components/admin-page-header'

/**
 * Whether a list page's add form is open (critique F27). Before this every list page drew its add
 * form open at the bottom of the page, under the very list it adds to, with a "New X" button in
 * the header that only scrolled down to it: two calls to action for one form, and on a phone a
 * form nobody asked for at the end of a long scroll.
 *
 * Now the form is collapsed unless the list is empty — an empty list has nothing else to show, so
 * there the form is the page — and the header's "New X" opens it and puts the cursor in its first
 * field. Cancel closes it and hands focus back to that button, and so does a successful add (the
 * new row is the confirmation; a still-open blank form would read as "it did not take").
 *
 * `isEmpty` must be false while the list is loading, or the form would flash open on every visit.
 * Once the administrator has opened or closed it, their choice wins over `isEmpty`.
 */
export function useCreateFormToggle({
  isEmpty,
  firstFieldId,
  buttonId,
}: {
  isEmpty: boolean
  firstFieldId: string
  buttonId: string
}) {
  const [choice, setChoice] = useState<boolean | null>(null)
  // Where focus goes once the form has rendered (opened) or unmounted (closed). A ref, not state:
  // it is read by the effect that runs after that render, never rendered itself.
  const focusAfterRender = useRef<'field' | 'button' | null>(null)
  const isOpen = choice ?? isEmpty

  useEffect(() => {
    const target = focusAfterRender.current
    focusAfterRender.current = null

    if (target === 'field') {
      jumpToField(firstFieldId)
    } else if (target === 'button') {
      document.getElementById(buttonId)?.focus()
    }
  }, [isOpen, firstFieldId, buttonId])

  function open() {
    if (isOpen) {
      // Already open (an empty list's form, or a second press): just take the reader to it.
      jumpToField(firstFieldId)
      return
    }

    focusAfterRender.current = 'field'
    setChoice(true)
  }

  function close() {
    focusAfterRender.current = 'button'
    setChoice(false)
  }

  return { isOpen, open, close, buttonId }
}
