<script setup lang="ts">
import { viewWheelHidden } from '~/utils/event/event-page'
import { leagueUpNext, pairingOfDraw, pairingOnStage } from '~/utils/pairings/pairing-view'
import { pickStage } from '~/utils/rounds/pick-stage'
import type { EventView } from '~~/shared/event'

// The wheel block of the Event page (#229, #231, #257): the Lucky Wheel and, while a draw has its Veto window, the window. The page
// lists the block when the view has the wheel or, under Host pick, a Veto window (#1049); the window reads `vetoes` (#816). The Veto bar (VetoBar) is not in
// here: it is a fixed layer that must stay outside the page's TransitionGroup, and the window itself never casts a Veto.
// Under Loser's Advantage (#1063, 24-aufholjagd § EventPage, decision 19) the ban panel stands in this block while the Event read has a ban turn with
// Parties (`bans.parties`): beside the wheel from 980 px on (the grid 440 px | the rest), above it on a phone, which is why it comes first in the
// document; the wheel says under its disc whether it waits for a ban or is ready. After the spin the read has no Parties, and the panel leaves.
// Under Loser's Pick (#1064) the pick panel comes first too: in the wheel's place while a Party picks or its pick's Veto window runs, beside the wheel while
// the wheel decides. The Veto window stays below in every case.
const props = defineProps<{
  view: EventView
  /** The server's clock in epoch ms (the page's useServerClock). */
  serverNow: () => number
  /** The ban and the pass of the viewer's Party (useStageActions); without them the panel offers nothing to hold. */
  ban?: (gameId: string) => Promise<boolean>
  pass?: () => Promise<boolean>
  /** The pick of the viewer's Party (useStageActions, Loser's Pick); without it the panel offers nothing to hold. */
  pick?: (gameId: string) => Promise<boolean>
}>()

const { t } = useI18n()

const wheel = computed(() => props.view.wheel)
const vetoes = computed(() => props.view.vetoes)
const bans = computed(() => (props.view.bans && props.view.bans.parties.length > 0 && wheel.value?.slices ? props.view.bans : null))
// Loser's Pick (#1064, 24-aufholjagd § EventPage): the panel takes the wheel's place while a Party picks and while its pick's window runs (there is no
// wheel to watch then), and stands beside the wheel while the wheel decides. `pickStage` is the one place that tells the three apart.
const picks = computed(() => props.view.picks ?? null)
const pickState = computed(() => (picks.value ? pickStage(picks.value, vetoes.value) : null))
const beside = computed(() => bans.value !== null || pickState.value === 'wheel')
const wheelShown = computed(() => wheel.value && pickState.value !== 'pick' && pickState.value !== 'chosen')
const waiting = computed(() => bans.value?.parties.filter(party => party.state === 'open').length ?? 0)
const wheelStatus = computed(() => {
  if (!bans.value) return null
  return waiting.value > 0 ? { text: t('wheel.waitBan', waiting.value), waiting: true } : { text: t('wheel.readyBan'), waiting: false }
})
// Under a Pairing plan (#693) the wheel turns for one Pairing: it is named above it, unless the Veto window below, from the stop on, or a League's `upNext` block names the same one.
const { open: windowOpen, ended: windowEnded } = useVetoClock(() => vetoes.value?.draw ?? null, props.serverNow)
const windowNames = computed(() => (windowOpen.value || windowEnded.value ? windowPairing.value?.number : undefined))
const windowPairing = computed(() => pairingOfDraw(props.view))
const wheelPairing = computed(() => {
  const pairing = pairingOnStage(props.view.pairingPlan, props.view.rounds)
  return wheelShown.value && pairing?.number !== windowNames.value && !leagueUpNext(props.view) ? pairing : null
})
const refused = () => Promise.resolve(false)
</script>

<template>
  <div class="flex flex-col gap-[18px] md:gap-[22px]">
    <PairingMatchup
      v-if="wheelPairing"
      class="rounded-card border-(length:--cp-bw) border-edge bg-surface p-4"
      :pairing="wheelPairing"
      :teams="view.teams"
      :lead="wheelPairing.number === view.pairingPlan?.next ? t('pairing.next') : undefined"
    />
    <div
      class="grid items-start gap-4 md:gap-[22px]"
      :class="beside ? 'min-[980px]:grid-cols-[440px_minmax(0,1fr)]' : ''"
    >
      <LoserPickPanel
        v-if="picks && pickState"
        :class="pickState === 'wheel' ? 'min-[980px]:col-start-2 min-[980px]:row-start-1' : ''"
        :picks="picks"
        :vetoes="vetoes"
        :slices="wheel?.slices ?? []"
        :pool="view.pool"
        :results="view.results"
        :standings="view.standings"
        :members="view.members"
        :teams="view.teams"
        :is-host="view.event.isHost"
        :pick="pick ?? refused"
      />
      <LoserBanPanel
        v-if="bans"
        class="min-[980px]:col-start-2 min-[980px]:row-start-1"
        :bans="bans"
        :slices="wheel?.slices ?? []"
        :members="view.members"
        :teams="view.teams"
        :is-host="view.event.isHost"
        :pool="view.pool"
        :ban="ban ?? refused"
        :pass="pass ?? refused"
      />
      <!-- `data-tour` (#1097): the demo's chapter points at the wheel while the Host spins, and at the Veto window when it is revealed. -->
      <LuckyWheel
        v-if="wheelShown"
        data-tour="wheel"
        class="min-[980px]:col-start-1 min-[980px]:row-start-1"
        :class="!beside && 'shadow-spot'"
        :wheel="wheel!"
        :hidden="viewWheelHidden(view)"
        :is-host="view.event.isHost"
        :server-now="serverNow"
        :host-games="view.hostGames"
        :status-line="wheelStatus"
      />
    </div>
    <VetoWindow
      v-if="vetoes?.draw"
      data-tour="veto-window"
      :class="!wheelShown && (!pickState || pickState === 'chosen') && 'shadow-spot'"
      :vetoes="vetoes"
      :teams="view.teams"
      :pairing="windowPairing"
      :server-now="serverNow"
    />
  </div>
</template>
