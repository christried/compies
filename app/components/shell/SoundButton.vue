<script setup lang="ts">
import { Volume2, VolumeX } from '@lucide/vue'
import { MD_QUERY } from '~/composables/common/useMediaQuery'

// The header's Sound button (#1032, 21-spieleabend § AppHeader, § SoundPanel): it no longer toggles, it opens the Sound panel, a popover under the
// button from md up (not modal: Esc, a click outside or the button close it, and the focus goes back to the button) and an AppSheet below md. Its
// name carries the state now that `aria-pressed` is gone („Ton an“ / „Ton aus“), and its icon shows „off“ when Sound is off or the general level is
// 0, so the icon says why nothing is heard. `data-tour="sound"` stays on the button for the Tour's step.
const { t } = useI18n()
const sound = useSound()
const wide = useMediaQuery(MD_QUERY)

const open = ref(false)
const silent = computed(() => !sound.enabled.value || sound.volumes.value.general === 0)
const popoverOpen = computed(() => open.value && wide.value === true)
// An open popover is not a calm page for the Tour (#647); the sheet tracks itself (`useDialog`).
useOpenLayers().track(popoverOpen)

const root = useTemplateRef<HTMLElement>('root')
const button = () => root.value?.querySelector<HTMLElement>('[aria-haspopup="dialog"]')

async function toggle() {
  open.value = !open.value
  if (!popoverOpen.value) return
  await nextTick()
  root.value?.querySelector<HTMLElement>('[role="dialog"] [data-autofocus]')?.focus()
}

/** Closes the popover and gives the focus back to the button. */
function close() {
  if (!open.value) return
  open.value = false
  button()?.focus()
}

function closeOnOutside(event: Event) {
  if (popoverOpen.value && !root.value?.contains(event.target as Node)) close()
}

onMounted(() => document.addEventListener('pointerdown', closeOnOutside))
onBeforeUnmount(() => document.removeEventListener('pointerdown', closeOnOutside))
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
      data-tour="sound"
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

    <div
      v-if="popoverOpen"
      role="dialog"
      :aria-label="t('common.sound')"
      class="outline-memphis absolute top-full right-0 mt-2 w-[320px] animate-enter rounded-[16px] bg-surface p-4 text-ink shadow-card"
    >
      <SoundPanel />
    </div>

    <AppSheet
      v-if="wide === false"
      :open="open"
      :title="t('common.sound')"
      @close="open = false"
    >
      <SoundPanel />
    </AppSheet>
  </div>
</template>
