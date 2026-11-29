<script setup lang="ts">
import { Ellipsis } from '@lucide/vue'
import type { MoveTarget } from '~/components/common/MoveToMenuList.vue'
import { moreMenuShape } from '~/utils/common/more-menu'

// A „…“ trigger and its menu (#872, spec #1037 § A menu with one entry), the MoveToMenu with actions as the Sessions card and the Admin row
// use it. `moreMenuShape` decides at every render: no entry shows nothing, one plain entry shows that entry's own button (its icon, its name
// as the accessible name and the tooltip), otherwise the „…“ with the menu. So a Realtime change of the entries switches between button
// and menu without a reload, and an open menu that is left with one entry or none closes. A pick closes the menu first and gives the focus
// back to the trigger, so a dialog that follows opens from there; a hold closes it once the server took the action, a refusal leaves it open.
const props = defineProps<{
  /** The trigger's accessible name and the menu's title. */
  label: string
  targets: MoveTarget[]
}>()
const emit = defineEmits<{ pick: [key: string] }>()

const shape = computed(() => moreMenuShape(props.targets))
/** The trigger that opened the menu; the menu is open while it is set. */
const anchor = ref<HTMLElement | null>(null)

watch(() => shape.value.kind, (kind) => {
  if (kind !== 'menu') anchor.value = null
})

function openMenu(event: MouseEvent) {
  anchor.value = event.currentTarget as HTMLElement
}

/** Closes the menu and gives the focus back to the trigger, which is gone when its row changed. */
function closeMenu() {
  const trigger = anchor.value
  anchor.value = null
  if (trigger?.isConnected) trigger.focus()
}

const menuTargets = computed(() => props.targets.map(target => target.hold
  ? {
      ...target,
      hold: async () => {
        const worked = await target.hold!()
        if (worked) closeMenu()
        return worked
      },
    }
  : target))

function pick(key: string) {
  closeMenu()
  emit('pick', key)
}
</script>

<template>
  <IconButton
    v-if="shape.kind === 'button'"
    :icon="shape.entry.icon"
    :label="shape.entry.label"
    :size="40"
    @click="emit('pick', shape.entry.key)"
  />
  <template v-else-if="shape.kind === 'menu'">
    <IconButton
      :icon="Ellipsis"
      :label="label"
      :size="40"
      aria-haspopup="menu"
      :aria-expanded="anchor !== null"
      @click="openMenu"
    />
    <MoveToMenu
      :open="anchor !== null"
      :title="label"
      :targets="menuTargets"
      :anchor="anchor"
      @close="anchor = null"
      @pick="pick"
    />
  </template>
</template>
