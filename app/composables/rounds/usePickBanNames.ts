import { gameCover } from '~/utils/library/game-cover'
import { describeGame } from '~/utils/library/describe-game'
import type { EventView } from '~~/shared/event'

/** A game as Pick & Ban's blocks draw it: its name, cover and players. */
export interface PickBanGameFace {
  id: string
  name: string
  cover: string | null
  players: string | null
}

/**
 * What Pick & Ban's blocks (PickBanBlock, PickBanWaiting, PickBanLastGame) name alike (#1066): the viewer's own Party, a Party as „euch“ / „dir“ for the
 * viewer's own and by its name for every other, and a game by its face in the pool. `turnTeam` is the running turn's word on the viewer's Party (the read's
 * `turn.own`): while it answers a number or null, that is the own Party; while it answers undefined (no turn), the viewer's Seat is.
 */
export function usePickBanNames(view: () => EventView, turnTeam: () => number | null | undefined = () => undefined) {
  const { t } = useI18n()
  const { ffa, nameOf } = useParties(() => view().teams)

  const ownTeam = computed(() => {
    const fromTurn = turnTeam()
    if (fromTurn !== undefined) return fromTurn
    const me = view().members.find(member => member.id === view().viewerId)
    return me?.zone === 'team' ? me.team : null
  })
  /** „euch“ / „dir“ for the viewer's own Party, else its name (25-pick-und-ban § Copy keys: `{party}` in „von“). */
  const partyOf = (team: number) => (team === ownTeam.value ? t(ffa.value ? 'pickBan.usFfa' : 'pickBan.us') : nameOf(team))

  /** A game's face in the Event's pool, or null for a game that is not in it (a waiting pick is). */
  function poolGameOf(id: string): PickBanGameFace | null {
    const face = view().pool?.find(game => game.id === id)
    if (!face) return null
    return { id, name: face.name, cover: gameCover(face), players: describeGame({ playersMin: face.playersMin ?? null, playersMax: face.playersMax ?? null, suitabilities: [] }, t).playersCompact }
  }

  return { ownTeam, partyOf, poolGameOf }
}
