import type { TempoMark } from '@/lib/tempo'

/*
 * Tokens only, no new hue (the Tempo surface brief): Blue is `source-1`, White is the `text` colour
 * with a `line-strong` ring so it holds its edge on a light surface, Red is `down`. The dashboard
 * (#30) adds the two marks that are not colours: "not announced yet" is a bare `line-strong` ring
 * with no fill, and Unknown is the `unknown` fill, as docs/design/tempo/tempo.html draws them.
 */
const FILL: Record<TempoMark, string> = {
  blue: 'bg-source-1',
  white: 'bg-text shadow-[inset_0_0_0_1px_var(--color-line-strong)]',
  red: 'bg-down',
  notAnnounced: 'shadow-[inset_0_0_0_1.5px_var(--color-line-strong)]',
  unknown: 'bg-unknown',
}

/**
 * The 12px Tempo colour mark (`docs/design/tempo/tempo.html`, `.sw`). Decorative: it always sits
 * beside the colour word, which is what a screen reader hears, so it is hidden from them. Shared by
 * the admin page and the dashboard section (#30). `data-tempo-mark` names the mark for the tests,
 * which cannot see a fill.
 */
export function TempoSwatch({ colour }: { colour: TempoMark }) {
  return (
    <span
      aria-hidden="true"
      data-tempo-mark={colour}
      className={`inline-block size-3 shrink-0 rounded-[2px] align-[-1px] ${FILL[colour]}`}
    />
  )
}
