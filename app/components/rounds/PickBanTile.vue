<script setup lang="ts">
import { Check, Clock, Hourglass } from '@lucide/vue'
import type { BoardTeam } from '~~/shared/event'
import { GamepadIcon, PawnIcon } from '~/utils/common/memphis-icons'

// One Party in a turn of Pick & Ban or in its reveal (#1069, 25-pick-und-ban § PickBanTile, frames B1 to C5): its mark and name, „Ihr“ / „Du“ on the
// viewer's own Party, and what may be said of it. While a turn runs every Party the viewer is not in reads „Geheim“, for everyone: nothing says which
// Party has chosen (spec #1066 § Secrecy). The own Party reads „Noch offen“, the chooser their game with „Deine Wahl“, a teammate „Gewählt“. In the
// reveal each tile shows its Party's game, struck for a ban, or „Keine Wahl“; a Party without a Player „Niemand da“, one seated since the turn started
// „Ab dem nächsten Zug“. Nobody is named as the chooser.
export type PickBanTileState = 'secret' | 'open' | 'chosen' | 'mate' | 'result' | 'none' | 'empty' | 'later'

const props = withDefaults(defineProps<{
  team: number
  teams: readonly BoardTeam[]
  state: PickBanTileState
  /** The viewer sits in this Party. */
  own: boolean
  /** The turn's kind: the own open tile's disc takes its colour. */
  kind: 'ban' | 'pick'
  /** The game of `chosen` and `result`, with its cover (none without a picture). */
  game?: { name: string, cover: string | null } | null
  /** How many Parties chose the same game (`result`). */
  count?: number
}>(), { game: null, count: 1 })

const { t } = useI18n()
const { ffa, faceOf } = useParties(() => props.teams)
const face = computed(() => faceOf(props.team))

const lines = computed((): { big: string, small: string } => {
  switch (props.state) {
    case 'open': return { big: t('pickBan.tile.open'), small: t(ffa.value ? 'pickBan.tile.openSubFfa' : 'pickBan.tile.openSub') }
    case 'chosen': return { big: props.game?.name ?? '', small: t('pickBan.tile.mine') }
    case 'mate': return { big: t('pickBan.tile.mate'), small: t('pickBan.tile.mateSub') }
    case 'result': return { big: props.game?.name ?? '', small: props.count > 1 ? t('pickBan.tile.count', { n: props.count }) : t(props.kind === 'ban' ? 'pickBan.tile.banned' : 'pickBan.tile.picked') }
    case 'none': return { big: t('pickBan.tile.none'), small: t('pickBan.tile.noneSub') }
    case 'empty': return { big: t('pickBan.tile.empty'), small: t('pickBan.tile.emptySub') }
    case 'later': return { big: t('pickBan.tile.later'), small: t('pickBan.tile.laterSub') }
    default: return { big: t('pickBan.tile.secret'), small: t('pickBan.tile.secretSub') }
  }
})
const label = computed(() => t('pickBan.tile.aria', { party: face.value.name, state: `${lines.value.big}, ${lines.value.small}` }))

/** The tile's frame: 3 px for the viewer's own Party that acts or chose, dashed on paper for a Party that does not count or chose nothing. */
const frame = computed(() => {
  if (props.state === 'open' || props.state === 'chosen') return 'border-[3px] border-line bg-surface shadow-card'
  if (props.state === 'mate' || (props.state === 'result' && props.own)) return 'border-[3px] border-line bg-surface'
  if (props.state === 'none' || props.state === 'empty' || props.state === 'later') return 'border-2 border-dashed border-ink-3 bg-paper-2'
  return 'border-2 border-edge bg-surface'
})
const DISC = { ban: 'bg-hot text-on-hot', pick: 'bg-primary text-on-primary' } as const
</script>

<template>
  <li
    data-tile
    :data-party="team"
    :data-state="state"
    :aria-label="label"
    class="flex min-h-[92px] min-w-0 flex-col gap-2 rounded-[14px] px-3 py-2.5"
    :class="frame"
  >
    <div class="flex min-w-0 items-center gap-2">
      <span
        class="flex flex-none"
        :class="state === 'empty' ? 'opacity-45' : ''"
      >
        <PartyMark
          :face="face"
          :size="26"
          :picture="28"
        />
      </span>
      <b class="min-w-0 flex-1 truncate text-[14px] font-extrabold">{{ face.name }}</b>
      <span
        v-if="own"
        aria-hidden="true"
        class="grid h-5 flex-none place-items-center rounded-pill bg-ink px-[7px] text-[11px] font-extrabold text-paper"
      >{{ t(ffa ? 'pickBan.tile.ownFfa' : 'pickBan.tile.own') }}</span>
    </div>
    <div
      aria-hidden="true"
      class="flex min-h-10 min-w-0 items-center gap-2.5"
    >
      <span
        v-if="state === 'secret'"
        class="grid size-10 flex-none place-items-center rounded-[10px] border-2 border-dashed border-ink-3 bg-paper-2 font-display text-[24px] text-ink-2"
      >?</span>
      <template v-else-if="state === 'chosen' || state === 'result'">
        <img
          v-if="game?.cover"
          data-cover
          :src="game.cover"
          alt=""
          class="size-10 flex-none rounded-[10px] border-2 border-edge object-cover"
        >
        <span
          v-else
          data-cover
          class="grid size-10 flex-none place-items-center rounded-[10px] border-2 border-edge bg-paper text-ink-2"
        >
          <AppIcon
            :icon="GamepadIcon"
            :size="18"
          />
        </span>
      </template>
      <span
        v-else
        class="grid size-10 flex-none place-items-center rounded-pill border-2 border-line"
        :class="state === 'open' ? DISC[kind] : state === 'mate' ? 'bg-success text-on-success' : 'bg-paper-2 text-ink'"
      >
        <AppIcon
          :icon="state === 'open' ? Hourglass : state === 'mate' ? Check : state === 'none' ? Clock : PawnIcon"
          :size="18"
        />
      </span>
      <span class="flex min-w-0 flex-1 flex-col leading-[1.2]">
        <b
          class="text-[14px] font-extrabold hyphens-auto [overflow-wrap:break-word]"
          :class="state === 'result' && kind === 'ban' ? 'line-through' : ''"
        >{{ lines.big }}</b>
        <span class="text-[12px] font-bold text-ink-2">{{ lines.small }}</span>
      </span>
    </div>
  </li>
</template>
