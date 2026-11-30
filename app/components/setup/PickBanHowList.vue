<script setup lang="ts">
import { pickBanHowLines } from '~/utils/setup/info-sections'

// „So wird gespielt“ of Pick & Ban (#1071, decision 5 of #1066; 25-pick-und-ban § ModeStep): the five numbered lines, in the setup's disclosure
// and on the Event page's HowWePlayCard. In free-for-all the second line has its form without a team.
const props = defineProps<{ ffa: boolean }>()

const { t } = useI18n()

const lines = computed(() => pickBanHowLines(props.ffa))
</script>

<template>
  <ol
    :aria-label="t('setup.mode.pickBanHow.title')"
    class="m-0 flex list-none flex-col gap-2 p-0"
  >
    <li
      v-for="(line, index) in lines"
      :key="line"
      class="flex items-start gap-2.5 text-[14px] font-semibold text-pretty"
    >
      <span
        aria-hidden="true"
        class="grid size-[26px] flex-none place-items-center rounded-pill border-2 border-line bg-surface font-num text-[12px]"
      >{{ index + 1 }}</span>
      <span class="pt-[3px]">{{ t(line) }}</span>
    </li>
  </ol>
</template>
