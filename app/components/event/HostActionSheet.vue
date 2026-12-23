<script setup lang="ts">
import type { DockAction } from '~/components/event/HostDock.vue'
import { groupActions } from '~/utils/event/dock-groups'

// The Host's actions on a phone (02-components § HostDock, #155): one sheet with every action it is given under its heading, a disabled one with its reason, a
// hold as a hold. The crown opens it with all of the dock's, the Veto bar's „Mehr“ with those that apply in the Veto window (#1111).
const props = defineProps<{ open: boolean, actions: DockAction[] }>()
const emit = defineEmits<{ close: [] }>()

const { t } = useI18n()
const groups = computed(() => groupActions(props.actions))

function run(action: DockAction) {
  action.run()
  emit('close')
}

// A hold action in the sheet: the sheet closes once the server took it.
async function runHold(action: DockAction): Promise<boolean> {
  const worked = (await action.run()) !== false
  if (worked) emit('close')
  return worked
}
</script>

<template>
  <AppSheet
    :open="open"
    :title="t('dock.label')"
    @close="emit('close')"
  >
    <div class="flex flex-col gap-4">
      <div
        v-for="group in groups"
        :key="group.name"
        role="group"
        :aria-label="group.name"
        class="flex flex-col gap-2.5"
      >
        <p
          class="text-caption tracking-[0.08em] text-ink-2 uppercase"
          aria-hidden="true"
        >
          {{ group.name }}
        </p>
        <template
          v-for="action in group.actions"
          :key="action.key"
        >
          <HoldToConfirmButton
            v-if="action.hold"
            :label="action.label"
            :icon="action.icon"
            :variant="action.primary ? 'primary' : 'secondary'"
            size="row"
            hint="badge"
            block
            :action="() => runHold(action)"
          />
          <button
            v-else
            type="button"
            class="outline-memphis hit-44 flex min-h-14 items-center gap-3 rounded-pill border-(length:--cp-bw) border-line px-5 py-2 text-left font-bold shadow-btn hover:tint aria-disabled:border-dashed aria-disabled:bg-paper-2 aria-disabled:text-ink-3 aria-disabled:hover:bg-none"
            :class="action.primary ? 'bg-primary text-on-primary' : 'bg-surface text-ink'"
            :aria-disabled="action.disabledReason ? 'true' : undefined"
            @click="run(action)"
          >
            <AppIcon
              :icon="action.icon"
              :size="18"
            />
            <span class="flex flex-col leading-tight">
              {{ action.label }}
              <span
                v-if="action.disabledReason"
                class="text-caption font-semibold text-ink-2"
              >{{ action.disabledReason }}</span>
            </span>
          </button>
        </template>
      </div>
    </div>
  </AppSheet>
</template>
