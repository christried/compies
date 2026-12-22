<script setup lang="ts">
import { Ellipsis } from '@lucide/vue'
import type { DockAction } from '~/components/event/HostDock.vue'
import { MD_QUERY } from '~/composables/common/useMediaQuery'

// The Host's „Mehr“ in the Veto bar (#1111): in a Host's own Veto window the bar takes the Host dock's place, and this button opens the dock's menu (from md up, above
// the bar and flush with its left edge, so it stays clear of the Clip) or its sheet (on a phone) with the actions that still apply. The shortcut H focuses it, as it does
// the dock. The word shows from lg, where the bar has the width.
defineProps<{ actions: DockAction[] }>()

const { t } = useI18n()
const wide = useMediaQuery(MD_QUERY)
const button = useTemplateRef<HTMLElement>('button')
const open = ref(false)
const menuOpen = computed(() => open.value && wide.value === true)
useHostShortcut(() => button.value)
</script>

<template>
  <button
    ref="button"
    type="button"
    class="outline-memphis hit-44 inline-flex size-11 flex-none items-center justify-center gap-2 rounded-pill border-(length:--cp-bw) border-line bg-surface font-bold whitespace-nowrap text-ink shadow-btn lift lg:w-auto lg:px-4"
    :aria-haspopup="wide ? 'menu' : 'dialog'"
    :aria-expanded="open"
    @click="open = !open"
  >
    <AppIcon
      :icon="Ellipsis"
      :size="16"
    />
    <span class="max-lg:sr-only">{{ t('dock.more') }}</span>
  </button>
  <HostActionMenu
    v-if="menuOpen"
    :actions="actions"
    :trigger="button"
    class="absolute bottom-full left-0 mb-2.5 w-[320px]"
    @close="open = false"
  />
  <HostActionSheet
    :open="open && wide === false"
    :actions="actions"
    @close="open = false"
  />
</template>
