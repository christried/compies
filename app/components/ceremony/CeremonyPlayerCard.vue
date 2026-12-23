<script setup lang="ts">
import { isOwn, type PartyFace } from '~/utils/board/party-face'
import { teamVar } from '~/utils/common/team-style'
import type { CeremonyWinner } from '~/utils/ceremony/ceremony'
import type { PlayerCardSizes } from '~/utils/ceremony/ceremony-sizes'

// A free-for-all Winner's card in the Award ceremony (#1058, 23-alle-gegen-alle § E, Alle gegen alle.dc.html `cer()`): the Team colour's band with
// its pattern, the Player's Profile picture with the colour's ring, their Display name on up to two lines, the points and „SIEGER“; „Du“ on the
// viewer's own. It stands where a Party's card and its people stand in Teams (`CeremonyWinnerCard` and the list of people): a Party is one person
// here, so the picture is what pops in. The Pokal-Lauf finds the parts it moves in Teams: `card`, `back`, `front`, `stamp`, and the picture as
// `person` (a sole Winner), as the one `person` of a `party` (a chain) or as the `stack` (a grid), so the run, its moments and its sound stay as
// they are. A grid card is an `li` of the grid's list, the other two a `div`.
const props = defineProps<{
  winner: CeremonyWinner
  /** The stage the card stands on (`ceremonyLayout(…).stage`). */
  stage: 'single' | 'chain' | 'grid'
  /** Its numbers (`ceremonySizes(…).player`). */
  card: PlayerCardSizes
}>()

const { t } = useI18n()
const countOf = useCeremonyCount()
/** The Winner's face (`partyFace`): the Player, or the colour's mark for a Seat that was empty at the Finish. */
const face = computed((): PartyFace => props.winner.face ?? { kind: 'free', position: props.winner.team, name: props.winner.name })
/** The picture's hook for the run, by stage. */
const picturePart = computed(() => (props.stage === 'single' ? 'person' : props.stage === 'chain' ? 'party' : 'stack'))
</script>

<template>
  <component
    :is="stage === 'grid' ? 'li' : 'div'"
    data-testid="winner-card"
    data-part="card"
    class="relative box-border max-w-full flex-none overflow-hidden rounded-card border-(length:--cp-bw) border-edge bg-surface shadow-now"
    :style="{ width: `${card.cardWidth}px`, height: `${card.cardHeight}px` }"
  >
    <div
      data-part="back"
      class="absolute inset-0 flex flex-col"
    >
      <div
        aria-hidden="true"
        class="flex-none border-b-(length:--cp-bw) border-edge"
        :style="{ height: `${card.bandHeight}px`, backgroundColor: teamVar(winner.team), backgroundImage: teamVar(winner.team, 'pattern') }"
      />
      <div
        class="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-3 text-center"
      >
        <!-- The run pops the picture as the Teams run pops a Winner's people: the single stage's `person`, the chain's `party` with its one `person`, the grid's `stack`. -->
        <div
          :data-part="picturePart"
          class="flex"
        >
          <div
            :data-part="stage === 'chain' ? 'person' : undefined"
            class="flex"
          >
            <PartyMark
              :face="face"
              :size="card.pictureSize"
              :picture="card.pictureSize"
            />
          </div>
        </div>
        <span
          data-part="winner-name"
          class="line-clamp-2 max-w-full font-display leading-none text-balance [overflow-wrap:break-word]"
          :style="{ fontSize: `${card.nameFontSize}px` }"
        >{{ winner.name }}</span>
        <span
          class="font-num leading-none"
          :style="{ fontSize: `${card.pointsFontSize}px` }"
        >{{ countOf(winner.points) }}</span>
      </div>
      <YouTag
        v-if="isOwn(face)"
        class="absolute left-2.5"
        :style="{ top: `${card.bandHeight + 10}px` }"
      />
    </div>
    <div
      data-part="front"
      aria-hidden="true"
      class="absolute inset-0 flex flex-col items-center justify-center bg-paper-2 opacity-0"
    >
      <span class="font-num text-title leading-none">???</span>
    </div>
    <!-- The stamp is a physical sticker: fixed in both modes. -->
    <span
      data-part="stamp"
      class="absolute right-2.5 -rotate-8 rounded-chip border-[3px] border-hot bg-surface dark:bg-paper px-2 py-px font-num leading-tight text-hot"
      :style="{ top: `${card.bandHeight + 10}px`, fontSize: `${card.stampFontSize}px` }"
    >{{ t('ceremony.stamp') }}</span>
  </component>
</template>
