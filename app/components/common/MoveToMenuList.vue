<script setup lang="ts">
import type { Component } from 'vue'

// The list of places inside the MoveToMenu (#160): every team and the Stands. A place the person cannot
// go to stays in the list, dimmed, with the reason under it (`aria-disabled`, so it keeps its focus and is read out).
// The Session rows' „Mehr“ menu (#349) reuses it for actions: a target with `hold` is a one second hold inside the menu.
export interface MoveTarget {
  /** The key of the place (`placeKey`). */
  key: string
  label: string
  icon?: Component
  /** The team's colour index, to show its mark. */
  team?: number
  /** Why the person cannot go there; null when they can. */
  reason: string | null
  /** What picking it does besides, under the label (#1120: „Tauscht mit Bo“); a reason stands in its place. */
  note?: string
  /** An entry that is held for a second instead of clicked (#74); it resolves to whether it worked, and never has a reason. */
  hold?: () => Promise<boolean>
  /** A destructive entry (#896, „Aus dem Event entfernen“): set apart from the rows above by a rule (none when it is the first) and in the red text of a surface. */
  danger?: boolean
}

defineProps<{
  targets: MoveTarget[]
  /** The menu's accessible name. */
  label?: string
}>()
const emit = defineEmits<{ pick: [key: string] }>()

const list = useTemplateRef<HTMLElement>('list')

/** Moves the focus along the enabled and the disabled items alike: the reasons are worth reading. */
function onKeydown(event: KeyboardEvent) {
  const items = [...(list.value?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
  const at = items.indexOf(document.activeElement as HTMLElement)
  const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
  if (step === 0) return
  event.preventDefault()
  items[(at + step + items.length) % items.length]?.focus()
}

defineExpose({ focusFirst: () => list.value?.querySelector<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])')?.focus() })
</script>

<template>
  <ul
    ref="list"
    role="menu"
    :aria-label="label"
    tabindex="-1"
    class="m-0 flex list-none flex-col gap-1.5 p-0"
    @keydown="onKeydown"
  >
    <li
      v-for="target in targets"
      :key="target.key"
      role="none"
      :class="target.danger && 'mt-1.5 border-t-(length:--cp-bw) border-line-soft pt-2 first:mt-0 first:border-t-0 first:pt-0'"
    >
      <HoldToConfirmButton
        v-if="target.hold"
        menuitem
        block
        variant="secondary"
        size="dock"
        hint="badge"
        :label="target.label"
        :icon="target.icon"
        :action="target.hold"
      />
      <button
        v-else
        type="button"
        role="menuitem"
        class="flex min-h-11 w-full items-center gap-3 rounded-md px-3 py-1.5 text-left text-body"
        :class="target.reason ? 'cursor-not-allowed text-ink-3' : ['font-semibold hover:bg-surface-2', target.danger ? 'text-error-fg' : 'text-ink']"
        :aria-disabled="target.reason ? 'true' : undefined"
        @click="!target.reason && emit('pick', target.key)"
      >
        <TeamMark
          v-if="target.team"
          :team="target.team"
          :size="24"
        />
        <AppIcon
          v-else-if="target.icon"
          :icon="target.icon"
          :size="20"
        />
        <span class="flex min-w-0 flex-1 flex-col">
          <span>{{ target.label }}</span>
          <span
            v-if="target.reason ?? target.note"
            class="text-small font-normal"
          >{{ target.reason ?? target.note }}</span>
        </span>
      </button>
    </li>
  </ul>
</template>
