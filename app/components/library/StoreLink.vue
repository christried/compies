<script setup lang="ts">
// „Zum Shop“ (#1025; GLOSSARY: Store link): the game's Store link as the app's external link (ExternalLink: a new tab, the ↗, the new-tab text and the
// tooltip with the full address, in the look of a link in the notes), at 14 px. The text is a span of its own, so no space of the template reaches the underline. One home for every place that shows it.
defineProps<{
  /** The Store link, as the server stored it (an https address). */
  href: string
}>()

const { t } = useI18n()
</script>

<template>
  <ExternalLink
    :href="href"
    class="text-[14px]"
  >
    <span>{{ t('price.storeLink') }}</span>
  </ExternalLink>
</template>
