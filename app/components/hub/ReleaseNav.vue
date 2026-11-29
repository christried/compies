<script setup lang="ts">
import { formatReleaseDate, RELEASES } from '~/utils/hub/changelog'
import { reducedMotion } from '~/utils/common/motion'

// The Release navigation on Neuigkeiten: the sticky rail from md up (09 § ReleaseRail), the jump strip below
// (09 § ReleaseJumpStrip). Both link to `#<version>` and leave the scrolling of the page to it through `jump`.
// Each scrolls only its own list (#705): the rail is no taller than the window under the header and keeps the
// Release in view inside it, the strip brings a chosen pill into its row.
const props = defineProps<{
  variant: 'rail' | 'strip'
  /** The Release in view, marked in the rail. */
  current?: string
}>()
const emit = defineEmits<{ jump: [version: string] }>()

const { t } = useI18n()

const items = RELEASES.map((release, i) => {
  const date = formatReleaseDate(release.date)
  const newest = i === 0
  const label = t(newest ? 'news.itemNew' : 'news.item', { v: release.version, name: release.name, date })
  return { version: release.version, name: release.name, date, newest, label }
})

const railList = useTemplateRef('railList')
const pillRow = useTemplateRef('pillRow')

/** Scrolls `list` along one axis just far enough that `version`'s entry is `margin` px inside it. `scrollBy` on the
 *  list, never `scrollIntoView`, which would scroll the page as well. */
function reveal(list: HTMLElement | null, version: string | undefined, axis: 'x' | 'y', margin: number) {
  const entry = version && list?.querySelector(`a[href="#${CSS.escape(version)}"]`)
  if (!list || !entry) return
  const view = list.getBoundingClientRect()
  if (view.width === 0 && view.height === 0) return // hidden at this width (the rail below md)
  const box = entry.getBoundingClientRect()
  const [start, end, viewStart, viewEnd] = axis === 'y' ? [box.top, box.bottom, view.top, view.bottom] : [box.left, box.right, view.left, view.right]
  const delta = start < viewStart + margin ? start - viewStart - margin : end > viewEnd - margin ? end - viewEnd + margin : 0
  if (delta === 0) return
  const behavior = reducedMotion() ? 'auto' : 'smooth'
  list.scrollBy(axis === 'y' ? { top: delta, behavior } : { left: delta, behavior })
}

watch(() => props.current, version => reveal(railList.value, version, 'y', 8), { flush: 'post' })

/** A chosen pill comes into its row, 16 px in, where the row's padding ends, and the page jumps to its Release. */
function choosePill(version: string) {
  reveal(pillRow.value, version, 'x', 16)
  emit('jump', version)
}
</script>

<template>
  <nav
    v-if="variant === 'rail'"
    :aria-label="t('news.rail')"
    class="outline-memphis flex max-h-[calc(100dvh-112px)] flex-col rounded-xl bg-surface p-2 shadow-card"
  >
    <span class="label flex-none px-3 pt-2 pb-1.5 text-ink-2">{{ t('news.rail') }}</span>
    <div
      ref="railList"
      data-release-scroller
      class="flex min-h-0 flex-col gap-0.5 overflow-y-auto"
    >
      <a
        v-for="item in items"
        :key="item.version"
        :href="`#${item.version}`"
        :aria-current="item.version === current ? 'true' : undefined"
        :aria-label="item.label"
        class="flex min-h-[58px] flex-none flex-col justify-center gap-1 rounded-lg px-3 py-2 no-underline"
        :class="item.version === current ? 'bg-ink text-paper' : 'text-ink hover:bg-paper-2'"
        @click.prevent="emit('jump', item.version)"
      >
        <span class="flex min-w-0 items-baseline gap-2">
          <span class="flex-none font-num text-[15px] leading-none">{{ item.version }}</span>
          <span
            class="min-w-0 truncate text-[14px]"
            data-release-name
            :class="item.version === current ? 'font-extrabold' : 'font-bold'"
          >{{ item.name }}<AppTooltip cut>{{ item.name }}</AppTooltip></span>
        </span>
        <span
          class="flex items-center gap-1.5 text-[12px] font-semibold"
          :class="item.version !== current && 'text-ink-2'"
        >
          {{ item.date }}
          <span
            v-if="item.newest"
            class="inline-flex h-[18px] items-center rounded-pill bg-primary px-1.5 text-[12px] leading-none font-extrabold text-on-primary"
            :class="item.version !== current && 'border-[1.5px] border-line'"
          >{{ t('news.new') }}</span>
        </span>
      </a>
    </div>
  </nav>

  <nav
    v-else
    :aria-label="t('news.rail')"
    class="flex flex-col gap-1.5"
  >
    <!-- Bleeds to the screen edge over the page padding, without a scrollbar. -->
    <div
      ref="pillRow"
      data-release-scroller
      class="-mx-4 flex gap-2 overflow-x-auto px-4 pt-0.5 pb-2 [scrollbar-width:none]"
    >
      <a
        v-for="item in items"
        :key="item.version"
        :href="`#${item.version}`"
        :aria-label="item.label"
        class="inline-flex h-11 flex-none items-center rounded-pill border-2 border-line px-3.5 font-num text-[14px] leading-none no-underline shadow-sm"
        :class="item.newest ? 'bg-primary text-on-primary' : 'bg-surface text-ink'"
        @click.prevent="choosePill(item.version)"
      >{{ item.version }}</a>
    </div>
  </nav>
</template>
