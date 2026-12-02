<script setup lang="ts">
import type { NoticeTone } from '~/utils/common/notice'

// A notice under the rows of a `ProfileRowsCard`: a NoticeBanner of its tone, indented as the rows' text.
defineProps<{ tone: NoticeTone }>()
</script>

<template>
  <div class="px-[18px] pt-1.5 pb-3">
    <NoticeBanner :tone="tone">
      <slot />
    </NoticeBanner>
  </div>
</template>
