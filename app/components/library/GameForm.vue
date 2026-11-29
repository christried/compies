<script setup lang="ts">
import { ChevronRight } from '@lucide/vue'
import { FINE_POINTER_QUERY } from '~/composables/common/useMediaQuery'
import { apiErrorKey } from '~/utils/common/api-error'
import { editClipField, openClipFields, type ClipField } from '~/utils/library/clip-fields'
import type { PriceDraft } from '~/utils/library/price'
import { isApplePlatform } from '~/utils/common/platform'
import {
  CLIP_LENGTH_DEFAULT, CLIP_LENGTH_MAX, GAME_NAME_MAX, GAME_NOTES_MAX, STORE_URL_MAX, SUITABILITIES, clipTime, gameNameProblem,
  gameNotesProblem, parseGameInput, parsePlayerCount, sameNameGame, type GameTag,
  type GameView, type Suitability,
} from '~~/shared/game'
import type { NotesDoc } from '~~/shared/notes-doc'
import { parseYouTubeId } from '~~/shared/youtube'

// Create or edit a game (screen 24, `?s=edit`, #141, #142, #171): name, YouTube link, start and length, with a live
// preview that plays the clip as a Session will, and the recommended player count and „Passt zu“ (the
// Suitabilities), and the Tags (#335), and the notes (#223), and the Price (#337: the amount, the source, the day it was checked, in `PriceField`, #361). An empty link is fine (a game without a clip); a link that is no YouTube link, or that the
// player cannot play, is „YouTube-Link kaputt“ and blocks saving. With `game` the form edits that game (PATCH).
// The rules come from shared/game.ts, the same ones the server applies, so the form refuses what the server
// refuses (#171). No page chrome, so a sheet can hold it (#146); the two columns follow the width of the
// form itself, not the viewport.
const props = defineProps<{
  /** The game to edit (#142); without it the form creates one. */
  game?: GameView
  /** „Speichern und noch eins“ (#456) is shown. The create page passes it; edit and the stepper's sheet do not. */
  saveAndNext?: boolean
  /** The name takes the focus on mount (#456): the page passes it for the fresh form after „noch eins“. */
  focusName?: boolean
  /**
   * The host handles `useExisting` (#689): the duplicate hint then offers „Das nehmen“. Without it the button would be dead,
   * so a host that has not wired the emit leaves it off.
   */
  offerExisting?: boolean
}>()

const emit = defineEmits<{ saved: [game: GameView], savedAndNext: [game: GameView], useExisting: [game: GameView] }>()

const { t } = useI18n()
const { toast } = useToast()
// The Tags in use are the Tag field's suggestions (#335), from `/api/games/tags` (#365), not from the library.
const { tagsInUse } = useTagsInUse()
// The Host's own games, Archived ones too, for the duplicate hint (#689). Null before the library has answered, and after a failed read: no hint then.
const { games: library } = useGameLibrary()

/** The cropped WebP waiting to be uploaded after the game is saved (#143). */
const image = ref<Blob | null>(null)
const imageField = useTemplateRef('imageField')
const uploadingImage = ref(false)

const name = ref(props.game?.name ?? '')
const link = ref(props.game?.youtubeId ? `https://youtu.be/${props.game.youtubeId}` : '')
// Start, Ende and Länge (#508): the two edited last hold, the third follows. Ende is never stored or sent.
const clip = ref(openClipFields(props.game))
function editClip(field: ClipField, text: string) {
  clip.value = editClipField(clip.value, field, text)
}
const playersFromText = ref(props.game?.playersMin == null ? '' : String(props.game.playersMin))
const playersToText = ref(props.game?.playersMax == null ? '' : String(props.game.playersMax))
const suitabilities = ref<Suitability[]>([...(props.game?.suitabilities ?? [])])
const tags = ref<GameTag[]>([...(props.game?.tags ?? [])])
const tagInput = useTemplateRef('tagInput')
const nameField = useTemplateRef('nameField')
// The notes are the document the editor holds (#454, ADR 0019): it starts from the game's stored document and never emits on mount, so a form opened and saved
// untouched sends the document as it is stored. `notesOver` is the editor's own report of a note over the limit that it could not hand over (a paste too big for the parser).
const notes = ref<NotesDoc | null>(props.game?.notes ?? null)
const notesOver = ref(false)
// The Price (#337, #361): the Price the field writes as the User types, and the one blocker the field reports.
const price = ref<PriceDraft>(props.game?.price ? { cents: props.game.price.cents, source: props.game.price.source } : null)
const priceError = ref<string | null>(null)
// The Store link as typed (#1025): it sits in the fieldset „Preis“ with a line of its own, and its problem is a blocker of its own.
const storeUrl = ref(props.game?.storeUrl ?? '')
const storeUrlError = ref<string | null>(null)
// „A save was tried“ (#797): the fields show their messages red after it, through the shared flag; the reason beside the button too.
const { attempted, attempt } = provideFormAttempt()
const saving = ref(false)
const failure = ref<string | null>(null)
/** What the player reported about the current link. */
const duration = ref<number | null>(null)
const playerFailed = ref(false)
// The hint for Strg + Enter (#465): shown with a fine pointer only (`null` until the browser has answered, so the server render has none),
// in the words of the platform's key.
const finePointer = useMediaQuery(FINE_POINTER_QUERY)
const shortcutHint = t(isApplePlatform(typeof navigator === 'undefined' ? '' : navigator.userAgent) ? 'gameEdit.saveShortcutApple' : 'gameEdit.saveShortcut')

// The name rule is the shared one (gameNameProblem); the form only words it.
const nameProblem = computed(() => gameNameProblem(name.value))
const nameError = computed(() => {
  if (nameProblem.value === 'empty') return t('gameEdit.nameRequired')
  if (nameProblem.value === 'too_long') return t('error.nameTooLong', { max: GAME_NAME_MAX })
  return undefined
})

// The game the typed name collides with (#689): a hint, never an error. It never blocks a save, and the game being renamed is left out.
const duplicate = computed(() => sameNameGame(name.value, library.value ?? [], props.game?.id))

const hasLink = computed(() => link.value.trim() !== '')
const youtubeId = computed(() => (hasLink.value ? parseYouTubeId(link.value) : null))
const linkError = computed(() => {
  if (hasLink.value && !youtubeId.value) return t('gameEdit.badLink')
  if (playerFailed.value) return t('gameEdit.linkBroken')
  return undefined
})
// Only the found-video note is help; the link has no hint of its own (#176). An error replaces the help.
const linkHelp = computed(() => (duration.value && !linkError.value
  ? t('gameEdit.linkFound', { duration: clipTime(duration.value) })
  : undefined))

// A new link starts over: what the player said about the last one no longer counts.
watch(link, () => {
  duration.value = null
  playerFailed.value = false
})

const start = computed(() => clip.value.start.seconds)
const length = computed(() => clip.value.length.seconds)
// The error sits on the field that followed (#508); a held field the Host typed wrong shows its own.
const startError = computed(() => {
  const { error } = clip.value.start
  if (error === 'start_before_zero') return t('gameEdit.startBeforeZero')
  return error ? t('gameEdit.startInvalid') : undefined
})
const endError = computed(() => (clip.value.end.error ? t('gameEdit.startInvalid') : undefined))
const lengthError = computed(() => {
  const { error } = clip.value.length
  if (error === 'end_before_start') return t('gameEdit.endBeforeStart')
  return error ? t('gameEdit.lengthInvalid') : undefined
})

// The player count: both bounds optional; an empty field is open, anything that is no whole number from 1 to 99,
// or a minimum above the maximum, is invalid (#142). The server checks the same rule.
const fromInvalid = computed(() => playersFromText.value.trim() !== '' && parsePlayerCount(playersFromText.value) === null)
const toInvalid = computed(() => playersToText.value.trim() !== '' && parsePlayerCount(playersToText.value) === null)
const rangeInverted = computed(() => {
  const min = parsePlayerCount(playersFromText.value)
  const max = parsePlayerCount(playersToText.value)
  return min !== null && max !== null && min > max
})
const fromError = computed(() => (fromInvalid.value ? t('error.playersInvalid') : undefined))
const toError = computed(() => (toInvalid.value || rangeInverted.value ? t('error.playersInvalid') : undefined))

// Game notes (#223): the shared rule says when they are too long. The editor shows its own error at once (it only arises from typing or a paste); the CTA says why it is blocked.
const notesBlocked = computed(() => notesOver.value || gameNotesProblem(notes.value) === 'too_long')

/**
 * Why the CTA is blocked, in the words of the field that is wrong, or null when no field is. `immediate` says the reason shows
 * beside the button at once; every other reason waits for a try (#797). The reason carries that itself (#825), never its text.
 */
const blockerReason = computed<{ text: string, immediate: boolean } | null>(() => {
  const later = (text: string) => ({ text, immediate: false })
  if (nameProblem.value === 'empty') return later(t('gameEdit.nameRequired'))
  if (nameProblem.value === 'too_long') return later(t('error.nameTooLong', { max: GAME_NAME_MAX }))
  if (linkError.value) return later(t('gameEdit.linkRequired'))
  if (fromError.value || toError.value) return later(t('error.playersInvalid'))
  if (notesBlocked.value) return { text: t('notesEditor.saveBlocked'), immediate: true }
  if (priceError.value) return later(priceError.value)
  if (storeUrlError.value) return later(storeUrlError.value)
  const clip = startError.value ?? endError.value ?? lengthError.value
  return clip ? later(clip) : null
})
const blocker = computed(() => blockerReason.value?.text ?? null)

/** A player count field as the shared rules read it: its number, nothing, or the text itself when that is no count, so the rules refuse it too. */
function countOf(text: string): number | string | null {
  if (text.trim() === '') return null
  return parsePlayerCount(text) ?? text
}

/** The body the form sends, as the shared rules read it (#171). A field the User left invalid stays as its text, so the rules refuse it. */
const draft = computed(() => ({
  name: name.value.trim(),
  youtubeUrl: link.value.trim(),
  clipStart: clip.value.start.seconds ?? clip.value.start.text,
  clipLength: clip.value.length.seconds ?? clip.value.length.text,
  playersMin: countOf(playersFromText.value),
  playersMax: countOf(playersToText.value),
  suitabilities: SUITABILITIES.filter(suitability => suitabilities.value.includes(suitability)),
  // The labels: the server normalises them again and takes over the spelling in use (#335).
  tags: tags.value.map(tag => tag.label),
  // The editor's document (#454); the shared rules rebuild it and refuse it when it is too long.
  notes: notes.value,
  // null when neither the amount nor the source is set; the field keeps the shape the shared rules read (#337, #361).
  price: price.value,
  // The text as typed, trimmed: empty is none, and the shared rule writes an address as the URL parser does (#1025).
  storeUrl: storeUrl.value.trim(),
}))

/**
 * The reason beside the button shows after a try (#797): until then the disabled button says enough. The notes reason is the
 * exception: a note over the limit only arises from the User's own typing or paste, so it is touched already and shows at once.
 */
const blockerShown = computed(() => blockerReason.value !== null && (attempted.value || blockerReason.value.immediate))

/** The form is blocked exactly when a field says why, or the shared rules refuse the body, or the player reported the link broken (#171). */
const blocked = computed(() => blocker.value !== null || !parseGameInput(draft.value).ok)

function toggleSuitability(suitability: Suitability) {
  // Kept in SUITABILITIES order, like the server stores them.
  suitabilities.value = SUITABILITIES.filter(option => (option === suitability ? !suitabilities.value.includes(option) : suitabilities.value.includes(option)))
}

/**
 * Sends the cropped image once the game exists (#143). A failed upload does not undo the game: it is saved, the
 * Host sees why the image is missing and can add it later.
 */
async function uploadImage(game: GameView): Promise<GameView> {
  if (!image.value) return game
  uploadingImage.value = true
  try {
    return await $fetch<GameView>(`/api/games/${game.id}/image`, {
      method: 'PUT',
      headers: { 'content-type': 'image/webp' },
      body: image.value,
    })
  }
  catch (error) {
    toast({ tone: 'error', text: t('gameEdit.imageUploadFailed', { reason: t(apiErrorKey(error)) }) })
    return game
  }
  finally {
    uploadingImage.value = false
  }
}

/**
 * Saves the game. `next` is „Speichern und noch eins“ (#456): it reports `savedAndNext`, every other save reports `saved`.
 * Strg + Enter (#465) goes through `save(false)` too.
 */
async function save(next: boolean) {
  attempt()
  // A Tag typed and not confirmed counts (#335); one that cannot be added blocks the save and shows why.
  if (tagInput.value && !tagInput.value.commit()) return
  if (blocked.value || saving.value) return
  saving.value = true
  failure.value = null
  const body = draft.value
  try {
    // The WebP of a crop still being made is waited for, so the upload matches the tile (#457).
    await imageField.value?.settle()
    // An image picked while editing is uploaded too, once the game has been saved (#143).
    const game = props.game
      ? await $fetch<GameView>(`/api/games/${props.game.id}`, { method: 'PATCH', body })
      : await $fetch<GameView>('/api/games', { method: 'POST', body })
    const saved = await uploadImage(game)
    if (next) emit('savedAndNext', saved)
    else emit('saved', saved)
  }
  catch (error) {
    // The one placeholder of the save's reasons: the Store link's limit (#1025).
    failure.value = t(apiErrorKey(error), { max: STORE_URL_MAX })
    // Only a failed save frees the form. After a success it stays locked until the page has left or the form is replaced:
    // the emit does not wait for the page, and a second save in that moment would create the game twice (#573).
    saving.value = false
  }
}

// After „Speichern und noch eins“ (#456) the page mounts a fresh form: the cursor goes to the name.
onMounted(() => {
  if (props.focusName) nameField.value?.focus()
})

// Strg + Enter, and ⌘ + Enter on a Mac, saves from any field (#465). The capture listener on the form runs before a field's own Enter
// (the Tag field adds its chip there) and before the browser's default (a line break in Notizen, an implicit submit). It calls
// `save(false)`, the path of „Spiel anlegen“: `save` itself saves nothing while the form is blocked or a save runs or has succeeded,
// and a held key is swallowed without saving.
function onShortcut(event: KeyboardEvent) {
  if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.isComposing) return
  event.preventDefault()
  event.stopPropagation()
  // A held key repeats about thirty times a second; it is swallowed like the first press and saves nothing (#573).
  if (event.repeat) return
  void save(false)
}
</script>

<template>
  <!-- eslint-disable-next-line vuejs-accessibility/no-static-element-interactions -- Strg + Enter saves from any field (#465) -->
  <form
    novalidate
    class="@container"
    @submit.prevent="save(false)"
    @keydown.capture="onShortcut"
  >
    <div
      v-if="finePointer === true"
      class="mb-2 flex justify-end"
    >
      <HintElement :text="shortcutHint" />
    </div>
    <div class="grid grid-cols-1 items-start gap-[18px] @[640px]:grid-cols-2">
      <div class="flex min-w-0 flex-col gap-3.5">
        <TextField
          ref="nameField"
          v-model="name"
          :label="t('gameEdit.name')"
          :error="nameError"
          :maxlength="GAME_NAME_MAX"
        />
        <!-- Polite, a warning tone and no red on the field (#689). An Archived match links to its page, where it can be restored; the link opens in a new tab so a draft in the Event setup is kept. -->
        <NoticeBanner
          v-if="duplicate"
          tone="warning"
        >
          {{ duplicate.archived ? t('gameEdit.duplicateArchived', { name: duplicate.name }) : t('gameEdit.duplicate', { name: duplicate.name }) }}
          <template
            v-if="duplicate.archived || offerExisting"
            #action
          >
            <AppButton
              v-if="duplicate.archived"
              :to="`/bibliothek/${duplicate.id}`"
              target="_blank"
              rel="noopener"
            >
              {{ t('gameEdit.openArchived') }}
            </AppButton>
            <AppButton
              v-else
              @click="emit('useExisting', duplicate)"
            >
              {{ t('gameEdit.useExisting') }}
            </AppButton>
          </template>
        </NoticeBanner>
        <GameImageField
          ref="imageField"
          v-model="image"
          :image-url="game?.imageUrl"
          :uploading="uploadingImage"
          :locked="saving"
        />
        <TextField
          v-model="link"
          :label="t('gameEdit.youtube')"
          :help="linkHelp"
          :error="linkError"
          :error-at-once="playerFailed"
          type="url"
          inputmode="url"
          autocomplete="off"
        />
        <!-- One line for the three fields (#797); the hints under Ende and Länge give way to it while it shows. -->
        <FieldGroup v-slot="{ error: clipError }">
          <div class="grid grid-cols-3 gap-2.5">
            <TextField
              class="min-w-0"
              :model-value="clip.start.text"
              :label="t('gameEdit.start')"
              :error="startError"
              autocomplete="off"
              @update:model-value="editClip('start', $event)"
            />
            <TextField
              class="min-w-0"
              :model-value="clip.end.text"
              :label="t('gameEdit.end')"
              :help="clipError ? undefined : t('gameEdit.endHelp')"
              :error="endError"
              autocomplete="off"
              @update:model-value="editClip('end', $event)"
            />
            <TextField
              class="min-w-0"
              :model-value="clip.length.text"
              :label="t('gameEdit.length')"
              :help="clipError ? undefined : t('gameEdit.lengthMax', { max: CLIP_LENGTH_MAX })"
              :error="lengthError"
              inputmode="numeric"
              autocomplete="off"
              @update:model-value="editClip('length', $event)"
            />
          </div>
        </FieldGroup>

        <fieldset class="m-0 flex min-w-0 flex-col gap-2.5 border-0 p-0">
          <legend class="mb-1.5 text-[14px] font-bold">
            {{ t('gameEdit.players') }}
          </legend>
          <FieldGroup>
            <div class="grid grid-cols-2 gap-2.5">
              <TextField
                v-model="playersFromText"
                :label="t('gameEdit.playersFrom')"
                :error="fromError"
                inputmode="numeric"
                autocomplete="off"
              />
              <TextField
                v-model="playersToText"
                :label="t('gameEdit.playersTo')"
                :error="toError"
                inputmode="numeric"
                autocomplete="off"
              />
            </div>
          </FieldGroup>
        </fieldset>

        <div class="flex flex-col gap-2">
          <span class="text-[14px] font-bold">{{ t('gameEdit.suitabilities') }}</span>
          <div class="flex flex-wrap gap-2">
            <button
              v-for="suitability in SUITABILITIES"
              :key="suitability"
              type="button"
              :aria-pressed="suitabilities.includes(suitability) ? 'true' : 'false'"
              class="outline-memphis inline-flex h-11 items-center rounded-pill border-(length:--cp-bw) px-4 text-small font-bold transition-colors"
              :class="suitabilities.includes(suitability) ? 'border-line bg-ink text-paper' : 'border-line bg-surface text-ink hover:bg-paper-2'"
              @click="toggleSuitability(suitability)"
            >
              {{ t(`library.suitability.${suitability}`) }}
            </button>
          </div>
        </div>

        <TagInput
          ref="tagInput"
          v-model="tags"
          :suggestions="tagsInUse"
          :label="t('gameEdit.tags')"
        />

        <PriceField
          v-model="price"
          v-model:store-url="storeUrl"
          :stored="game?.price ?? null"
          :game-id="game?.id"
          @error="priceError = $event"
          @store-url-error="storeUrlError = $event"
          @failure="failure = $event"
        />

        <!-- The editor is a lazy chunk and client only (#454): no page's first load names it. Until it mounts the field's chrome holds its place, and a chunk that fails to load shows a retry (#822). -->
        <RichNotesEditorLoader
          v-model="notes"
          :max="GAME_NOTES_MAX"
          :disabled="saving"
          @invalid="notesOver = $event"
        />
      </div>

      <div class="flex min-w-0 flex-col gap-2.5">
        <h2 class="m-0 text-[16px] font-extrabold">
          {{ t('gameEdit.previewTitle') }}
        </h2>
        <ClipPreview
          v-if="youtubeId && !playerFailed"
          :video-id="youtubeId"
          :start="start ?? 0"
          :length="length ?? CLIP_LENGTH_DEFAULT"
          @duration="seconds => (duration = seconds)"
          @error="playerFailed = true"
        />
        <div
          v-else
          class="grid aspect-video place-items-center rounded-[14px] border-(length:--cp-bw) border-line p-3 shadow-card"
          style="background-image: repeating-linear-gradient(135deg, var(--cp-paper-2) 0 14px, var(--cp-surface) 14px 28px)"
        >
          <!-- With a link here the link has a problem, and the field says which (#812, review S4): the box repeats nothing. -->
          <span
            v-if="!hasLink"
            class="rounded-[8px] border-2 border-line bg-surface px-2.5 py-1.5 text-center text-[12px] font-bold"
          >
            {{ t('gameEdit.noClip') }}
          </span>
        </div>

        <NoticeBanner
          v-if="failure"
          tone="critical"
        >
          {{ failure }}
        </NoticeBanner>

        <div class="mt-1.5 flex flex-wrap items-center gap-3">
          <AppButton
            type="submit"
            size="lg"
            :aria-disabled="blocked || saving"
            :aria-describedby="blockerShown ? 'game-blocker' : undefined"
          >
            {{ saving ? t('common.saving') : game ? t('gameEdit.saveChanges') : t('library.create') }}
            <AppIcon
              :icon="ChevronRight"
              :size="18"
            />
          </AppButton>
          <AppButton
            v-if="saveAndNext && !game"
            size="lg"
            variant="secondary"
            :aria-disabled="blocked || saving"
            :aria-describedby="blockerShown ? 'game-blocker' : undefined"
            @click="save(true)"
          >
            {{ t('gameEdit.saveAndNext') }}
          </AppButton>
          <span
            v-if="blockerShown"
            id="game-blocker"
            class="text-small font-bold text-error-fg"
          >{{ blocker }}</span>
        </div>
      </div>
    </div>
  </form>
</template>
