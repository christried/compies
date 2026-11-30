<script setup lang="ts">
import { Download, Moon, Share2, Sun } from '@lucide/vue'
import type { Component } from 'vue'
import { shareFileName, shareImageCopy } from '~/utils/event/share-image'
import { renderedAppearance, shownLook } from '~/utils/shell/appearance'
import type { EventView } from '~~/shared/event'
import { isFfa } from '~~/shared/settings'
import { shareImageModel, sharePlayers, type ShareFormat, type ShareLook } from '~~/shared/share-image'

// „Bild teilen“ (#313, spec #308, 02-components § ShareDialog): the Share image of a finished Event as the sheet's preview, in the format the
// Member picks, with its download and, where the browser can share files, „Teilen“. The preview is the route's real PNG (useShareImage); the
// alt text is the model's, the same function the server draws from. No link and no clipboard: the picture goes where the Member sends it.
// „Darstellung“ (#686, 26-ergebnis-bild-dunkel.md) picks the light or the dark version. It starts at every opening from what the device
// shows then (the Member's Appearance, System as the device asks) and is stored nowhere; the format stays as it was, as before.
const props = defineProps<{
  open: boolean
  view: EventView
}>()

const emit = defineEmits<{ close: [] }>()

const { t } = useI18n()
const { toast } = useToast()
const statusId = useId()

const format = ref<ShareFormat>('wide')
const options = computed<{ value: ShareFormat, label: string }[]>(() => [
  { value: 'wide', label: t('share.landscape') },
  { value: 'square', label: t('share.square') },
])
const user = useAuthUser()
/** The look the device shows now: Hell and Dunkel as they are, System as the device asks. */
function deviceLook(): ShareLook {
  return shownLook(renderedAppearance({ user: user.value }), import.meta.client && window.matchMedia('(prefers-color-scheme: dark)').matches)
}
// Set before the picture's watcher runs (it is made first), so an opening asks for the device's version and never the one chosen before.
const look = ref<ShareLook>(deviceLook())
watch(() => props.open, (isOpen) => {
  if (isOpen) look.value = deviceLook()
})
const looks = computed<{ value: ShareLook, label: string, icon: Component }[]>(() => [
  { value: 'light', label: t('share.light'), icon: Sun },
  { value: 'dark', label: t('share.dark'), icon: Moon },
])
const image = useShareImage(() => props.view.event.slug, format, look, toRef(props, 'open'))

const ready = computed(() => image.status.value === 'ready' && image.url.value !== null)
const fileName = computed(() => shareFileName(props.view.event.slug, format.value, look.value))
// In free-for-all the model names each Party by its Player, as the server's source does (#1058).
const source = computed(() => {
  const settings = props.view.settings
  return isFfa(settings) ? { ...props.view, players: sharePlayers(props.view.members, settings.teamCount) } : props.view
})
const alt = computed(() => shareImageModel(source.value, format.value, shareImageCopy(t))?.alt ?? '')
/** The preview keeps the picture's shape before it loads, so nothing jumps. */
const aspect = computed(() => (format.value === 'wide' ? '1200 / 630' : '1 / 1'))

// Web Share with a file: asked after mount, so the server renders no button the browser then removes.
const canShare = ref(false)
onMounted(() => {
  canShare.value = typeof navigator.canShare === 'function' && navigator.canShare({ files: [new File([], 'x.png', { type: 'image/png' })] })
})

/** The download: NuxtLink refuses a blob address as an href, so a link made for the click does it. */
function save() {
  const link = document.createElement('a')
  link.href = image.url.value!
  link.download = fileName.value
  link.click()
}

/** Hands the already loaded file to the share sheet inside the click: iOS Safari refuses a share that waits on a fetch. */
async function share() {
  const blob = image.blob.value
  if (!blob) return
  try {
    await navigator.share({ files: [new File([blob], fileName.value, { type: 'image/png' })] })
  }
  catch (error) {
    // Dismissing the share sheet is not a failure.
    if (error instanceof DOMException && error.name === 'AbortError') return
    toast({ tone: 'error', text: t('share.shareFailed') })
  }
}
</script>

<template>
  <AppSheet
    :open="open"
    :title="t('share.title')"
    @close="emit('close')"
  >
    <!-- The two choices: one row from md (wrapping when the sheet is narrower than both), each as wide as its words; stacked and full
         width below. 44 high, 16 px at the sides (26-ergebnis-bild-dunkel.md). -->
    <div class="flex flex-col gap-2.5 md:flex-row md:flex-wrap md:items-start">
      <SegmentedControl
        v-model="format"
        :options="options"
        :label="t('share.format')"
        class="max-md:max-w-none md:flex [&>button]:px-4"
      />
      <SegmentedControl
        v-model="look"
        :options="looks"
        :label="t('share.appearance')"
        class="max-md:max-w-none md:flex [&>button]:px-4"
      />
    </div>

    <div
      class="relative w-full overflow-hidden rounded-xl border-(length:--cp-bw) border-line bg-paper-2"
      :style="{ aspectRatio: aspect }"
      :aria-busy="image.status.value === 'loading'"
    >
      <img
        v-if="ready"
        :src="image.url.value!"
        :alt="alt"
        class="block size-full"
      >
      <div
        v-else-if="image.status.value === 'error'"
        class="absolute inset-0 grid place-items-center p-3"
      >
        <NoticeBanner tone="critical">
          {{ t('share.error') }}
          <template #action>
            <AppButton
              variant="secondary"
              @click="image.retry"
            >
              {{ t('common.retry') }}
            </AppButton>
          </template>
        </NoticeBanner>
      </div>
      <p
        v-else
        class="absolute inset-0 m-0 grid animate-pulse place-items-center text-small font-bold text-ink-2"
      >
        {{ t('share.loading') }}
      </p>
    </div>

    <div class="flex flex-wrap gap-2.5">
      <!-- Disabled with its reason (the preview's status), until the picture is there. -->
      <AppButton
        size="card"
        :aria-disabled="ready ? undefined : 'true'"
        :aria-describedby="ready ? undefined : statusId"
        @click="ready && save()"
      >
        <AppIcon
          :icon="Download"
          :size="18"
        />
        {{ t('share.download') }}
      </AppButton>
      <AppButton
        v-if="canShare"
        variant="secondary"
        size="card"
        :aria-disabled="ready ? undefined : 'true'"
        :aria-describedby="ready ? undefined : statusId"
        @click="ready && share()"
      >
        <AppIcon
          :icon="Share2"
          :size="18"
        />
        {{ t('share.native') }}
      </AppButton>
    </div>
    <p
      :id="statusId"
      class="sr-only"
    >
      {{ image.status.value === 'error' ? t('share.error') : t('share.loading') }}
    </p>
  </AppSheet>
</template>
