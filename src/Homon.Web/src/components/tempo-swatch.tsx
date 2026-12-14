import type { TempoColour } from '@/lib/tempo'

/*
 * Tokens only, no new hue (the Tempo surface brief): Blue is `source-1`, White is the `text` colour
 * with a `line-strong` ring so it holds its edge on a light surface, Red is `down`.
 */
const FILL: Record<TempoColour, string> = {
  blue: 'bg-source-1',
  white: 'bg-text shadow-[inset_0_0_0_1px_var(--color-line-strong)]',
  red: 'bg-down',
}

/**
 * The 12px Tempo colour mark (`docs/design/tempo/tempo.html`, `.sw`). Decorative: it always sits
 * beside the colour word, which is what a screen reader hears, so it is hidden from them. Shared by
 * the admin page and the dashboard section (#30).
 */
export function TempoSwatch({ colour }: { colour: TempoColour }) {
  return <span aria-hidden="true" className={`inline-block size-3 shrink-0 rounded-[2px] align-[-1px] ${FILL[colour]}`} />
}
