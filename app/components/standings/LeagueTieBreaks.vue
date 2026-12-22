<script setup lang="ts">
import { joinNames } from '~/utils/common/list'
import type { BoardTeam } from '~~/shared/event'
import { tieBreaksOf } from '~~/shared/league'

// Why Parties with the same points are not on the same rank of a League's table (#694, 31-turnierbaum-und-liga.md § Liga, „The order“): a sentence for each group, with the points
// from their games against each other or the games won. Nothing is there where the points alone decide (`tieBreaksOf`).
const props = defineProps<{ teams: readonly BoardTeam[] }>()

const { t } = useI18n()
const { nameOf } = useParties(() => props.teams)
const { plan, league } = usePairingPlan()

const lines = computed(() => {
  if (!plan.value || !league.value) return []
  const { table, points } = league.value
  return tieBreaksOf(plan.value.pairings, table, points).map(({ by, rows }) => {
    const [first, second] = rows.map(({ team }) => nameOf(team))
    if (by === 'direct' && rows.length === 2) return t('table.tie.direct', { first, second })
    const list = joinNames(rows.map(({ team, count }) => t('table.tie.count', { name: nameOf(team), n: count })))
    return t(by === 'direct' ? 'table.tie.directMany' : 'table.tie.wins', { list })
  })
})
</script>

<template>
  <div
    v-if="lines.length > 0"
    data-tie-breaks
    class="flex flex-col gap-1 text-small text-pretty text-ink-2 wrap-anywhere"
  >
    <b class="text-ink">{{ t('table.tie.title') }}</b>
    <p
      v-for="line in lines"
      :key="line"
      class="m-0"
    >
      {{ line }}
    </p>
  </div>
</template>
