<script setup lang="ts">
// The line under Profil's „Verbundene Konten“ when „Verbinden“ came back without a link, or could not start (#1080): what happened, and what the User can
// do. A cancel at the service is told calmly, the rest as an alert.
const { t } = useI18n()
const { notice } = useProviderLink()
</script>

<template>
  <div
    v-if="notice"
    class="px-[18px] pt-1.5 pb-3"
  >
    <NoticeBanner :tone="notice.tone">
      {{ t(notice.key, { provider: notice.provider ? t(`auth.provider.${notice.provider}`) : '' }) }}
    </NoticeBanner>
  </div>
</template>
