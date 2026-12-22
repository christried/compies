<script setup lang="ts">
import type { DemoMark } from '~/composables/tour/useDemoEvent'
import type { EventContext } from '~/utils/event/event-page'
import { CALM_SHAPES } from '~/utils/shell/memphis-shapes'

// Layout frame. hub = header + HubNav (bottom tab bar below md); event = header with a title area; bare = header only
// (errors, sign-in). Every page ends with the PageFooter: signed in from md up (the user menu holds its links below md),
// signed out at every width.
// The Event page (#166, 11-event-seite § EventPage) uses more of it: `banner` sits right under the header over the full
// width (the ConnectionBanner), `actions` is the header's right side beside the sound button, `panel` is the side panel
// from md up (340 px, sticky under the header, it scrolls inside; below md there is none), and `tabs` is the phone's bottom
// tab bar. With a panel the page lays out its own stage (padding, width), because it knows its blocks.
// `layers` (#587) is the last child of the frame: fixed layers that stay usable while `covered` makes the rest `inert`. They cannot be
// slot children of <main>, which is itself `inert` then. The header gets the attribute as a fallthrough, so it keeps one root element.
withDefaults(defineProps<{
  kind?: 'hub' | 'event' | 'bare'
  /** The stage fills the frame edge to edge, without padding or max width (sign-in, setup). */
  flush?: boolean
  /** A hub page that is a task, not a place, leaves out the phone tab bar (screen M2). */
  noTabs?: boolean
  /** The head's party hat (#38): the Event page passes it for a Player in a Leading Party; every other page passes none. */
  accessory?: 'partyhat'
  /** The Event of an Event page (#426): the header's nav names it under Events. */
  event?: EventContext
  /** A Clip's backdrop (#587) or the Tour (#647) covers the page: everything here takes no pointer, tap or key; what the `layers` slot holds stays usable. */
  covered?: boolean
  /** The Tour's demo (#1097): the header is the demo's mark, and stays usable while the page is covered (its way out). */
  demo?: DemoMark
}>(), { kind: 'hub', flush: false, noTabs: false, accessory: undefined, event: undefined, covered: false, demo: undefined })

const { t } = useI18n()
const user = useAuthUser()
</script>

<template>
  <div class="tex-paper flex min-h-dvh flex-col text-ink">
    <a
      href="#stage"
      :inert="covered || undefined"
      class="fixed top-2 left-2 layer-toast -translate-y-24 rounded-pill bg-primary px-4 py-2 font-extrabold text-on-primary focus:translate-y-0"
    >{{ t('app.skipToStage') }}</a>

    <AppHeader
      :kind="kind"
      :flush="flush"
      :accessory="accessory"
      :event="event"
      :demo="demo"
      :inert="(covered && !demo) || undefined"
    >
      <template #title>
        <slot name="title" />
      </template>
      <template #actions>
        <slot name="actions" />
      </template>
    </AppHeader>

    <slot name="banner" />

    <div
      class="flex flex-1 items-stretch"
      :inert="covered || undefined"
    >
      <!-- `decor` (#675, #1112): the shapes behind the page, the calm set unless the page brings its own. The column is positioned, so it paints over them. -->
      <slot name="decor">
        <MemphisShapes :shapes="CALM_SHAPES" />
      </slot>

      <div
        class="relative flex min-w-0 flex-1 flex-col"
        :class="$slots.decor && 'layer-content'"
      >
        <main
          id="stage"
          tabindex="-1"
          class="flex w-full flex-1 flex-col"
          :class="!flush && !$slots.panel && 'mx-auto max-w-[1100px] px-3.5 pt-3.5 pb-5 md:px-6 md:pt-5'"
        >
          <slot />
        </main>

        <PageFooter :class="user && 'max-md:hidden'" />
      </div>

      <!-- `data-tour` and `data-tour-edge` (#648): the Tour's panel step. The panel is sticky chrome: the Tour does not scroll to it and its hole is flush with the header. -->
      <aside
        v-if="$slots.panel"
        data-tour="panel"
        data-tour-edge="panel"
        :aria-label="t('app.sidePanel')"
        class="sticky top-[calc(var(--cp-header-h)+var(--cp-bw))] hidden h-[calc(100dvh-var(--cp-header-h)-var(--cp-bw))] w-panel flex-none flex-col self-start border-l-(length:--cp-bw) border-edge bg-surface md:flex"
      >
        <slot name="panel" />
      </aside>
    </div>

    <HubNav
      v-if="kind === 'hub' && !noTabs"
      layout="tabs"
      :viewer="user"
      :inert="covered || undefined"
      class="sticky bottom-0 layer-sticky md:hidden"
    />
    <!-- `data-tour-edge` (#460): the Tour's bottom edge of the usable area, where the tab bar shows. `data-emote-floor` (#1027): a bar fixed at the bottom, which the Emote corner of Reduced motion sits above. -->
    <div
      v-if="$slots.tabs"
      data-tour-edge="tabs"
      data-emote-floor
      :inert="covered || undefined"
      class="sticky bottom-0 layer-sticky md:hidden"
    >
      <slot name="tabs" />
    </div>

    <slot name="layers" />
  </div>
</template>
