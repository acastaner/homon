import { useEffect, useState } from 'react'

/**
 * Below this width the reader pages fold their tables into the brief's two-line rows, sort each
 * dashboard section by severity, put Weather before the services, and move the banner's refresh
 * and sign-out controls into the page (docs/design-brief.md, Services and Banner).
 *
 * `lg` (1024px), not `sm` (640px): the dashboard table's six columns are 440px of fixed width plus
 * a Service and a Detail column, and between 640 and 1024 that left Detail some 80px — a tablet
 * got a table squeezed into a column of one word per line. The two-line row reads well at any
 * width up to here. It must stay in step with the `max-lg:` utilities the folded tables use, which
 * is why it is one constant in one module rather than a number in each page.
 */
export const PHONE_MEDIA_QUERY = '(max-width: 1023.98px)'

/** True when `matchMedia` is unavailable — the jsdom test environment does not implement it. */
function supportsMatchMedia(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
}

/**
 * Whether the viewport is in the folded, phone-and-tablet layout. Always `false` in jsdom, so every
 * unit test sees the desktop markup — which is also why the components that use this render ONE
 * instance of a node and choose where it goes, never a `hidden`/`lg:block` pair: with no stylesheet
 * in jsdom both copies of a pair would resolve and every strict-mode query on them would throw.
 */
export function useIsPhoneViewport(): boolean {
  const [isPhone, setIsPhone] = useState(() => (supportsMatchMedia() ? window.matchMedia(PHONE_MEDIA_QUERY).matches : false))

  useEffect(() => {
    if (!supportsMatchMedia()) {
      return
    }

    const query = window.matchMedia(PHONE_MEDIA_QUERY)
    const onChange = () => setIsPhone(query.matches)

    query.addEventListener('change', onChange)

    return () => query.removeEventListener('change', onChange)
  }, [])

  return isPhone
}
