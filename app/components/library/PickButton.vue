<script setup lang="ts">
import { Check, Plus } from '@lucide/vue'

// A game card's tick in a pick (#715, #1044; usePickedGames): ＋ „<Spiel> auswählen“ while it is not ticked, the green ✓ „<Spiel> abwählen“ once it is.
defineProps<{
  /** The game's name, for the button's label. */
  name: string
  picked: boolean
}>()
const emit = defineEmits<{ toggle: [] }>()

const { t } = useI18n()
</script>

<template>
  <IconButton
    v-if="picked"
    :icon="Check"
    :label="t('gameShare.remove', { name })"
    tone="success"
    @click="emit('toggle')"
  />
  <IconButton
    v-else
    :icon="Plus"
    :label="t('gameShare.add', { name })"
    @click="emit('toggle')"
  />
</template>
