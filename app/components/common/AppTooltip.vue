<script setup lang="ts">
import { placeTooltip, type TooltipPlacement } from '~/utils/common/tooltip-placement'
import { lastInputWasPointer, trackInputModality } from '~/utils/common/input-modality'

// The app's one tooltip (#873, spec #1037 § The tooltip), in the look of the Notes toolbar's (18-notizen § NoteToolbar). Placed inside the element it
// explains, as a native `title` would be: `<button aria-label="…">…<AppTooltip>…</AppTooltip></button>`; its anchor is the element it sits in. It shows
// 500 ms after a mouse or pen arrives and goes when it leaves, shows at once on keyboard focus (not on the focus a press brings), never on touch, and goes
// on blur, a press and Esc. It is teleported to the body and fixed, so no scrolling list, sheet or dialog clips it, and `placeTooltip` keeps it inside the
// window. It is decoration (`aria-hidden`): the anchor keeps its own accessible name and gets no description.
//
// `cut` is for text cut with „…“ (#815, #1039): the tooltip then shows only while the text of the element it sits in does not fit, measured when it
// would show. `anchor` moves the anchor to the nearest ancestor that matches it (the link around a cut label, PageBreadcrumb), else it stays the
// element it sits in: the tooltip then shows on that ancestor's hover and focus and points from it, while the cut is still measured on the label.
defineOptions({ inheritAttrs: false })

const props = defineProps<{
  /** Show only while the text of the element it sits in is cut (its content is wider or taller than its box). */
  cut?: boolean
  /** A selector: the nearest ancestor that matches is the anchor (hover, focus, place); the element it sits in stays the one `cut` measures. */
  anchor?: string
}>()

const DELAY = 500

const marker = useTemplateRef<HTMLElement>('marker')
const box = useTemplateRef<HTMLElement>('box')
const open = ref(false)
// Null until the drawn tooltip is measured: it stays hidden so long, as RevealPopover does.
const placed = ref<TooltipPlacement | null>(null)
// The element the tooltip explains: its hover and focus show it, it points from it.
let target: HTMLElement | null = null
// The element the tooltip sits in, whose text `cut` measures.
let measured: HTMLElement | null = null
let timer: ReturnType<typeof setTimeout> | undefined

const isCut = (el: HTMLElement) => el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight

function place() {
  const rect = target?.getBoundingClientRect()
  const size = box.value?.getBoundingClientRect()
  if (!rect || !size) return
  placed.value = placeTooltip({
    anchor: rect,
    size: { width: size.width, height: size.height },
    viewport: { width: window.innerWidth, height: window.innerHeight },
  })
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') hide()
}

// The listeners of an open tooltip: a page mounts dozens of these. Fixed, it follows its anchor through a scroll and a resize.
function attach() {
  document.addEventListener('keydown', onKeydown, { capture: true })
  window.addEventListener('scroll', place, { capture: true, passive: true })
  window.addEventListener('resize', place)
}

function detach() {
  document.removeEventListener('keydown', onKeydown, { capture: true })
  window.removeEventListener('scroll', place, { capture: true })
  window.removeEventListener('resize', place)
}

async function show() {
  clearTimeout(timer)
  if (open.value || !target) return
  if (props.cut && measured && !isCut(measured)) return
  placed.value = null
  open.value = true
  attach()
  await nextTick()
  place()
}

function hide() {
  clearTimeout(timer)
  timer = undefined
  if (!open.value) return
  open.value = false
  detach()
}

const isHover = (event: PointerEvent) => event.pointerType === 'mouse' || event.pointerType === 'pen'

function onPointerenter(event: PointerEvent) {
  if (!isHover(event)) return
  clearTimeout(timer)
  timer = setTimeout(() => void show(), DELAY)
}
const onPointerleave = () => hide()
const onPointerdown = () => hide()
function onFocus() {
  if (!lastInputWasPointer()) void show()
}
const onBlur = () => hide()

onMounted(() => {
  trackInputModality()
  measured = marker.value?.parentElement ?? null
  target = (props.anchor ? measured?.closest<HTMLElement>(props.anchor) : null) ?? measured
  target?.addEventListener('pointerenter', onPointerenter)
  target?.addEventListener('pointerleave', onPointerleave)
  target?.addEventListener('pointerdown', onPointerdown)
  target?.addEventListener('focus', onFocus)
  target?.addEventListener('blur', onBlur)
})

onBeforeUnmount(() => {
  hide()
  target?.removeEventListener('pointerenter', onPointerenter)
  target?.removeEventListener('pointerleave', onPointerleave)
  target?.removeEventListener('pointerdown', onPointerdown)
  target?.removeEventListener('focus', onFocus)
  target?.removeEventListener('blur', onBlur)
  target = null
  measured = null
})
</script>

<template>
  <span
    ref="marker"
    hidden
  />
  <Teleport to="body">
    <Transition name="cp-tip">
      <div
        v-if="open"
        ref="box"
        data-tooltip
        aria-hidden="true"
        :data-side="placed?.side ?? 'below'"
        class="cp-tip layer-popover pointer-events-none fixed inline-flex w-max max-w-[min(20rem,calc(100vw-16px))] items-center gap-2 rounded-[8px] bg-ink px-2.5 py-1.5 text-[13px] leading-5 font-bold text-paper shadow-soft [overflow-wrap:anywhere]"
        :style="{
          top: `${placed?.top ?? 0}px`,
          left: `${placed?.left ?? 0}px`,
          visibility: placed ? 'visible' : 'hidden',
        }"
      >
        <slot />
      </div>
    </Transition>
  </Teleport>
</template>

<style>
/* The tooltip's motion (18-notizen § Motion, „Tooltip“): in, opacity 0→1 and 4 px towards its anchor over --cp-dur-fast on --cp-ease-out; out over
   --cp-dur-instant on --cp-ease-in. Reduced motion keeps the fade and drops the 4 px. */
.cp-tip {
  --tip-y: 4px;
}
.cp-tip[data-side=above] {
  --tip-y: -4px;
}
.cp-tip-enter-active {
  transition: opacity var(--cp-dur-fast) var(--cp-ease-out), transform var(--cp-dur-fast) var(--cp-ease-out);
}
.cp-tip-leave-active {
  transition: opacity var(--cp-dur-instant) var(--cp-ease-in), transform var(--cp-dur-instant) var(--cp-ease-in);
}
.cp-tip-enter-from,
.cp-tip-leave-to {
  opacity: 0;
  transform: translateY(var(--tip-y));
}
@media (prefers-reduced-motion: reduce) {
  .cp-tip { --tip-y: 0px; }
}
[data-motion=reduced] .cp-tip { --tip-y: 0px; }
</style>
