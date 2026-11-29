<script setup lang="ts">
import { ChevronLeft, ChevronRight } from '@lucide/vue'

// The breadcrumb of a page below another page (#815, 22-breadcrumbs § PageBreadcrumb), in place of its back link. The page gives the trail: its
// parents' labels and addresses, then its own label (no `to`). `cuttable` marks the game or Event crumb, the only one that may be cut; a cut name
// shows in full in the app's tooltip (CutText, #873), never in a native `title`, on the hover and the keyboard focus of its link while its label is
// measured. From md (980) the whole trail shows in a navigation „Du bist hier“, below md only the parent, as one link in a navigation „Zurück“ (the
// h1 names the page). One breakpoint in CSS, nothing measured. There is no Home crumb: the logo is Home. A crumb whose name is not known yet (the
// game still loading) is left out by the page, so no crumb is ever empty.
interface Crumb {
  label: string
  /** The crumb's address; every crumb but the current page has one. */
  to?: string
  /** The game or the Event: the one crumb that gives way to a long name. */
  cuttable?: boolean
}

const props = defineProps<{ crumbs: Crumb[] }>()
const { t } = useI18n()

// Below md the back link goes to the nearest parent: the last crumb with an address.
const parent = computed(() => props.crumbs.findLast(crumb => crumb.to !== undefined))

// A crumb's label: one line, cut with „…“ when the crumb gives way; its tooltip shows on the link around it.
const LABEL = 'min-w-0 truncate text-[14px] leading-5'
</script>

<template>
  <nav
    :aria-label="t('breadcrumb.label')"
    class="-mt-[6px] mb-[2px] -ml-[10px] hidden min-w-0 max-w-full md:flex"
  >
    <ol class="m-0 flex h-11 min-w-0 max-w-full list-none flex-nowrap items-center p-0">
      <li
        v-for="(crumb, index) in crumbs"
        :key="index"
        class="flex items-center"
        :class="crumb.cuttable ? 'min-w-0 flex-[0_1_auto]' : 'flex-none'"
      >
        <AppIcon
          v-if="index > 0"
          :icon="ChevronRight"
          :size="14"
          class="h-11 w-4 place-items-center text-ink-2"
        />
        <NuxtLink
          v-if="crumb.to !== undefined"
          :to="crumb.to"
          class="crumb-link flex h-11 min-w-0 items-center text-ink-2 no-underline outline-none hover:text-ink focus-visible:text-ink active:text-ink"
          :class="{ 'max-w-[320px]': crumb.cuttable }"
        >
          <span class="crumb-pill flex h-8 min-w-0 items-center rounded-full border-2 border-transparent px-2">
            <CutText
              :text="crumb.label"
              :plain="!crumb.cuttable"
              anchor="a"
              :class="[LABEL, 'font-bold']"
            />
          </span>
        </NuxtLink>
        <span
          v-else
          aria-current="page"
          class="flex h-11 min-w-0 items-center px-2.5 text-ink"
          :class="{ 'max-w-[320px]': crumb.cuttable }"
        >
          <CutText
            :text="crumb.label"
            :plain="!crumb.cuttable"
            :class="[LABEL, 'font-extrabold']"
          />
        </span>
      </li>
    </ol>
  </nav>

  <nav
    v-if="parent?.to"
    :aria-label="t('common.back')"
    class="-mt-[6px] mb-[2px] -ml-[10px] flex min-w-0 max-w-full md:hidden"
  >
    <NuxtLink
      :to="parent.to"
      class="crumb-link flex h-11 min-w-0 max-w-full items-center text-ink-2 no-underline outline-none hover:text-ink focus-visible:text-ink active:text-ink"
    >
      <span class="crumb-pill flex h-8 min-w-0 items-center gap-0.5 rounded-full border-2 border-transparent pr-2.5 pl-1">
        <AppIcon
          :icon="ChevronLeft"
          :size="16"
        />
        <CutText
          :text="parent.label"
          :plain="!parent.cuttable"
          anchor="a"
          :class="[LABEL, 'font-bold']"
        />
      </span>
    </NuxtLink>
  </nav>
</template>

<style>
/* 22-breadcrumbs § States: the states sit on the pill, the hit area is the 44 px link. At rest the pill's border is there but transparent, so hover never
   shifts the layout. Background, border and colour change over dur-fast, shadow and the press over dur-instant, all on ease-snap. Hover only where a
   device hovers (a device that does not keeps the pill at rest after a tap); a touch shows the press instead of the browser's tap highlight. Hover and
   keyboard focus raise the pill alike, in one rule; focus adds its ring. */
.crumb-link {
  -webkit-tap-highlight-color: transparent;
  transition: color var(--cp-dur-fast) var(--cp-ease-snap);
}
.crumb-pill {
  transition: background-color var(--cp-dur-fast) var(--cp-ease-snap), border-color var(--cp-dur-fast) var(--cp-ease-snap),
    box-shadow var(--cp-dur-instant) var(--cp-ease-snap), transform var(--cp-dur-instant) var(--cp-ease-snap);
}
.crumb-link:hover .crumb-pill,
.crumb-link:focus-visible .crumb-pill {
  border-color: var(--cp-line);
  background-color: var(--cp-surface);
  box-shadow: var(--cp-shadow-sm);
}
@media (hover: none) {
  .crumb-link:hover:not(:focus-visible, :active) .crumb-pill {
    border-color: transparent;
    background-color: transparent;
    box-shadow: none;
  }
}
.crumb-link:focus-visible .crumb-pill {
  outline: 3px solid var(--cp-focus);
  outline-offset: 3px;
}
.crumb-link:active .crumb-pill {
  border-color: var(--cp-line);
  background-color: var(--cp-paper-2);
  box-shadow: none;
  transform: translate(3px, 3px);
}
</style>
