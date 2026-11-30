<script setup lang="ts">
// The Seats of a free-for-all Event on the Game board (#1056, hand-off 23 § A): one zone for every Party's Seat, in position order, in place of the
// team zones; the Seats come in the default slot. Two columns on a phone; on a wider board up to five in a row (four from six on), each at most
// 180 px wide, so two Seats do not stretch across the stage.
const props = defineProps<{
  /** How many Seats there are: the number of Parties. */
  count: number
  /** How many of them are taken. */
  taken: number
}>()

const { t } = useI18n()
const columns = computed(() => (props.count <= 5 ? props.count : 4))
</script>

<template>
  <section
    class="flex min-w-0 flex-col gap-3 rounded-[14px] border-2 border-line bg-paper-2 p-3 text-ink"
    role="group"
    :aria-label="t('board.seatsAria', { taken, n: count })"
  >
    <header class="flex flex-wrap items-baseline gap-x-2">
      <h3 class="m-0 font-display text-[19px] leading-none font-normal">
        {{ t('board.seats') }}
      </h3>
      <span class="text-[13px] font-bold text-ink-2">{{ t('board.seatsCount', { taken, n: count }) }}</span>
    </header>
    <div
      class="grid grid-cols-2 gap-3 @min-[560px]:max-w-[calc(var(--seat-columns)*180px)] @min-[560px]:grid-cols-[repeat(var(--seat-columns),minmax(0,1fr))] @min-[560px]:gap-3.5"
      :style="{ '--seat-columns': columns }"
    >
      <slot />
    </div>
  </section>
</template>
