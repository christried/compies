<script setup lang="ts">
import type { MoveTarget } from '~/components/common/MoveToMenuList.vue'
import { MD_QUERY } from '~/composables/common/useMediaQuery'

// The keyboard and touch way to move somebody (#160, 02-components § MoveToMenu): every place with the reason it is
// closed. A popover beside the person on a desktop, a bottom sheet on a phone. Esc, a press outside and a pick close
// it; the focus goes back to the person.
const props = withDefaults(defineProps<{
  open: boolean
  /** The person it moves; the title asks where to. */
  name?: string
  /** A title of its own, for a menu that moves nobody (the Session rows' „Mehr“, #349). */
  title?: string
  targets: MoveTarget[]
  /** The person's button, which the popover sits under and which gets the focus back. */
  anchor: HTMLElement | null
}>(), { name: '', title: undefined })

const emit = defineEmits<{ close: [], pick: [key: string] }>()

const { t } = useI18n()
const shownTitle = computed(() => props.title ?? t('board.whereTo', { name: props.name }))
const popover = useTemplateRef<HTMLElement>('popover')
const list = useTemplateRef<{ focusFirst: () => void }>('list')

// The shell's own breakpoint (N8, the page's `wide`): below it the page has a tab bar and sheets come from the bottom.
const wide = useMediaQuery(MD_QUERY)
const narrow = computed(() => wide.value === false)
const position = ref({ top: 0, left: 0 })

// The popover is a layer of its own (#785): the Tour waits while it is open (useOpenLayers). The phone's sheet is counted by AppSheet already.
useOpenLayers().track(computed(() => props.open && !narrow.value))

watch(() => props.open, async (open) => {
  if (!open) return
  const rect = props.anchor?.getBoundingClientRect()
  if (rect) position.value = { top: rect.bottom + 6, left: Math.max(8, Math.min(rect.left, window.innerWidth - 288)) }
  await nextTick()
  list.value?.focusFirst()
}, { immediate: true, flush: 'post' })

function close() {
  emit('close')
  props.anchor?.focus()
}

function onDocumentPointerDown(event: PointerEvent) {
  if (!props.open || narrow.value) return
  const target = event.target as Node
  if (popover.value?.contains(target) || props.anchor?.contains(target)) return
  close()
}

onMounted(() => document.addEventListener('pointerdown', onDocumentPointerDown))
onBeforeUnmount(() => document.removeEventListener('pointerdown', onDocumentPointerDown))
</script>

<template>
  <AppSheet
    v-if="narrow"
    :open="open"
    :title="shownTitle"
    @close="close"
  >
    <MoveToMenuList
      ref="list"
      :targets="targets"
      :label="shownTitle"
      @pick="emit('pick', $event)"
    />
  </AppSheet>
  <Teleport
    v-else
    to="body"
  >
    <!-- eslint-disable-next-line vuejs-accessibility/no-static-element-interactions -- Escape closes the popover -->
    <div
      v-if="open"
      ref="popover"
      class="animate-enter layer-popover fixed flex w-72 flex-col gap-1 rounded-[18px] border-(length:--cp-bw) border-line bg-surface p-2 text-ink shadow-modal"
      :style="{ top: `${position.top}px`, left: `${position.left}px` }"
      @keydown.esc.stop="close"
    >
      <p class="m-0 px-3 pt-1 font-display text-[18px] leading-tight">
        {{ shownTitle }}
      </p>
      <MoveToMenuList
        ref="list"
        :targets="targets"
        :label="shownTitle"
        @pick="emit('pick', $event)"
      />
    </div>
  </Teleport>
</template>
