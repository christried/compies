<script setup lang="ts">
import { ArrowUpRight } from '@lucide/vue'
import { NOTES_LINK_REL } from '~~/shared/notes-doc'

// A link to a page outside Compies (#729, #1025): a link in the notes (RichNotes) and „Zum Shop“ (StoreLink) are this one piece. It opens in a new tab
// with NOTES_LINK_REL, and after its text come a word joiner and the ↗, so the arrow never wraps alone, then the new-tab text for assistive technology;
// the app's tooltip shows the full address (#1039). The look is notes.css's `.cp-link` (the notes link's, `.cp-note a`): the one stylesheet of a rendered
// notes document keeps it, and the arrow's size is its `--note-ic`, 12 px outside a note.
defineProps<{
  /** An http or https address, as the caller checked it. */
  href: string
}>()

const { t } = useI18n()
</script>

<template>
  <a
    :href="href"
    target="_blank"
    :rel="NOTES_LINK_REL"
    class="cp-link"
  ><slot />&#8288;<ArrowUpRight
    class="cp-note-arrow"
    aria-hidden="true"
  /><span class="cp-note-new-tab sr-only"> {{ t('notes.link.new_tab') }}</span><AppTooltip>{{ href }}</AppTooltip></a>
</template>
