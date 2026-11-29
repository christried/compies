<script setup lang="ts">
import { Smile } from '@lucide/vue'
import { EMOTE_PICTURE } from '~/utils/emote/emote-art'
import { emoteRing } from '~/utils/common/motion'
import { EMOTE_IDS, type EmoteId } from '~~/shared/emote'
import { MD_QUERY, useMediaQuery } from '~/composables/common/useMediaQuery'

// The four Emote buttons (#668, spec #719 § C, 02-components § EmoteBar), on the Game board and in the Clip's bar (#1034, 21-spieleabend § EmoteBar). A tap sends the Emote and
// starts the page's one wait (`useEmoteWait`, shared by both bars): for `EMOTE_PAGE_WAIT_MS` (the room's `EMOTE_COOLDOWN_MS` and a margin, so a tap at the end of the ring is
// never early for the room, #848), every button of both bars is `aria-disabled` (still focusable) and described by „Kurz warten“, the tapped one carries a draining ring and the
// other three are dimmed. The wait is a timer; the ring's animation is decoration and the state does not depend on it. A bar that mounts in the wait (a Clip that opens) starts
// its ring part-way. Where the room is not open the page's `send` does nothing and the wait runs all the same: it is the tap's, the room's rule is the rule.
// The row gives way to one button (#768) at the same place, which opens a sheet with the four; a pick sends and closes it, and the wait shows on the button too. On the board
// that is below md (the viewport); on the Clip below 560 px of the Clip's own width (its container `clip`), so a phone held sideways gets the button too. The sheet lies on the
// modal layer, above the Clip and the Veto bar.
const props = withDefaults(defineProps<{ placement?: 'board' | 'clip' }>(), { placement: 'board' })
const emit = defineEmits<{ send: [emote: EmoteId] }>()

const { t } = useI18n()
const root = useTemplateRef<HTMLElement>('root')
const waitId = useId()
const wait = useEmoteWait()
const tapped = wait.tapped
const sheetOpen = ref(false)
const wide = useMediaQuery(MD_QUERY)
const onClip = computed(() => props.placement === 'clip')

function tap(emote: EmoteId) {
  if (!wait.start(emote)) return
  emit('send', emote)
}

// The rings drain whenever a wait runs, whichever bar it began in; both the row's and the phone button's (#768), the Smile's own circle is not a ring.
function drain() {
  if (tapped.value === null) return
  const elapsed = Date.now() - wait.startedAt()
  root.value?.querySelectorAll('circle[stroke-dasharray]').forEach(ring => emoteRing(ring, elapsed))
}
watch(tapped, drain, { flush: 'post' })
onMounted(drain)

function openSheet() {
  if (tapped.value !== null) return
  sheetOpen.value = true
}

function pick(emote: EmoteId) {
  tap(emote)
  sheetOpen.value = false
}

// The window grows to md with the sheet open: the sheet closes, the row is there (#768). From md up the Clip is wider than 560 px too.
watch(wide, (isWide) => {
  if (isWide) sheetOpen.value = false
})
</script>

<template>
  <div ref="root">
    <div
      role="toolbar"
      :aria-label="t('emote.label')"
      class="items-center gap-1.5"
      :class="onClip ? 'flex @max-[560px]/clip:hidden' : 'inline-flex rounded-pill border-(length:--cp-bw) border-line bg-surface p-1.5 shadow-card max-md:hidden'"
    >
      <button
        v-for="id in EMOTE_IDS"
        :key="id"
        type="button"
        class="outline-memphis hit-44 relative grid size-11 place-items-center rounded-pill bg-surface shadow-btn lift aria-disabled:hover:translate-y-0 aria-disabled:hover:shadow-none aria-disabled:cursor-not-allowed"
        :class="[onClip && 'border-(length:--cp-bw) border-line', tapped !== null && tapped !== id && 'opacity-60']"
        :aria-label="t('emote.send', { name: t(`emote.${id}`) })"
        :aria-disabled="tapped !== null ? 'true' : undefined"
        :aria-describedby="tapped !== null ? waitId : undefined"
        @click="tap(id)"
      >
        <img
          :src="EMOTE_PICTURE[id]"
          alt=""
          width="32"
          height="32"
          draggable="false"
        >
        <svg
          v-if="tapped === id"
          viewBox="0 0 60 60"
          aria-hidden="true"
          class="pointer-events-none absolute inset-[-3px] -rotate-90 text-primary"
        >
          <circle
            cx="30"
            cy="30"
            r="28"
            fill="none"
            stroke="currentColor"
            stroke-width="3"
            pathLength="1"
            stroke-dasharray="1"
          />
        </svg>
      </button>
    </div>

    <button
      type="button"
      class="outline-memphis hit-44 relative grid flex-none place-items-center rounded-pill border-(length:--cp-bw) border-line bg-surface shadow-btn lift aria-disabled:hover:translate-y-0 aria-disabled:hover:shadow-none aria-disabled:cursor-not-allowed"
      :class="onClip ? 'size-11 @min-[560px]/clip:hidden' : 'size-12 md:hidden'"
      :aria-label="t('emote.label')"
      aria-haspopup="dialog"
      :aria-expanded="sheetOpen"
      :aria-disabled="tapped !== null ? 'true' : undefined"
      :aria-describedby="tapped !== null ? waitId : undefined"
      @click="openSheet"
    >
      <AppIcon
        :icon="Smile"
        :size="24"
      />
      <svg
        v-if="tapped !== null"
        viewBox="0 0 60 60"
        aria-hidden="true"
        class="pointer-events-none absolute inset-[-3px] -rotate-90 text-primary"
      >
        <circle
          cx="30"
          cy="30"
          r="28"
          fill="none"
          stroke="currentColor"
          stroke-width="3"
          pathLength="1"
          stroke-dasharray="1"
        />
      </svg>
    </button>

    <span
      v-if="tapped !== null"
      :id="waitId"
      class="sr-only"
    >{{ t('emote.wait') }}</span>

    <AppSheet
      :open="sheetOpen"
      :title="t('emote.label')"
      @close="sheetOpen = false"
    >
      <div
        role="group"
        :aria-label="t('emote.label')"
        class="grid grid-cols-4 gap-3"
      >
        <button
          v-for="id in EMOTE_IDS"
          :key="id"
          type="button"
          class="outline-memphis hit-44 grid size-[72px] place-items-center rounded-pill border-(length:--cp-bw) border-line bg-surface shadow-btn lift"
          :aria-label="t('emote.send', { name: t(`emote.${id}`) })"
          @click="pick(id)"
        >
          <img
            :src="EMOTE_PICTURE[id]"
            alt=""
            width="56"
            height="56"
            draggable="false"
          >
        </button>
      </div>
    </AppSheet>
  </div>
</template>
