<script setup lang="ts">
import { SkipForward, Volume2, X } from '@lucide/vue'
import { MD_QUERY } from '~/composables/common/useMediaQuery'
import { YOUTUBE_HOST, YOUTUBE_PAUSED, YOUTUBE_PLAYING, loadYouTubeApi, type YouTubeApi, type YouTubePlayer } from '~/utils/common/youtube'
import { clipPosition } from '~~/shared/clip'
import { clipRunning, clipStarted } from '~~/shared/draw-timeline'
import type { ClipView } from '~~/shared/stage'
import type { EmoteId } from '~~/shared/emote'

// The synced clip (#230, 04-motion § Clip overlay and § Synchronised moments, 02-components § ClipPlayer): the game's YouTube excerpt
// over the stage, playing the same second on every device. The Event read carries the clip from the draw's stop on; the overlay opens
// at `startAt` by the server clock (a spin's 1.5 s after the stop, #959) and closes by itself at `endsAt` without waiting for a refetch. A late joiner lands on the right second
// (`clipPosition`), and when the player has drifted by more than a second after 3 s of playback it seeks once. A game without
// a video shows its card for the clip's length. The player takes no input (#509): its container is `inert` and `pointer-events-none`,
// and nothing is placed over it, because YouTube forbids covering an embedded player; a player that pauses anyway (headset button, the
// system) is resumed at the synced second. Ton, the Volume and close are this device's alone; the Host's „Clip überspringen“ is the
// only thing sent (the page POSTs it, the server stores it, and every client's refetch ends the clip).
// Sound: a desktop starts with sound unless the User's own setting is off; a phone starts muted. When the browser blocks the
// unmuted start (the player says so, or is not PLAYING after a second) the clip plays muted and „Ton aktivieren“ asks for the
// tap that unlocks sound. The mounted overlay is keyed by the draw, and so is the page's closed state:
// the next draw's clip shows again after a close, and „Zum Video“ opens this one again while it runs (#956), with the sound this device chose.
// Under an Emote or the own Party's Veto seal the page's duck lowers the player's volume and brings it back (#670, useClipDuck): it sets the volume only and never mutes or unmutes.
// The bar carries the four Emote buttons (#1034, 21-spieleabend § ClipOverlay), with the card of a game without a video too: the page's `send`, the page's one wait shared with the
// Game board's bar. They sit between the sound button and the Host's controls, in the bar and never in the Veto bar. The section is the container `clip`: below 560 px of its
// width the row gives way to the Smile button, and the Host's „Clip überspringen“ takes a second row of its own (the bar 52 px taller, `--clip-bar-h` 126 instead of 74).
const props = defineProps<{
  clip: ClipView
  /** The server's time in epoch ms (useServerClock). */
  serverNow: () => number
  isHost: boolean
  /** A Veto bar shows beside the Clip: it is the right column when the phone is held sideways (#584, #550). */
  vetoBarShown: boolean
  /** The Host's skip for everyone; resolves to whether the server took it. */
  skip: () => Promise<boolean>
  /** This device closed this draw's Clip (#956): the page keeps it, keyed by the draw, so „Zum Video“ can open it again. */
  closed: boolean
  /** The Emote buttons show in the bar (#1034): not on a finished Event. */
  emotes?: boolean
}>()

/** How long the player may take to start with sound before the clip plays muted instead. */
const AUTOPLAY_WAIT_MS = 1000
/** After this much playback the position is checked against the server's, once (04-motion § Synchronised moments). */
const DRIFT_CHECK_MS = 3000
const DRIFT_LIMIT_S = 1
/** The progress bar and the end of the clip follow the server clock at this pace; also the bar's transition length: one tick eases into the next. */
const TICK_MS = 250
/** At most one resume per this long: a player that pauses again at once is asked again after it, never in a tight loop (#509). */
const RESUME_GAP_MS = 1000
/** No resume in the last second before `endsAt`: the video stops by itself at its end second, and a resume there would only start it to stop it again. */
const END_MARGIN_MS = 1000

const { t } = useI18n()
const sound = useSound()
const duck = useClipDuck()
const gestured = useSoundGesture()
const wide = useMediaQuery(MD_QUERY)
const stage = useTemplateRef<HTMLElement>('stage')

const videoId = computed(() => props.clip.game.youtubeId)
const startAt = Date.parse(props.clip.startAt)
const endsAt = Date.parse(props.clip.endsAt)
/** The video's last second of the clip. */
const endSecond = props.clip.game.clipStart + props.clip.game.clipLength

// The server's time of this tick; null before the page has mounted, so the progress bar renders the same on the server and on a
// hard load's first client render (review 0.7, F11). The read carries a clip from the draw's stop until its end, so it has not ended
// before mount; a spin's starts 1.5 s after the stop (#959), and the overlay shows nothing before `startAt`. Before mount (null) the
// server render and the hydration count it as running, so the server's HTML keeps the Clip and its backdrop on a hard load (#699); an
// overlay mounted later (the read at the stop) asks the server clock at once, so neither it nor the backdrop flashes before the start.
// The ticker (#257) runs every TICK_MS and not every frame: the bar eases over 250 ms in CSS, so a write per frame would fight the
// transition. Before the start it sleeps until the start instant, so every device opens the Clip at that moment (#959). The clip is
// not a countdown, and it ends at `endsAt` from the ticker without waiting for a refetch.
const now = useServerTicker(() => props.serverNow(), { until: () => endsAt, every: at => (clipStarted({ startAt }, at) ? TICK_MS : startAt - at) })
const hydrating = import.meta.server || useNuxtApp().isHydrating
const running = computed(() => (now.value === null ? hydrating || clipRunning({ startAt, endsAt }, props.serverNow()) : clipRunning({ startAt, endsAt }, now.value)))
const open = computed(() => running.value && !props.closed)
/** The player could not be made or cannot play the video: the game's card stands in for it. */
const playerFailed = ref(false)
const showsPlayer = computed(() => videoId.value !== null && !playerFailed.value)

const muted = ref(true)
/** The sound is muted by the device or the browser, not by a choice: „Ton aktivieren“ is offered. */
const soundBlocked = ref(false)
/** „Ton aktivieren“ is offered only with a player: a game without a video (or a failed player) has no sound to unlock (F22). */
const offersSound = computed(() => soundBlocked.value && showsPlayer.value)
/** How far the clip has run, 0 to 1, for the bar. */
const progress = computed(() => (now.value === null ? 0 : Math.min(1, Math.max(0, (now.value - startAt) / (endsAt - startAt)))))

let player: YouTubePlayer | null = null
let started = false
let driftTimer: ReturnType<typeof setTimeout> | undefined
let autoplayTimer: ReturnType<typeof setTimeout> | undefined
let resumeTimer: ReturnType<typeof setTimeout> | undefined
/** Server ms of the last resume. */
let resumedAt = Number.NEGATIVE_INFINITY
/** `PlayerState.PAUSED`, set in createPlayer from the API. */
let pausedState = YOUTUBE_PAUSED
/** Lets the page's duck go of this player's volume (#670). */
let detachDuck: () => void = () => {}

/** The second of the video that every device is at now; the start second when this device's estimate is a hair early. */
const secondNow = () => clipPosition(props.clip, props.serverNow()) ?? props.clip.game.clipStart

function load(second: number) {
  player?.loadVideoById({ videoId: videoId.value!, startSeconds: second, endSeconds: endSecond })
}

/** The unmuted start did not happen: play muted at the right second and ask for the tap. */
function fallBackToMuted() {
  if (!player || started) return
  clearTimeout(autoplayTimer)
  muted.value = true
  soundBlocked.value = true
  player.mute()
  load(secondNow())
}

function onPlaying() {
  if (started) return
  started = true
  clearTimeout(autoplayTimer)
  driftTimer = setTimeout(() => {
    const expected = clipPosition(props.clip, props.serverNow())
    if (player && expected !== null && Math.abs(player.getCurrentTime() - expected) > DRIFT_LIMIT_S) player.seekTo(expected, true)
  }, DRIFT_CHECK_MS)
}

/** The player paused although nobody could ask it to (#509): play on at the second everybody else is at. */
function resumeIfPaused() {
  clearTimeout(resumeTimer)
  // Only a clip that has played before (the unmuted-start fallback owns the start), is open, and is not about to end.
  if (!player || !started || !open.value) return
  const at = props.serverNow()
  if (endsAt - at <= END_MARGIN_MS) return
  const wait = resumedAt + RESUME_GAP_MS - at
  if (wait > 0) {
    // Paused again within the gap: look again when it is over, and resume only if it is still paused.
    resumeTimer = setTimeout(() => {
      if (player?.getPlayerState() === pausedState) resumeIfPaused()
    }, wait)
    return
  }
  resumedAt = at
  // Play first: a seek on a paused player keeps it paused. A null position is a hair before the start.
  player.playVideo()
  player.seekTo(clipPosition(props.clip, at) ?? props.clip.game.clipStart, true)
}

async function createPlayer() {
  let api: YouTubeApi
  try {
    api = await loadYouTubeApi()
  }
  catch {
    playerFailed.value = true
    return
  }
  // The clip may have closed, or the overlay gone, while the script loaded.
  if (!stage.value || !open.value || player) return
  pausedState = api.PlayerState?.PAUSED ?? YOUTUBE_PAUSED
  const host = document.createElement('div')
  stage.value.replaceChildren(host)
  player = new api.Player(host, {
    videoId: videoId.value!,
    host: YOUTUBE_HOST,
    playerVars: { controls: 0, disablekb: 1, fs: 0, rel: 0, playsinline: 1 },
    events: {
      onReady: () => {
        if (muted.value) player?.mute()
        else player?.unMute()
        // The Clip's volume is the duck's (#670): a lowered one when a cue sounds, the normal one at rest, set whether or not the player is muted.
        detachDuck = duck.attach(volume => player?.setVolume(volume))
        load(secondNow())
        // A browser that blocks the unmuted start may say nothing: not PLAYING in time is the same answer.
        if (!muted.value) autoplayTimer = setTimeout(fallBackToMuted, AUTOPLAY_WAIT_MS)
      },
      onStateChange: (change) => {
        if (change.data === (api.PlayerState?.PLAYING ?? YOUTUBE_PLAYING)) onPlaying()
        else if (change.data === pausedState) resumeIfPaused()
      },
      onAutoplayBlocked: fallBackToMuted,
      onError: () => {
        playerFailed.value = true
      },
    },
  })
}

function destroyPlayer() {
  clearTimeout(driftTimer)
  clearTimeout(autoplayTimer)
  clearTimeout(resumeTimer)
  detachDuck()
  detachDuck = () => {}
  player?.destroy()
  player = null
  // A Clip opened again (#956) starts like a new one: its own first PLAYING, its own drift check. `muted` stays: the sound this device chose.
  started = false
}

/** „Ton aktivieren“: the tap the browser needs before it plays sound. */
function enableSound() {
  muted.value = false
  soundBlocked.value = false
  player?.unMute()
}

// Ton is the Clip's switch too (#1110): the Sound panel in the bar turns it off and on, and the open Clip follows. Sync, so it runs inside the tap, before `unMute` can lose it.
watch(sound.enabled, (on) => {
  if (on) return enableSound()
  muted.value = true
  soundBlocked.value = false
  player?.mute()
}, { flush: 'sync' })

// The page's first gesture (#533) is the tap a phone's open Clip waited for. Sync, so it runs inside the gesture, before `unMute` can lose it.
// A desktop's blocked Clip keeps its own button only (`wide === false`).
watch(gestured, (now) => {
  if (now && wide.value === false && offersSound.value) enableSound()
}, { flush: 'sync' })

/** Closes this device's clip: the page keeps that it did, keyed by the draw (#956). Nothing is sent: the other devices play on. */
function closeForMe() {
  emit('close')
}

// A Clip that opens after mount (#959: a spin's starts 1.5 s after the stop, and the read carries it from the stop) makes its player
// when it opens; `post`, so the stage element is in the DOM by then.
watch(open, (isOpen) => {
  if (!isOpen) destroyPlayer()
  else if (videoId.value) void createPlayer()
}, { flush: 'post' })

// The page's backdrop (#587) shows exactly while `open` is true: the Clip is neither closed on this device nor ended. A game without a
// video and a failed player count as open. The page adds that the read still carries the Clip, which ends the backdrop at the Host's skip.
const emit = defineEmits<{ shown: [shown: boolean], close: [], reopenable: [reopenable: boolean], emote: [emote: EmoteId] }>()
watch(open, value => emit('shown', value), { immediate: true })
// „Zum Video“ (#956) is offered while the Clip runs (from its start to its end) and this device closed it; the page adds that the read
// still carries the Clip, which ends the offer at the Host's skip. Before mount (null) nothing is offered.
const reopenable = computed(() => props.closed && now.value !== null && clipRunning({ startAt, endsAt }, now.value))
watch(reopenable, value => emit('reopenable', value), { immediate: true })

onMounted(() => {
  // A desktop plays with sound unless the User turned sound off; a phone starts muted and offers the tap (the phone's browser
  // would block the unmuted start anyway).
  // After the page's first gesture (#533) a phone tries the unmuted start too; a browser that still refuses falls back below.
  muted.value = !((wide.value === true || gestured.value) && sound.enabled.value)
  soundBlocked.value = muted.value && sound.enabled.value
  if (open.value && videoId.value) void createPlayer()
})

onBeforeUnmount(() => {
  destroyPlayer()
})
</script>

<template>
  <Transition
    enter-active-class="animate-clip-in"
    leave-active-class="transition-opacity dur-base ease-in"
    leave-to-class="opacity-0"
  >
    <!-- `data-tour` (#1097): the demo's chapter points at the Clip; it is fixed, so `data-tour-edge`: the Tour does not scroll to it. -->
    <section
      v-if="open"
      data-tour="clip"
      data-tour-edge="clip"
      :aria-label="t('clip.label', { name: clip.game.name })"
      class="@container/clip fixed inset-x-0 top-(--clip-top) layer-clip mx-auto flex max-h-[calc(100dvh-var(--clip-top)-10px)] w-[min(720px,calc(100%-1.75rem))] flex-col overflow-x-hidden overflow-y-auto rounded-lg border-(length:--cp-bw) border-edge bg-surface shadow-card [--clip-bar-h:74px] [--clip-top:calc(var(--cp-header-h)_+_var(--cp-bw)_+_10px)] [--clip-video-h:calc(100dvh-var(--clip-top)-var(--clip-bar-h)-2*var(--cp-bw)-10px)]"
      :class="vetoBarShown && 'sideways:inset-x-auto sideways:left-2.5 sideways:mx-0 sideways:w-[calc(100%-30px-var(--cp-veto-side-w))]'"
    >
      <!-- Phone held sideways (#549): the video is as wide as the height left under the header allows, 16:9 kept and never lower than
           YouTube's 200 px, so the bar below it stays on screen. --clip-bar-h is that bar: the 10 px progress line and a row of
           44 px buttons with py-2.5. What does not fit scrolls inside the section. The sides of the narrower box are its own colour, the edge's ink, which is
           dark in both looks (`ink` is cream in Dunkel): what shows until the player paints.
           Without a video (#555) there is no 16:9 box and no cap: the card is taller than that box on a phone, so the box takes the
           card's height with its padding, and a viewport too low for it scrolls the section as above. -->
      <!-- The Host's bar below 560 px has two rows (#1034): the video's height is worked out again here, where the container query can reach. -->
      <div
        class="shrink-0"
        :class="[showsPlayer ? 'bg-edge' : 'bg-paper-2', isHost && '@max-[560px]/clip:[--clip-bar-h:126px] @max-[560px]/clip:[--clip-video-h:calc(100dvh-var(--clip-top)-var(--clip-bar-h)-2*var(--cp-bw)-10px)]']"
      >
        <div
          :class="showsPlayer
            ? 'relative mx-auto aspect-video w-[min(100%,max(calc(200px*16/9),calc(var(--clip-video-h)*16/9)))] bg-edge'
            : 'grid place-items-center bg-paper-2 p-4'"
        >
          <div
            v-if="showsPlayer"
            ref="stage"
            data-emote-player
            inert
            role="group"
            :aria-label="t('gameEdit.playerLabel')"
            class="pointer-events-none size-full [&_iframe]:size-full"
          />
          <GameCard
            v-else
            :game="clip.game"
            class="w-full max-w-[420px]"
          />
        </div>
      </div>
      <div
        role="progressbar"
        :aria-label="t('clip.label', { name: clip.game.name })"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-valuenow="Math.round(progress * 100)"
        class="h-2.5 shrink-0 border-y-2 border-edge bg-surface"
      >
        <span
          class="block h-full bg-hot transition-[width] ease-linear"
          :style="{ width: `${progress * 100}%`, transitionDuration: `${TICK_MS}ms` }"
        />
      </div>
      <div class="flex shrink-0 flex-wrap items-center gap-2 px-3 py-2.5">
        <AppButton
          v-if="offersSound"
          variant="primary"
          size="md"
          @click="enableSound"
        >
          <AppIcon
            :icon="Volume2"
            :size="16"
          />
          <span class="sideways:sr-only">{{ t('sound.enable') }}</span>
        </AppButton>
        <!-- The header's button with its panel (#1110): Ton and the three levels, the same state. -->
        <SoundButton
          v-else-if="showsPlayer"
          placement="clip"
        />
        <template v-if="emotes">
          <span
            v-if="offersSound || showsPlayer"
            aria-hidden="true"
            class="h-7 w-0.5 flex-none bg-line-soft"
          />
          <EmoteBar
            placement="clip"
            @send="emit('emote', $event)"
          />
        </template>
        <span class="flex-1" />
        <span
          v-if="isHost"
          class="inline-flex items-baseline gap-1.5 text-small font-bold whitespace-nowrap text-ink-2"
        >
          <span
            class="size-2 flex-none rounded-full bg-hot animate-live"
            aria-hidden="true"
          />
          <span class="sideways:sr-only">{{ t('clip.live') }}</span>
        </span>
        <!-- Below 560 px the last row, full width; it stays before „Für mich schließen“ for Tab. -->
        <AppButton
          v-if="isHost"
          variant="secondary"
          size="md"
          class="@max-[560px]/clip:order-last @max-[560px]/clip:basis-full @max-[560px]/clip:justify-center"
          @click="() => skip()"
        >
          <AppIcon
            :icon="SkipForward"
            :size="16"
          />
          {{ t('dock.skipClip') }}
        </AppButton>
        <IconButton
          :icon="X"
          :label="t('clip.closeForMe')"
          @click="closeForMe"
        />
      </div>
      <p
        v-if="offersSound && wide"
        class="m-0 px-3 pb-2.5 text-small text-pretty text-ink-2"
      >
        {{ t('sound.blocked') }}
      </p>
    </section>
  </Transition>
</template>
