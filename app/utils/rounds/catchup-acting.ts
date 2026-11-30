import { pickStage } from '~/utils/rounds/pick-stage'
import type { EventView } from '~~/shared/event'
import type { BanView, PickView, VetoView } from '~~/shared/stage'

// Whether the viewer's Party acts in a catch-up turn now (24-aufholjagd § LoserBanPanel, § LoserPickPanel). One place for the panels (they offer
// their hold then) and the stage (on a phone the hold sits in the action bar, so the stage keeps room for it under its last block, § EventPage).

/** The viewer's Party trails, may ban or pass now (`own.rejection` null) and has not decided yet. */
export function banActing(bans: BanView | null | undefined): boolean {
  const own = bans?.own
  if (!own || own.rejection !== null) return false
  return bans.parties.some(party => party.team === own.team && party.state === 'open')
}

/** The viewer's Party is the one that picks, while it picks (not while its pick's Veto window runs). */
export function pickActing(picks: PickView | null | undefined, vetoes: VetoView | null | undefined): boolean {
  return pickStage(picks, vetoes) === 'pick' && picks!.own !== null && picks!.own.rejection === null
}

/** The action bar is due: the viewer bans on a wheel whose games it reads (the ban panel is there only then, StageWheel), or picks. */
export function catchupBarDue(view: Pick<EventView, 'bans' | 'picks' | 'vetoes'> & { wheel: Pick<NonNullable<EventView['wheel']>, 'slices'> | null }): boolean {
  return (banActing(view.bans) && !!view.wheel?.slices) || pickActing(view.picks, view.vetoes)
}
