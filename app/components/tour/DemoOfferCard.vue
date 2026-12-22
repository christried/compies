<script setup lang="ts">
import { X } from '@lucide/vue'
import type { Reaction } from '~/utils/compibert/rig-reaction'
import { PlayIcon } from '~/utils/common/memphis-icons'

// The demo's offer on the Event page (#1098, spec #1095 § The offer, 27-rundgang-2 § DemoOfferCard): „Erster Spieleabend? Kurz erklärt“, right under the
// Head. The Stage module lists it (the piece `offer`: a Session with a Date, none running, not finished, Members only) and the page says whether the
// viewer is offered it (`demoOffered`). „Proberunde starten“ opens the demo on this page (`?demo=1`, decision 6); leaving or finishing it marks it seen
// (the route's `ended`). „Ausblenden“ marks it seen at once (decision 3): the card leaves with the stage's own leave motion and a toast says where the
// demo is found again. No „Rückgängig“: Profil offers the demo at any time. Focus then goes to the next block's heading.
const { t } = useI18n()
const route = useRoute()
const { markSeen } = useTourSeen()
const { toast } = useToast()
const headingId = useId()
const card = useTemplateRef<HTMLElement>('card')

/** He waves once when the card comes, then stays idle without micro actions (27-rundgang-2 § DemoOfferCard). */
const greeting = ref<Reaction | null>(null)
onMounted(() => void (greeting.value = { state: 'wave' }))

const start = computed(() => ({ path: route.path, query: { ...route.query, demo: '1' }, hash: route.hash }))

function dismiss() {
  const next = card.value?.closest('[data-block]')?.nextElementSibling?.querySelector<HTMLElement>('h2, h3')
  markSeen('demo')
  toast({ tone: 'info', text: t('demo.offer.hidden') })
  if (next) {
    if (!next.hasAttribute('tabindex')) next.setAttribute('tabindex', '-1')
    next.focus()
  }
}
</script>

<template>
  <section
    ref="card"
    data-testid="demo-offer"
    :aria-labelledby="headingId"
    class="relative grid grid-cols-[52px_1fr] items-center gap-2.5 rounded-[16px] border-(length:--cp-bw) border-edge bg-surface p-3.5 text-ink sm:grid-cols-[64px_1fr_auto_auto] sm:gap-x-[18px] sm:gap-y-1 sm:py-3.5 sm:pr-4 sm:pl-[18px]"
  >
    <span
      aria-hidden="true"
      class="size-[52px] sm:row-span-2 sm:size-16"
    >
      <CompibertRig
        variant="head"
        rim
        :micro="false"
        :reaction="greeting"
        class="overflow-visible!"
      />
    </span>
    <h2
      :id="headingId"
      class="m-0 pr-9 font-display text-[20px] leading-[1.05] font-normal text-balance sm:self-end sm:pr-0 sm:text-[23px]"
    >
      {{ t('demo.offer.title') }}
    </h2>
    <p class="col-span-2 m-0 max-w-[560px] text-[15px] leading-[1.45] text-pretty text-ink-2 sm:col-span-1 sm:col-start-2 sm:self-start">
      {{ t('demo.offer.text') }}
    </p>
    <AppButton
      variant="secondary"
      size="md"
      :to="start"
      class="col-span-2 w-full sm:col-span-1 sm:col-start-3 sm:row-span-2 sm:row-start-1 sm:w-auto"
    >
      <template #icon>
        <AppIcon :icon="PlayIcon" />
      </template>
      {{ t('demo.offer.start') }}
    </AppButton>
    <IconButton
      :icon="X"
      :label="t('demo.offer.dismiss')"
      class="absolute top-1 right-1 sm:static sm:col-start-4 sm:row-span-2 sm:row-start-1"
      @click="dismiss"
    />
  </section>
</template>
