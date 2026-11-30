<script setup lang="ts">
// The „Du“ tag (#1057, 23-alle-gegen-alle § The Party in this Format): it marks the viewer's own Party wherever a free-for-all Party's name shows,
// beside the name. `ink` on `paper`, so it reads on a row and on a card alike.
const { t } = useI18n()
</script>

<template>
  <span
    data-you
    class="inline-flex h-5 flex-none items-center rounded-[6px] bg-ink px-1.5 text-[11px] leading-none font-extrabold text-paper"
  >{{ t('common.you') }}</span>
</template>
