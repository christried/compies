<script setup lang="ts">
// A card of SettingsRows on the Profil page (screen 25): the card, its title (the section's name), its rows divided by lines (the default slot), and under
// them its notices (`notes`, each a `ProfileCardNotice`). „Einstellungen“ (#400) and „Verbundene Konten“ (#677) are such cards.
defineProps<{
  title: string
  /** The id of the title, which names the section. */
  titleId: string
}>()

defineSlots<{
  default: () => unknown
  notes?: () => unknown
}>()
</script>

<template>
  <section
    :aria-labelledby="titleId"
    class="outline-memphis flex flex-col rounded-xl bg-surface pt-[18px] pb-1.5 shadow-card"
  >
    <h2
      :id="titleId"
      class="m-0 px-[18px] pb-1.5 text-[20px]"
    >
      {{ title }}
    </h2>

    <div class="flex flex-col divide-y-[1.5px] divide-line-soft">
      <slot />
    </div>

    <slot name="notes" />
  </section>
</template>
