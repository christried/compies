<script setup lang="ts">
import { apiErrorKey } from '~/utils/common/api-error'
import type { GameShareSummary } from '~~/shared/game-share'

// „Spiele teilen“ (#715, spec #1042 stories 14 to 17): the sheet with the picker, and once the share is made its link with a copy button, as the Invite
// sheet shows the Invite link. Every opening starts at the picker again with nothing ticked. A refusal (a game archived or gone since the list loaded)
// keeps the picker and says why.
const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: [] }>()

const { t } = useI18n()
const { make } = useGameShares()

const made = ref<GameShareSummary | null>(null)
const busy = ref(false)
const refusal = ref<string | null>(null)
// A new picker per opening, so its ticks and filters start empty.
const round = ref(0)

watch(() => props.open, (open) => {
  if (!open) return
  made.value = null
  refusal.value = null
  round.value += 1
})

async function onConfirm(gameIds: string[]) {
  busy.value = true
  refusal.value = null
  try {
    made.value = await make(gameIds)
  }
  catch (failure) {
    refusal.value = apiErrorKey(failure)
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <AppSheet
    :open="open"
    :title="t('gameShare.title')"
    tall
    @close="emit('close')"
  >
    <template v-if="made">
      <p class="m-0 text-[14px] text-pretty text-ink-2">
        {{ t('gameShare.linkText', { n: made.count }, made.count) }}
      </p>
      <InviteLinkCard
        :url="made.url"
        :label="t('gameShare.linkLabel')"
      />
      <AppButton
        variant="secondary"
        class="self-start"
        @click="emit('close')"
      >
        {{ t('gameShare.done') }}
      </AppButton>
    </template>

    <template v-else>
      <NoticeBanner
        v-if="refusal"
        tone="critical"
      >
        {{ t(refusal) }}
      </NoticeBanner>
      <GameSharePicker
        :key="round"
        :busy="busy"
        @confirm="onConfirm"
      />
    </template>
  </AppSheet>
</template>
