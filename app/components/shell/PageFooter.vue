<script setup lang="ts">
import { RELEASES } from '~/utils/hub/changelog'
import { reducedMotion } from '~/utils/common/motion'

// The footer on every page (10-footer-und-anmerkungen § PageFooter): „Impressum ◆ Datenschutz ● Version x.y.z ■ Feedback“,
// the version being the newest Release (Neuigkeiten). The NEU chip shows for a signed-in User until this device
// has seen that Release. „Feedback“ (#1144) opens the Feedback dialog, signed in and signed out (#1145). `menu` is the same row inside UserMenu, below md (the menu closes on a click).
const props = withDefaults(defineProps<{ variant?: 'page' | 'menu' }>(), { variant: 'page' })

const { t } = useI18n()
const route = useRoute()
const user = useAuthUser()
const { seen } = useNewsSeen()
const { docked, raised } = useHostDock()
const { shown: pilled } = useStepperPill()
const { show: showFeedback } = useFeedback()

const version = RELEASES[0]?.version
const page = computed(() => props.variant === 'page')
// Undefined until mounted, so the server render and the first paint show no chip.
const unseen = computed(() => !!user.value && seen.value !== undefined && seen.value !== version)

// Link look (10 § PageFooter): the marker is a highlighter that grows on hover and stays on
// the current page; the 44 px hit area comes from the padding.
// In Dunkel ink is cream, which reads 1.26:1 on the yellow, so the marker covers the whole line there and the text takes
// on-primary (#431). In Hell the lower 45 % stays: ink reads on both halves of the letter.
const LINK = 'inline-block rounded-[8px] px-0.5 py-3 leading-5 font-bold whitespace-nowrap text-ink underline decoration-2 decoration-line-soft underline-offset-[5px] bg-[image:linear-gradient(transparent_55%,var(--cp-primary)_55%)] dark:bg-[image:linear-gradient(var(--cp-primary),var(--cp-primary))] bg-no-repeat bg-origin-content bg-clip-content bg-[length:0%_100%] transition-[background-size,color,text-decoration-color] duration-(--cp-dur-base) ease-(--cp-ease-out) hover:bg-[length:100%_100%] hover:text-on-primary hover:decoration-line motion-reduce:transition-none reduced:transition-none aria-[current=page]:bg-[length:100%_100%] aria-[current=page]:font-extrabold aria-[current=page]:no-underline aria-[current=page]:text-on-primary'

const items = computed(() => [
  { to: '/impressum', text: t('legal.links.impressum'), sep: null },
  { to: '/datenschutz', text: t('legal.links.datenschutz'), sep: 'diamond' },
  { to: '/neuigkeiten', text: null, sep: 'circle' },
] as const)

// On Neuigkeiten the version link goes to the top of the page instead of reloading the list.
function toTop() {
  if (route.path !== '/neuigkeiten') return
  window.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' })
}
</script>

<template>
  <component
    :is="page ? 'footer' : 'div'"
    v-if="version"
    :class="page ? 'flex flex-none flex-col items-center border-t-(length:--cp-bw) border-line bg-surface px-4 py-1.5' : 'flex flex-wrap items-center gap-x-2 px-1.5'"
    :role="page ? undefined : 'group'"
    :aria-label="page ? undefined : t('legal.nav')"
  >
    <component
      :is="page ? 'nav' : 'div'"
      :aria-label="page ? t('legal.nav') : undefined"
      :class="page ? 'flex flex-wrap items-center justify-center gap-x-3' : 'contents'"
    >
      <span
        v-for="item in items"
        :key="item.to"
        class="inline-flex items-center gap-2 whitespace-nowrap"
      >
        <span
          v-if="item.sep === 'diamond'"
          aria-hidden="true"
          class="size-[9px] flex-none rotate-45 border-2 border-line bg-mint"
        />
        <span
          v-if="item.sep === 'circle'"
          aria-hidden="true"
          class="size-[9px] flex-none rounded-full border-2 border-line bg-primary"
        />
        <NuxtLink
          :to="item.to"
          :role="page ? undefined : 'menuitem'"
          :aria-current="route.path === item.to ? 'page' : undefined"
          :aria-label="item.to === '/neuigkeiten' && unseen ? t('news.versionUnseen', { v: version }) : undefined"
          :class="[LINK, page ? 'text-[14px]' : 'text-[13px]']"
          @click="item.to === '/neuigkeiten' && toTop()"
        >
          <template v-if="item.to === '/neuigkeiten'">
            <i18n-t
              keypath="legal.links.version"
              scope="global"
              tag="span"
            >
              <template #v>
                <span class="font-num text-[13px] font-normal tracking-[.02em]">{{ version }}</span>
              </template>
            </i18n-t><NewChip v-if="unseen" />
          </template>
          <template v-else>
            {{ item.text }}
          </template>
        </NuxtLink>
      </span>
      <!-- Feedback (#1144): the fourth entry, after its own separator, opens the dialog over the page (`useFeedback`) instead of a page. Signed out
           too (#1145), so a visitor can say that the sign-in doesn't work. -->
      <span class="inline-flex items-center gap-2 whitespace-nowrap">
        <span
          aria-hidden="true"
          class="size-[9px] flex-none rounded-[2px] border-2 border-line bg-pop"
        />
        <button
          type="button"
          :role="page ? undefined : 'menuitem'"
          :class="[LINK, page ? 'text-[14px]' : 'text-[13px]']"
          @click="showFeedback"
        >
          {{ t('feedback.title') }}
        </button>
      </span>
    </component>
    <!-- Room for the dock and for the reason bubble above its disabled primary (#166), or for the stepper's pill (16 px
         from the window's bottom, 72 px high) and a blocked reason of up to three lines above it (#701). -->
    <span
      v-if="page && (pilled || docked || raised > 0)"
      aria-hidden="true"
      class="flex-none"
      :class="pilled ? 'h-40' : 'h-32'"
    />
  </component>
</template>
