// The two fixed sets of colours of the Share image (#686, note docs/design_handoff_compies/26-ergebnis-bild-dunkel.md): `light` is the picture
// every version before 0.32 drew, to the pixel; `dark` is the note's „Dunkel“. Literal hex only, picked per render: Satori reads no CSS
// variable and the note allows no `rgba`. The dark values are the app's dark tokens (28-gedrucktes-dunkel.md). The eight Team colours and their ink (shared/team-colors.ts) are the same in both.
// The note's rule: a *line* is an edge that sits on the paper (cream in the dark version), a *seam* an edge between two colour fields
// (it stays dark). In the light version both are `#151515`.
import type { ShareLook } from './share-image'
import { SURFACE } from './team-colors'

export interface SharePalette {
  /** The picture's background. */
  paper: string
  /** The „+n weitere“ band and the stripe of a game nobody won. */
  surface: string
  /** The text on the paper: places, names, points, heads; and on the surface. */
  ink: string
  /** The muted text: the count of Parties, „+n weitere“, the legend. */
  ink2: string
  /** Every edge on the paper: the frame, the panel's edge, the heads' rules, a TeamMark's ring in the rows, a stripe's outline. */
  line: string
  /** Every edge between colour fields: a band's top, a stripe's segments, the ring of a TeamMark on a Team colour. */
  seam: string
  header: string
  headerEvent: string
  headerMuted: string
  headerRule: string
  /** The rule under each row of the Standings. */
  softRule: string
  /** „COMPIES“ and the tie bar. */
  primary: string
  /** The tie bar's text. */
  onPrimary: string
  /** A TeamMark on a Team colour (the panel, the bands): its disc and its symbol; its ring is the seam. */
  markDisc: string
  markSymbol: string
}

export const SHARE_PALETTES: Record<ShareLook, SharePalette> = {
  light: {
    paper: '#fff3df', surface: SURFACE, ink: '#151515', ink2: '#5d5650', line: '#151515', seam: '#151515',
    header: '#151515', headerEvent: '#fff3df', headerMuted: '#b9ad9f', headerRule: '#5d5650', softRule: '#dacfbf',
    primary: '#ffd23f', onPrimary: '#151515', markDisc: SURFACE, markSymbol: '#151515',
  },
  dark: {
    paper: '#1c1b19', surface: '#37342f', ink: '#f7efe1', ink2: '#c6bbac', line: '#f7efe1', seam: '#050505',
    header: '#050505', headerEvent: '#f7efe1', headerMuted: '#c6bbac', headerRule: '#8d857a', softRule: '#43413d',
    primary: '#ffd23f', onPrimary: '#151515', markDisc: '#37342f', markSymbol: '#f7efe1',
  },
}
