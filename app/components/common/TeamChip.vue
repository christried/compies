<script setup lang="ts">
// A team's label: its mark and its name (DS People, 02-components § TeamChip). The name sits on a solid chip of the Team
// colour, never on the pattern. On a phone the name wraps to at most two lines (11-event-seite § GameBoard), from `md`
// it truncates on one line; a cut name shows in full in the app's tooltip (#1039) and stays whole in the DOM,
// so it is the accessible name too. `compact` is the mark alone, for tight rows, and then the chip carries the name as
// its label and its tooltip.
import { teamVar } from '~/utils/common/team-style'

const props = withDefaults(defineProps<{
  /** The Team colour index, 1 to 8. */
  team: number
  /** The Team name, or the colour's name when the team has none (teamName). */
  name: string
  compact?: boolean
}>(), { compact: false })
</script>

<template>
  <span
    class="flex min-w-0 items-center gap-2"
    :role="compact ? 'img' : undefined"
    :aria-label="compact ? name : undefined"
  >
    <AppTooltip v-if="compact">
      {{ name }}
    </AppTooltip>
    <TeamMark
      :team="team"
      :size="compact ? 20 : 26"
      class="max-md:!size-5"
    />
    <span
      v-if="!compact"
      data-team-name
      class="min-w-0 rounded-[6px] px-1.5 py-px font-display text-[13px] leading-[1.3] font-normal hyphens-auto [overflow-wrap:anywhere] line-clamp-2 md:line-clamp-none md:truncate md:px-2 md:text-[19px]"
      :style="{ backgroundColor: teamVar(props.team), color: teamVar(props.team, 'ink') }"
    >{{ name }}<AppTooltip cut>{{ name }}</AppTooltip></span>
  </span>
</template>
