<script setup lang="ts">
import { isOwn } from '~/utils/board/party-face'
import { partiesOf } from '~~/shared/pairing-plan'
import type { BoardTeam } from '~~/shared/event'
import type { PairingView } from '~~/shared/stage'

// Who plays the Pairing on the stage (#693, 31-turnierbaum-und-liga.md): its name and its two Parties, „A gegen B“, wherever the stage is about one Round: on an open
// Round's card, above the wheel and its Veto window, and above a turn of Pick & Ban. The two names stand beside each other where there is room and below each
// other where there is none, each on up to two lines, so a long name never pushes the other one out.
const props = defineProps<{
  pairing: PairingView
  teams: readonly BoardTeam[]
  /** What stands before the Pairing's name („Als Nächstes“). */
  lead?: string
}>()

const { t } = useI18n()
const { titleOf } = usePairingPlan()
const { faceOf } = useParties(() => props.teams)
const faces = computed(() => (partiesOf(props.pairing) ?? []).map(faceOf))
</script>

<template>
  <div
    data-matchup
    class="@container flex min-w-0 flex-col gap-1.5"
  >
    <p class="m-0 text-small font-bold text-ink-2">
      <template v-if="lead">
        {{ lead }}:
      </template>
      {{ titleOf(pairing) }}
    </p>
    <p class="m-0 flex min-w-0 flex-col gap-x-3 gap-y-1 @min-[420px]:flex-row @min-[420px]:items-center">
      <template
        v-for="(face, index) in faces"
        :key="face.position"
      >
        <span
          v-if="index > 0"
          class="flex-none text-ui font-bold text-ink-2 max-[419px]:pl-10"
        >{{ t('pairing.versus') }}</span>
        <span
          data-side
          class="flex min-w-0 items-center gap-2.5"
        >
          <PartyMark
            :face="face"
            :size="28"
            :picture="28"
          />
          <b
            data-name
            class="line-clamp-2 min-w-0 text-body-lg leading-tight font-extrabold wrap-anywhere"
          >{{ face.name }}</b>
          <YouTag v-if="isOwn(face)" />
        </span>
      </template>
    </p>
  </div>
</template>
