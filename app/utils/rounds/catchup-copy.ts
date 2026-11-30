import { joinNames } from '~/utils/common/list'
import { shownPerson } from '~/utils/common/shown-person'
import type { Translate } from '~/utils/setup/settings-summary'
import type { MemberView } from '~~/shared/event'

// The copy both catch-up panels share (24-aufholjagd § LoserBanPanel, § LoserPickPanel): a Party's „überlegen“ line, which `CatchupThinking` shows
// in a Party's card and `LoserBanPanel` in the row of each Party that trails together, and the free-for-all form of a key.

/** A Player of a Party that thinks, as the viewer is shown them (`shownPerson`: a Deleted User reads „Gelöschtes Konto“, with no picture). */
export interface ThinkingPlayer { id: string, name: string, image: string | null }

/**
 * A Party while it thinks: in Teams the team's Members by their shown names, and „Mats und Ronja überlegen“; in free-for-all, and for a team
 * without Players, the Party's own name („Pia überlegt“), as its mark carries the picture already.
 */
export function thinkingOf(team: number, members: readonly MemberView[], party: { ffa: boolean, partyName: string }, t: Translate): { players: ThinkingPlayer[], line: string } {
  const players = party.ffa
    ? []
    : members.filter(member => member.zone === 'team' && member.team === team).map((member) => {
        const { name, image } = shownPerson(member, t)
        return { id: member.id, name, image }
      })
  if (players.length === 0) return { players, line: t('catchup.thinking', { names: party.partyName }, 1) }
  return { players, line: t('catchup.thinking', { names: joinNames(players.map(player => player.name)) }, players.length) }
}

/** The key of a catch-up text in the Format: free-for-all has a form of its own (`…Ffa`) where the text speaks to or of a Party as one Player. */
export function catchupForm(key: string, ffa: boolean): string {
  return ffa ? `${key}Ffa` : key
}
