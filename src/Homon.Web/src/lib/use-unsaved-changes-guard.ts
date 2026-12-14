import { useEffect } from 'react'

export const UNSAVED_CHANGES_QUESTION = 'Leave this page? Your unsaved changes will be lost.'

/**
 * Asks before unsaved work is thrown away (critique F31): the page editor and the Alerts form used
 * to drop edits silently on a tab close or a click on any link.
 *
 * Two halves, because the SPA is mounted under a declarative `<BrowserRouter>`, not a data router,
 * so React Router's `useBlocker` is not available to it (switching `main.tsx` to
 * `createBrowserRouter` was rejected as a much larger change than one guard):
 *
 * - `beforeunload` covers a reload, a tab close and typing another address. The browser shows its
 *   own wording; the string is ignored by every current browser but must be set for some to ask.
 * - A capture-phase click listener on the document covers in-app links (the banner, "‹ Admin",
 *   a row's link). It runs before React's own listener on the root, so cancelling it stops both
 *   the router's navigation and the browser's. Links that open a new tab, modified clicks and
 *   in-page anchors leave this page's state alone and are let through.
 *
 * Not covered: the browser's own Back button inside the SPA (a popstate cannot be cancelled
 * without a data router). The dirty marker beside Save is the remaining signal there.
 */
export function useUnsavedChangesGuard(isDirty: boolean) {
  useEffect(() => {
    if (!isDirty) {
      return
    }

    function onBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = UNSAVED_CHANGES_QUESTION
    }

    function onClick(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return
      }

      const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null

      if (!(anchor instanceof HTMLAnchorElement) || (anchor.target !== '' && anchor.target !== '_self')) {
        return
      }

      const destination = new URL(anchor.href, window.location.href)
      const isSamePage =
        destination.origin === window.location.origin &&
        destination.pathname === window.location.pathname &&
        destination.search === window.location.search

      if (isSamePage) {
        return
      }

      if (!window.confirm(UNSAVED_CHANGES_QUESTION)) {
        event.preventDefault()
        event.stopPropagation()
      }
    }

    window.addEventListener('beforeunload', onBeforeUnload)
    document.addEventListener('click', onClick, true)

    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload)
      document.removeEventListener('click', onClick, true)
    }
  }, [isDirty])
}
