<script setup lang="ts">
import type { DockAction } from '~/components/event/HostDock.vue'
import { groupActions } from '~/utils/event/dock-groups'
import { CrownIcon } from '~/utils/common/memphis-icons'

// The open „Mehr“ menu of the Host (02-components § HostDock, #155), from md up: the actions under their headings, a disabled one with its reason. The dock and,
// in the Veto window, the Veto bar (#1111) mount it while it is open and place it with their classes. Opening moves the focus to the first item; closing
// (Esc, a press outside, an item) gives it back to the trigger, as UserMenu does. The trigger toggles it by itself.
const props = defineProps<{
  actions: DockAction[]
  /** The „Mehr“ button that opened it. */
  trigger: HTMLElement | null
}>()
const emit = defineEmits<{ close: [] }>()

const { t } = useI18n()
const menu = useTemplateRef<HTMLElement>('menu')
const groups = computed(() => groupActions(props.actions))

function menuItems() {
  return [...(menu.value?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
}

// Arrow keys walk the menu items and wrap around (as UserMenu does).
function step(by: 1 | -1) {
  const items = menuItems()
  if (!items.length) return
  const index = items.indexOf(document.activeElement as HTMLElement)
  const next = index < 0 ? (by > 0 ? 0 : items.length - 1) : (index + by + items.length) % items.length
  items[next]!.focus()
}

function close() {
  emit('close')
  props.trigger?.focus()
}

// A click anywhere else closes the menu; the „Mehr“ button itself toggles it.
function closeOnOutside(event: Event) {
  const target = event.target as Node
  if (menu.value?.contains(target) || props.trigger?.contains(target)) return
  close()
}

// Closing first, so focus is back on „Mehr“ before the action may open a dialog of its own.
function runFromMenu(action: DockAction) {
  close()
  action.run()
}

onMounted(() => {
  document.addEventListener('pointerdown', closeOnOutside)
  menuItems()[0]?.focus()
})
onBeforeUnmount(() => document.removeEventListener('pointerdown', closeOnOutside))
</script>

<template>
  <div
    ref="menu"
    role="menu"
    tabindex="-1"
    :aria-label="t('dock.label')"
    class="hidden flex-col gap-2.5 rounded-[18px] border-(length:--cp-bw) border-edge bg-surface p-3.5 shadow-float md:flex"
    @keydown.esc="close"
    @keydown.down.prevent="step(1)"
    @keydown.up.prevent="step(-1)"
  >
    <div class="flex items-center gap-2.5">
      <span class="grid size-8 flex-none place-items-center rounded-pill border-2 border-line bg-primary text-on-primary">
        <AppIcon
          :icon="CrownIcon"
          :size="16"
        />
      </span>
      <b class="flex-1 text-[16px]">{{ t('dock.label') }}</b>
    </div>
    <div
      v-for="group in groups"
      :key="group.name"
      role="group"
      :aria-label="group.name"
      class="flex flex-col gap-0.5"
    >
      <p
        class="px-2 pb-0.5 text-[11px] tracking-[0.08em] text-ink-2 uppercase"
        aria-hidden="true"
      >
        {{ group.name }}
      </p>
      <button
        v-for="action in group.actions"
        :key="action.key"
        type="button"
        role="menuitem"
        class="hit-44 flex min-h-11 items-center gap-2.5 rounded-[10px] border-0 bg-transparent px-2 text-left text-[14px] font-bold text-ink hover:tint aria-disabled:text-ink-3 aria-disabled:hover:bg-none"
        :aria-disabled="action.disabledReason ? 'true' : undefined"
        @click="runFromMenu(action)"
      >
        <AppIcon
          :icon="action.icon"
          :size="18"
        />
        <span class="flex flex-col leading-tight">
          {{ action.label }}
          <span
            v-if="action.disabledReason"
            class="text-[11px] font-semibold text-ink-2"
          >{{ action.disabledReason }}</span>
        </span>
      </button>
    </div>
  </div>
</template>
