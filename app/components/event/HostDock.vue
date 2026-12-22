<script setup lang="ts">
import type { Component } from 'vue'
import { Ellipsis } from '@lucide/vue'
import { CrownIcon } from '~/utils/common/memphis-icons'

// Host controls (02-components § HostDock). Desktop: a floating pill at the bottom centre. Phones: a
// crown button bottom right, above the tab bar, that opens the same actions in a sheet. Shortcut H focuses the toolbar.
// The pill shows at most three actions; the rest, and every action placed in „Mehr“ (#155), wait behind
// the „Mehr“ button, which lists all actions grouped. Each action carries what it does.
// The Host tour points at the dock (#462): the pill (`dock`, its primary the anchor), each plain pill button (`dock-<key>`, so „Einladen“ is `dock-invite`),
// „Mehr“ (`dock-more`) and the crown (`dock-crown`). Pill and crown are fixed, so each sits in a `data-tour-edge`: the Tour does not scroll to them.
// An action with a `disabledReason` looks disabled (dashed) but stays focusable and clickable: its `run`
// answers the click with the reason, as a neutral toast (#52). On the pill the reason also shows in a bubble above it,
// linked with aria-describedby (#164); on the phone sheet it sits under the button.
// A `hold` action (#164, „Session beenden“) is a HoldToConfirmButton in the pill and in the sheet: its `run` happens
// after the hold and resolves to whether it worked. It is not repeated in „Mehr“. A `dockOnly` action (#278) is not repeated either
// while it sits in the pill. „Mehr“ is there whenever there are actions.
export interface DockAction {
  /** Stable key for v-for and tests. */
  key: string
  label: string
  icon: Component
  /** The heading this action is listed under in „Mehr“ and on the phone sheet. */
  group: string
  /** Exactly one action per state is primary; the caller says which. */
  primary?: boolean
  /** Looks disabled (dashed) but stays focusable; `run` answers the click with this reason as a toast (as today). */
  disabledReason?: string
  /** `dock` (default): in the pill (at most three). `more`: only in „Mehr“. */
  place?: 'dock' | 'more'
  /** Needs a one second hold; then `run` returns whether the server took it. */
  hold?: boolean
  /** Shown in the pill only: „Mehr“ does not repeat it while it sits there (#278). The phone sheet lists it as every action. */
  dockOnly?: boolean
  /** What the action does. A hold action returns a Promise of whether the server took it; the others' result is ignored. */
  run: () => unknown
}

const props = defineProps<{
  actions: DockAction[]
  /** The page has a side panel from md up (#166): the pill, its bubble and „Mehr“ centre over the stage, never over the panel. */
  panel?: boolean
}>()

const { t } = useI18n()
const toolbar = useTemplateRef<HTMLElement>('toolbar')
const sheetOpen = ref(false)

// With a side panel the centre is (viewport − panel) / 2 (11-event-seite § HostDock). The viewport is the fixed element's containing
// block (`100%`), not `100vw`: while a Clip locks the page (`overflow-hidden` with `scroll-gutter`, ClipBackdrop) `100vw` loses the
// scrollbar's width and the centre would move by half of it (#975).
const centre = computed(() => (props.panel ? 'md:left-[calc((100%-var(--cp-panel-w))/2)]' : ''))

const pillActions = computed(() => props.actions.filter(action => action.place !== 'more').slice(0, 3))

// „Mehr“ lists every action but a hold or `dockOnly` action that sits in the pill, grouped under each heading in the order the
// heading first appears (#155, #164, #278). The phone sheet has no „Mehr“ step, so it lists them all.
const menuActions = computed(() => props.actions.filter(action => !((action.hold || action.dockOnly) && pillActions.value.includes(action))))
const hasMore = computed(() => menuActions.value.length > 0)

// The reason of a disabled primary in the pill, for the bubble above it.
const reasonId = useId()
const bubbleAction = computed(() => pillActions.value.find(action => action.primary && action.disabledReason))

const moreButton = useTemplateRef<HTMLElement>('moreButton')
const moreOpen = ref(false)

// Arrow keys move between the actions inside the toolbar (02-components § HostDock).
function moveFocus(event: KeyboardEvent) {
  if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
  const buttons = [...(toolbar.value?.querySelectorAll<HTMLElement>('button') ?? [])]
  const index = buttons.indexOf(document.activeElement as HTMLElement)
  if (index === -1) return
  event.preventDefault()
  const step = event.key === 'ArrowRight' ? 1 : -1
  buttons[(index + step + buttons.length) % buttons.length]?.focus()
}

useHostShortcut(() => toolbar.value?.querySelector<HTMLElement>('button'))

// While mounted, the toasts lift above the dock (ToastStack, useHostDock).
let leaveDock: (() => void) | undefined
onMounted(() => {
  leaveDock = useHostDock().attach()
})
onBeforeUnmount(() => leaveDock?.())
</script>

<template>
  <div>
    <!-- eslint-disable-next-line vuejs-accessibility/no-static-element-interactions -- the arrow keys move focus between the toolbar buttons -->
    <div
      ref="toolbar"
      role="toolbar"
      data-emote-floor
      data-tour="dock"
      data-tour-edge="dock"
      :aria-label="t('dock.label')"
      class="fixed bottom-6 left-1/2 layer-dock hidden -translate-x-1/2 items-center gap-2 rounded-pill border-(length:--cp-bw) border-edge bg-surface pt-1.5 pl-1.5 pr-2 pb-2 shadow-card md:flex"
      :class="centre"
      @keydown="moveFocus"
    >
      <template
        v-for="action in pillActions"
        :key="action.key"
      >
        <HoldToConfirmButton
          v-if="action.hold"
          :label="action.label"
          :icon="action.icon"
          :variant="action.primary ? 'primary' : 'secondary'"
          size="dock"
          hint="badge"
          :action="async () => (await action.run()) !== false"
        />
        <button
          v-else
          type="button"
          class="outline-memphis hit-44 inline-flex h-11 items-center gap-2 rounded-pill px-4 font-bold whitespace-nowrap shadow-btn lift aria-disabled:border-dashed aria-disabled:bg-paper-2 aria-disabled:text-ink-3 aria-disabled:hover:translate-y-0 aria-disabled:hover:shadow-none aria-disabled:hover:bg-none"
          :class="action.primary ? 'bg-primary text-on-primary' : 'border-(length:--cp-bw) border-line bg-surface text-ink'"
          :aria-disabled="action.disabledReason ? 'true' : undefined"
          :aria-describedby="action === bubbleAction ? reasonId : undefined"
          :data-tour="`dock-${action.key}`"
          :data-tour-anchor="action.primary ? 'primary' : undefined"
          @click="action.run()"
        >
          <AppIcon
            :icon="action.icon"
            :size="16"
          />
          {{ action.label }}
        </button>
      </template>

      <button
        v-if="hasMore"
        ref="moreButton"
        type="button"
        data-tour="dock-more"
        class="outline-memphis hit-44 inline-flex h-11 items-center gap-2 rounded-pill border-(length:--cp-bw) border-line bg-surface px-4 font-bold whitespace-nowrap text-ink shadow-btn lift"
        aria-haspopup="menu"
        :aria-expanded="moreOpen"
        @click="moreOpen = !moreOpen"
      >
        <AppIcon
          :icon="Ellipsis"
          :size="16"
        />
        {{ t('dock.more') }}
      </button>
    </div>

    <!-- The reason a disabled primary is disabled, above the pill (desktop). -->
    <p
      v-if="bubbleAction"
      :id="reasonId"
      :class="centre"
      class="fixed bottom-[88px] left-1/2 layer-dock m-0 hidden max-w-[360px] -translate-x-1/2 rounded-[12px] border-2 border-edge bg-surface px-3 py-1.5 text-center text-[13px] font-bold text-ink shadow-card md:block"
    >
      {{ bubbleAction.disabledReason }}
    </p>

    <HostActionMenu
      v-if="moreOpen"
      :actions="menuActions"
      :trigger="moreButton"
      class="fixed bottom-[100px] left-1/2 layer-dock w-[380px] -translate-x-1/2"
      :class="centre"
      @close="moreOpen = false"
    />

    <button
      type="button"
      class="outline-memphis hit-44 fixed right-3.5 bottom-24 layer-dock grid size-14 place-items-center rounded-pill border-(length:--cp-bw) border-line bg-primary text-on-primary shadow-btn lift md:hidden"
      :aria-label="t('dock.label')"
      data-emote-floor
      data-tour="dock-crown"
      data-tour-edge="dock"
      aria-haspopup="dialog"
      :aria-expanded="sheetOpen"
      @click="sheetOpen = true"
    >
      <AppIcon
        :icon="CrownIcon"
        :size="24"
      />
    </button>

    <!-- The phone has no „Mehr“ step: the sheet lists every action under its group (#155). -->
    <HostActionSheet
      :open="sheetOpen"
      :actions="actions"
      @close="sheetOpen = false"
    />
  </div>
</template>
