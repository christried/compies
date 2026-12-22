<script setup lang="ts">
import type { ComponentPublicInstance } from 'vue'
import { Ellipsis } from '@lucide/vue'
import type { DockAction } from '~/components/event/HostDock.vue'
import { MD_QUERY } from '~/composables/common/useMediaQuery'
import { VETO_MENU_WIDTH, vetoMenuWidth } from '~/utils/event/veto-menu-width'

// The Host's „Mehr“ in the Veto bar (#1111): in a Host's own Veto window the bar takes the Host dock's place, and this button opens the dock's menu (from md up, above
// the bar and flush with its left edge) or its sheet (on a phone) with the actions that still apply. The menu never lies over the Clip's player (YouTube's rule, #509):
// `vetoMenuWidth` narrows it to the room beside the Clip, and where that is too little it is the sheet. The shortcut H focuses the button, as it does the dock. The word
// shows from lg, where the bar has the width.
const props = defineProps<{
  actions: DockAction[]
  /** The Clip shows on this device: one that opens under an open menu moves the menu out of its way. */
  clipShown?: boolean
}>()

const { t } = useI18n()
const wide = useMediaQuery(MD_QUERY)
const button = useTemplateRef<HTMLElement>('button')
const menu = useTemplateRef<ComponentPublicInstance>('menu')
const open = ref(false)
/** The menu found no room beside the Clip: the sheet instead. */
const noRoom = ref(false)
const width = ref(VETO_MENU_WIDTH)
const menuOpen = computed(() => open.value && wide.value === true && !noRoom.value)
useHostShortcut(() => button.value)

async function toggle() {
  open.value = !open.value
  noRoom.value = false
  width.value = VETO_MENU_WIDTH
  if (!menuOpen.value) return
  await nextTick()
  place()
}

/** The open menu's width beside the Clip. Offsets, not rects: the bar's rise and the Clip's enter are transforms, and an offset does not see them. */
function place() {
  const box = menu.value?.$el as HTMLElement | undefined
  const bar = button.value?.closest('section')
  if (!box || !bar) return
  const clip = document.querySelector('[data-emote-player]')?.closest('section')
  const fits = vetoMenuWidth({
    menu: { top: bar.offsetTop + bar.clientTop + box.offsetTop, left: bar.offsetLeft + bar.clientLeft },
    clip: clip ? { bottom: clip.offsetTop + clip.offsetHeight, left: clip.offsetLeft } : null,
  })
  // The sheet gives the focus back to what had it: the button, not an item of the menu that goes.
  if (fits === null) button.value?.focus()
  noRoom.value = fits === null
  width.value = fits ?? VETO_MENU_WIDTH
}

watch(() => props.clipShown, place, { flush: 'post' })
onMounted(() => window.addEventListener('resize', place))
onBeforeUnmount(() => window.removeEventListener('resize', place))
</script>

<template>
  <button
    ref="button"
    type="button"
    class="outline-memphis hit-44 inline-flex size-11 flex-none items-center justify-center gap-2 rounded-pill border-(length:--cp-bw) border-line bg-surface font-bold whitespace-nowrap text-ink shadow-btn lift lg:w-auto lg:px-4"
    :aria-haspopup="wide ? 'menu' : 'dialog'"
    :aria-expanded="open"
    @click="toggle"
  >
    <AppIcon
      :icon="Ellipsis"
      :size="16"
    />
    <span class="max-lg:sr-only">{{ t('dock.more') }}</span>
  </button>
  <HostActionMenu
    v-if="menuOpen"
    ref="menu"
    :actions="actions"
    :trigger="button"
    class="absolute bottom-full left-0 mb-2.5"
    :style="{ width: `${width}px` }"
    @close="open = false"
  />
  <HostActionSheet
    :open="open && !menuOpen && wide !== null"
    :actions="actions"
    @close="open = false"
  />
</template>
