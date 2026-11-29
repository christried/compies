<script setup lang="ts">
import { ArrowUpRight } from '@lucide/vue'
import { NOTES_LINK_REL } from '~~/shared/notes-doc'

// „Zum Shop“ (#1025; GLOSSARY: Store link): the game's Store link, opened in a new tab with the `rel` of a link in the notes and in their look
// (notes.css `.cp-note a`: the info colour, 650, a 2 px underline 3 px below, the ink and 3 px on hover, then the ↗ and the new-tab text for
// assistive technology). The app's tooltip shows the full address, as a link in the notes does (#1039). One home for every place that shows it.
defineProps<{
  /** The Store link, as the server stored it (an https address). */
  href: string
}>()

const { t } = useI18n()
</script>

<template>
  <a
    :href="href"
    target="_blank"
    :rel="NOTES_LINK_REL"
    class="text-[14px] font-[650] text-info-fg underline decoration-2 underline-offset-3 hover:text-ink hover:decoration-3"
  >{{ t('price.storeLink') }}&#8288;<ArrowUpRight
    class="ml-0.5 inline-block size-3 align-[-0.08em]"
    :stroke-width="2.75"
    aria-hidden="true"
  /><span class="sr-only"> {{ t('notes.link.new_tab') }}</span><AppTooltip>{{ href }}</AppTooltip></a>
</template>
