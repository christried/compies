import type { PickView, VetoView } from '~~/shared/stage'

// What the stage shows of Loser's Pick (#1064, 24-aufholjagd § EventPage, frames B1 to B10), from the Event read's pick turn (`picks`, #665) and the
// Vetoes' window. One place for the wheel block (StageWheel: where the panel stands) and the panel (LoserPickPanel: what it says), so both agree.

/**
 * `pick`: one Trailing Party picks, the panel takes the wheel's place. `chosen`: its pick's Veto window runs (until the reveal), the panel shows the
 * pick in the wheel's place. `wheel`: nobody picks alone (before the first Result, everyone level, several trailing), the block stands beside the
 * wheel. Null: no turn (a Draw is open otherwise, a Result is awaited, the Game count is reached, …) or another mode.
 */
export type PickStage = 'pick' | 'chosen' | 'wheel' | null

export function pickStage(picks: Pick<PickView, 'closed' | 'picker'> | null | undefined, vetoes: Pick<VetoView, 'draw' | 'revealed'> | null | undefined): PickStage {
  if (!picks) return null
  const draw = vetoes?.draw
  if (draw?.kind === 'pick' && draw.team !== null && vetoes!.revealed === null) return 'chosen'
  if (picks.closed !== null) return null
  return picks.picker === null ? 'wheel' : 'pick'
}
