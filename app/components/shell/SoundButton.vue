<script setup lang="ts">
import { Volume2, VolumeX } from '@lucide/vue'
import { MD_QUERY } from '~/composables/common/useMediaQuery'
import { placeClipPanel } from '~/utils/sound/clip-panel-placement'

// The header's Sound button (#1032, 21-spieleabend § AppHeader, § SoundPanel): it no longer toggles, it opens the Sound panel, a popover under the
// button from md up (not modal: Esc, a click outside or the button close it, and the focus goes back to the button) and an AppSheet below md. Its
// name carries the state now that `aria-pressed` is gone („Ton an“ / „Ton aus“), and its icon shows „off“ when Sound is off or the general level is
// 0, so the icon says why nothing is heard. `data-tour="sound"` stays on the button for the Tour's step.
// The Clip's bar has the same button (#1110, `placement` „clip“): one panel and one state, so Ton off there is Ton off everywhere. Its popover never covers
// the player: `placeClipPanel` puts it beside the Clip or under the button, and where neither has room it is the sheet. It is teleported to the body,
// because the Clip's own box cuts what leaves it. A Clip's level of 0 is „off“ there too: nothing of the Clip is heard.
const { placement = 'header' } = defineProps<{ placement?: 'header' | 'clip' }>()
const { t } = useI18n()
const sound = useSound()
const wide = useMediaQuery(MD_QUERY)

const open = ref(false)
const onClip = computed(() => placement === 'clip')
const silent = computed(() => !sound.enabled.value || sound.volumes.value.general === 0 || (onClip.value && sound.volumes.value.clip === 0))
/** The Clip's popover found no room beside the Clip or under the button: the sheet instead. */
const noRoom = ref(false)
const popoverOpen = computed(() => open.value && wide.value === true && !noRoom.value)
// An open popover is not a calm page for the Tour (#647); the sheet tracks itself (`useDialog`).
useOpenLayers().track(popoverOpen)

const root = useTemplateRef<HTMLElement>('root')
const popover = useTemplateRef<HTMLElement>('popover')
// Null until the drawn popover is measured: it stays hidden so long, as RevealPopover does. The header's hangs under its button by CSS.
const placed = ref<{ top: number, left: number } | null>(null)
const button = () => root.value?.querySelector<HTMLElement>('[aria-haspopup="dialog"]')

async function toggle() {
  open.value = !open.value
  noRoom.value = false
  if (!popoverOpen.value) return
  placed.value = null
  await nextTick()
  place()
  // Hidden until placed, and a hidden element takes no focus.
  await nextTick()
  popover.value?.querySelector<HTMLElement>('[data-autofocus]')?.focus()
}

/** The Clip's popover at its place, again when the window changes. */
function place() {
  const anchor = button()
  const size = popover.value?.getBoundingClientRect()
  const clip = anchor?.closest('section')?.getBoundingClientRect()
  if (!onClip.value || !anchor || !size || !clip) return
  placed.value = placeClipPanel({ clip, button: anchor.getBoundingClientRect(), size, viewport: { width: window.innerWidth, height: window.innerHeight } })
  noRoom.value = placed.value === null
}

/** Closes the popover and gives the focus back to the button. */
function close() {
  if (!open.value) return
  open.value = false
  button()?.focus()
}

function closeOnOutside(event: Event) {
  const target = event.target as Node
  if (popoverOpen.value && !root.value?.contains(target) && !popover.value?.contains(target)) close()
}

onMounted(() => {
  document.addEventListener('pointerdown', closeOnOutside)
  window.addEventListener('resize', place)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', closeOnOutside)
  window.removeEventListener('resize', place)
})
</script>

<template>
  <!-- eslint-disable-next-line vuejs-accessibility/no-static-element-interactions -- Escape closes the popover -->
  <div
    ref="root"
    class="relative flex-none"
    @keydown.esc="close"
  >
    <button
      type="button"
      :data-tour="onClip ? undefined : 'sound'"
      aria-haspopup="dialog"
      :aria-expanded="open"
      :aria-label="sound.enabled.value ? t('common.soundOn') : t('common.soundOff')"
      class="hit-44 grid size-10 flex-none place-items-center rounded-pill border-2 border-line lift"
      :class="open ? 'bg-primary text-on-primary' : silent ? 'bg-paper-2 text-error-fg' : 'bg-surface text-ink shadow-sm'"
      @click="toggle"
    >
      <AppIcon
        :icon="silent ? VolumeX : Volume2"
        :size="18"
      />
      <AppTooltip>{{ t('common.sound') }}</AppTooltip>
    </button>

    <Teleport
      to="body"
      :disabled="!onClip"
    >
      <!-- eslint-disable-next-line vuejs-accessibility/no-static-element-interactions -- Escape closes the popover, which the Clip's teleports out of the root -->
      <div
        v-if="popoverOpen"
        ref="popover"
        role="dialog"
        :aria-label="t('common.sound')"
        class="outline-memphis w-[320px] animate-enter rounded-[16px] bg-surface p-4 text-ink shadow-card"
        :class="onClip ? 'fixed layer-popover' : 'absolute top-full right-0 mt-2'"
        :style="onClip ? {
          top: `${placed?.top ?? 0}px`,
          left: `${placed?.left ?? 0}px`,
          visibility: placed ? 'visible' : 'hidden',
        } : undefined"
        @keydown.esc="close"
      >
        <SoundPanel />
      </div>
    </Teleport>

    <AppSheet
      v-if="wide === false || onClip"
      :open="open && !popoverOpen"
      :title="t('common.sound')"
      @close="open = false"
    >
      <SoundPanel />
    </AppSheet>
  </div>
</template>
