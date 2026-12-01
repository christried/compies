<script setup lang="ts">
import { X } from '@lucide/vue'
import type { EventView } from '~~/shared/event'

// The Battle replay's layer (#684): a modal dialog over the stage column on a desktop and full screen on a phone, as the Award ceremony's is.
// It is for this Member alone: nothing is sent. The page mounts it always (`useDialog` watches `open`) and owns `open`; the close button,
// Escape and the back gesture ask for `close`. The replay inside is mounted with the dialog only, so it starts from its beginning each time and GSAP loads on the
// first opening, never on a finished page that stays closed (ADR 0015).
const props = defineProps<{
  open: boolean
  /** The finished Event's read: its Rounds with a Result and its teams (the Parties come from the page's `provideParties`). */
  view: Pick<EventView, 'results' | 'teams'>
}>()

const emit = defineEmits<{
  /** Close button or Escape: the page sets `open` to false. */
  close: []
}>()

const { t } = useI18n()
const headingId = useId()
const introId = useId()
const panel = useTemplateRef<HTMLElement>('panel')
const open = toRef(props, 'open')
const { onKeydown } = useDialog(open, panel, () => emit('close'))
// The back gesture closes it too (#1076), and puts nothing on the history that outlives the layer.
useBackClose(open, () => emit('close'))

// Escape closes from anywhere while the layer is open, as the ceremony's does: on a desktop the side panel stays visible, so focus can sit outside the dialog.
function onWindowKeydown(event: KeyboardEvent) {
  // Inside the dialog, `useDialog` has it already.
  if (event.key !== 'Escape' || event.defaultPrevented || !props.open || panel.value?.contains(event.target as Node)) return
  emit('close')
}
onMounted(() => window.addEventListener('keydown', onWindowKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onWindowKeydown))
</script>

<template>
  <Teleport to="body">
    <!-- eslint-disable-next-line vuejs-accessibility/no-static-element-interactions -- Escape and the focus trap of the dialog -->
    <div
      v-if="open"
      ref="panel"
      role="dialog"
      aria-modal="true"
      :aria-labelledby="headingId"
      :aria-describedby="introId"
      data-replay-layer
      class="fixed layer-modal tex-paper animate-enter overflow-y-auto max-md:inset-0 md:top-[calc(var(--cp-header-h)+var(--cp-bw))] md:right-(--cp-panel-w) md:bottom-0 md:left-0"
      @keydown="onKeydown"
    >
      <div class="mx-auto flex w-full max-w-3xl flex-col gap-3 px-4 pt-3 pb-6">
        <div class="flex min-h-11 items-center justify-between gap-3">
          <h2
            :id="headingId"
            class="font-display text-[24px] leading-none"
          >
            {{ t('replay.title') }}
          </h2>
          <IconButton
            :icon="X"
            :label="t('common.close')"
            data-autofocus
            @click="emit('close')"
          />
        </div>
        <BattleReplay
          :results="view.results"
          :teams="view.teams"
          :intro-id="introId"
        />
      </div>
    </div>
  </Teleport>
</template>
