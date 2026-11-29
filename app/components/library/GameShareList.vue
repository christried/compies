<script setup lang="ts">
import { Ban } from '@lucide/vue'
import { formatShortDayYear } from '~/utils/common/berlin-time'
import type { GameShareSummary } from '~~/shared/game-share'

// The Host's running Game shares on the library page (#715, spec #1042 story 19): each with the number of games it offers now, the day it was made, its
// link to copy and „Beenden“, which asks first and then deletes it, so the link leads nowhere at once. Nothing shows while the Host has no share.
const { t } = useI18n()
const { shares, error, refresh, end } = useGameShares()

const ending = ref<GameShareSummary | null>(null)
const busy = ref(false)

async function confirmEnd() {
  const share = ending.value
  if (!share) return
  busy.value = true
  await end(share.token)
  busy.value = false
  ending.value = null
}
</script>

<template>
  <NoticeBanner
    v-if="error && !shares"
    tone="critical"
  >
    {{ t('gameShare.listFailed') }}
    <template #action>
      <AppButton
        variant="secondary"
        @click="refresh()"
      >
        {{ t('errorPage.generic.retry') }}
      </AppButton>
    </template>
  </NoticeBanner>

  <section
    v-else-if="shares && shares.length > 0"
    class="flex flex-col gap-2"
  >
    <h2 class="m-0 font-display text-[22px] leading-tight font-normal">
      {{ t('gameShare.listTitle') }}
    </h2>
    <ul
      :aria-label="t('gameShare.listTitle')"
      class="m-0 flex list-none flex-col gap-2 p-0"
    >
      <li
        v-for="share in shares"
        :key="share.id"
        class="flex flex-col gap-2 rounded-md border-(length:--cp-bw) border-line bg-surface p-3"
      >
        <div class="flex flex-wrap items-center gap-2 text-[14px]">
          <b>{{ t('gameShare.count', { n: share.count }, share.count) }}</b>
          <span class="flex-1 text-ink-2">{{ t('gameShare.since', { day: formatShortDayYear(new Date(share.createdAt)) }) }}</span>
          <AppButton
            variant="secondary"
            :aria-label="t('gameShare.endLabel', { n: share.count }, share.count)"
            @click="ending = share"
          >
            <template #icon>
              <AppIcon :icon="Ban" />
            </template>
            {{ t('gameShare.end') }}
          </AppButton>
        </div>
        <InviteLinkCard
          :url="share.url"
          :label="t('gameShare.linkLabel')"
        />
      </li>
    </ul>
  </section>

  <ConfirmModal
    :open="ending !== null"
    :title="t('gameShare.endTitle')"
    :icon="Ban"
    :confirm-label="t('gameShare.end')"
    :loading="busy"
    @confirm="confirmEnd"
    @cancel="ending = null"
  >
    <p class="m-0">
      {{ t('gameShare.endText') }}
    </p>
  </ConfirmModal>
</template>
