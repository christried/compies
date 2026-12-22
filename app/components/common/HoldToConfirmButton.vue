<script setup lang="ts">
import type { Component } from 'vue'
import { Check } from '@lucide/vue'

// Hold to confirm (02-components § HoldToConfirmButton, handoff 1 s). For irreversible actions:
// the User holds the button, or Space/Enter, for one second. Releasing early does nothing. The fill
// is information, so reduced motion keeps it and only drops the button's press scale.
// With an `action`, the button runs it after the hold and keeps the fill while it runs: it shows done when the
// action resolves to true and goes back to idle on false, so a refused request can be held again (#74). Without
// one, it is done at once and the parent acts on `confirm`.
// The hint „1 Sekunde halten“ is a line below the button, or with `hint="badge"` a small „1 s halten“ badge inside it
// (the HostDock, #164); the badge is hidden from screen readers, which hear the full hint through aria-describedby.
// As a menu item (`menuitem`, #607) it is a flat row like the plain entries of the menu: no pill look, no shadow, no
// dock size. Its icon and gap are the plain rows' (20 px, `gap-3`, #659). It keeps the fill and the badge; the variant's
// fill and text colour and its size do not apply, whatever the variant.
// `quiet` (25-pick-und-ban § HoldToConfirmButton `tone: calm`, #1069): many holds on one grid stay calm, the surface with an ink label, until one is
// pressed; it then takes the variant's fill for the hold. With `hint="none"` the hint is in the accessible name (`ariaLabel`) alone.
const props = withDefaults(defineProps<{
  label: string
  holdingLabel?: string
  doneLabel?: string
  /** Hold time in milliseconds. */
  duration?: number
  /** `secondary` is for a hold next to a primary action (#14 "Neue Terminsuche"). */
  variant?: 'hot' | 'primary' | 'secondary'
  /** card = 52 px, the buttons of a Session card (#55, #49: same text as its siblings); lg = 52 px, heavier; dock = 44 px, the HostDock pill's buttons; row = a 56 px row of the phone sheet (#164). */
  size?: 'card' | 'lg' | 'dock' | 'row'
  /** Where the hint „1 Sekunde halten“ shows: a line `below` the button, a `badge` inside it (#164), or `none`: the `ariaLabel` says it (#1069). */
  hint?: 'below' | 'badge' | 'none'
  /** The accessible name, when the visible label is not enough („Nebelhafen bannen, 1 Sekunde halten“, #1069). */
  ariaLabel?: string
  /** The surface with an ink label until pressed, then the variant's fill (#1069). */
  quiet?: boolean
  /** Full width, label and icon left-aligned (the badge goes to the end). */
  block?: boolean
  disabled?: boolean
  /** Shown with aria-describedby when disabled. */
  disabledReason?: string
  icon?: Component
  /** Runs after the hold; resolves to whether it worked (e.g. the server took it). */
  action?: () => Promise<boolean>
  /** The button is an item of a menu (#349): `role="menuitem"`, so the menu's arrow keys find it. */
  menuitem?: boolean
}>(), {
  holdingLabel: undefined,
  doneLabel: undefined,
  duration: 1000,
  variant: 'primary',
  size: 'lg',
  hint: 'below',
  block: false,
  disabled: false,
  disabledReason: undefined,
  icon: undefined,
  action: undefined,
  menuitem: false,
  ariaLabel: undefined,
  quiet: false,
})

const emit = defineEmits<{ confirm: [] }>()

const { t } = useI18n()
const holding = ref(false)
/** The action is running: the fill stays full and a new hold waits. */
const running = ref(false)
const done = ref(false)
const announcement = ref('')
const reasonId = useId()
const hintId = useId()
let timer: ReturnType<typeof setTimeout> | undefined

function start() {
  if (props.disabled || running.value || done.value || timer !== undefined) return
  holding.value = true
  timer = setTimeout(complete, props.duration)
}

function cancel() {
  if (timer === undefined) return
  clearTimeout(timer)
  timer = undefined
  holding.value = false
}

async function complete() {
  timer = undefined
  holding.value = false
  emit('confirm')
  let worked = true
  if (props.action) {
    running.value = true
    try {
      worked = await props.action()
    }
    finally {
      running.value = false
    }
  }
  if (!worked) return
  done.value = true
  announcement.value = props.doneLabel ?? props.label
}

function onPointerDown(event: PointerEvent) {
  // Only the main button starts a hold; undefined (synthetic events) counts as main.
  if (event.button > 0) return
  start()
}

function onKeydown(event: KeyboardEvent) {
  if (event.key !== ' ' && event.key !== 'Enter') return
  // Stops the native click, so a key press never confirms by itself.
  event.preventDefault()
  if (!event.repeat) start()
}

function onKeyup(event: KeyboardEvent) {
  if (event.key !== ' ' && event.key !== 'Enter') return
  event.preventDefault()
  cancel()
}

/** The quiet button shows its variant's fill only while it is held, runs or is done. */
const filled = computed(() => !props.quiet || holding.value || running.value || done.value)

/** A menu row's icon is the plain rows' 20 px (MoveToMenuList, #659); the pill's is 18 px. */
const iconSize = computed(() => (props.menuitem ? 20 : 18))

const visibleLabel = computed(() => {
  if (done.value) return props.doneLabel ?? props.label
  if (holding.value || running.value) return props.holdingLabel ?? props.label
  return props.label
})
</script>

<template>
  <div
    class="flex flex-col items-center gap-1.5"
    :class="{ 'w-full': block }"
  >
    <button
      type="button"
      :role="menuitem ? 'menuitem' : undefined"
      class="hit-44 relative inline-flex cursor-pointer touch-none items-center justify-center gap-2 overflow-hidden whitespace-nowrap transition-[transform,translate,box-shadow] dur-instant ease-snap select-none aria-disabled:cursor-not-allowed aria-disabled:border-dashed aria-disabled:border-ink-3 aria-disabled:bg-paper-2 aria-disabled:text-ink-3 aria-disabled:shadow-none aria-disabled:hover:translate-y-0 aria-disabled:hover:shadow-none aria-disabled:hover:bg-none"
      :class="[
        menuitem
          ? 'min-h-11 rounded-md px-3 py-1.5 text-left text-body font-semibold text-ink hover:bg-surface-2'
          : 'outline-memphis rounded-pill border-(length:--cp-bw) border-line shadow-btn hover:-translate-y-0.5 hover:shadow-card reduced:hover:translate-y-0 reduced:hover:shadow-btn reduced:hover:tint motion-reduce:hover:translate-y-0 motion-reduce:hover:shadow-btn motion-reduce:hover:tint active:scale-[0.97] reduced:active:scale-100 motion-reduce:active:scale-100',
        {
          'bg-hot text-on-hot': variant === 'hot' && !menuitem && filled,
          'bg-primary text-on-primary': variant === 'primary' && !menuitem && filled,
          'bg-surface text-ink': (variant === 'secondary' || !filled) && !menuitem,
          'h-control-lg px-5 text-body font-bold': size === 'card' && !menuitem,
          'h-control-lg px-5 font-extrabold': size === 'lg' && !menuitem,
          'h-11 px-4 text-ui font-bold': size === 'dock' && !menuitem,
          'min-h-14 px-5 text-body font-bold': size === 'row' && !menuitem,
          'w-full justify-start': block,
          'max-[375px]:px-3.5': block && !menuitem,
        },
      ]"
      :aria-label="ariaLabel"
      :aria-disabled="disabled ? 'true' : undefined"
      :aria-describedby="disabled && disabledReason ? reasonId : (!disabled && hint === 'badge' ? hintId : undefined)"
      @pointerdown="onPointerDown"
      @pointerup="cancel"
      @pointerleave="cancel"
      @pointercancel="cancel"
      @keydown="onKeydown"
      @keyup="onKeyup"
      @blur="cancel"
    >
      <span
        aria-hidden="true"
        class="absolute inset-0 origin-left bg-ink/25"
        :style="{
          transform: holding || running || done ? 'scaleX(1)' : 'scaleX(0)',
          transitionProperty: 'transform',
          transitionDuration: holding ? `${duration}ms` : 'var(--cp-dur-base)',
          transitionTimingFunction: holding ? 'var(--cp-ease-linear)' : 'var(--cp-ease-out)',
        }"
      />
      <span
        class="relative flex items-center"
        :class="[menuitem ? 'gap-3' : 'gap-2', { 'w-full': block }]"
      >
        <AppIcon
          v-if="done"
          :icon="Check"
          :size="iconSize"
        />
        <AppIcon
          v-else-if="icon"
          :icon="icon"
          :size="iconSize"
        />
        <!-- A block button fills what its bar leaves, on a phone too little for a long label: it takes a second line, a third is cut (#1138). The space parts it from the badge in the button's text. -->
        <span :class="block && 'line-clamp-2 min-w-0 text-left leading-tight whitespace-normal'">{{ `${visibleLabel} ` }}</span>
        <span
          v-if="hint === 'badge' && !disabled"
          aria-hidden="true"
          class="flex-none rounded-chip border-[1.5px] border-current px-1.5 py-px text-caption font-extrabold"
          :class="block ? 'ml-auto' : ''"
        >{{ t('common.holdBadge') }}</span>
      </span>
    </button>
    <span
      v-if="!disabled && hint === 'below'"
      class="px-1 text-center text-caption text-ink-2"
    >{{ t('common.holdFor1s') }}</span>
    <span
      v-if="!disabled && hint === 'badge'"
      :id="hintId"
      class="sr-only"
    >{{ t('common.holdFor1s') }}</span>
    <span
      v-if="disabled && disabledReason"
      :id="reasonId"
      class="px-1 text-center text-caption font-bold text-ink-2"
    >{{ disabledReason }}</span>
    <span
      role="status"
      class="sr-only"
    >{{ announcement }}</span>
  </div>
</template>
