import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { createError, readBody } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, type PropType } from 'vue'
import PriceField from '~/components/library/PriceField.vue'
import { provideFormAttempt } from '~/composables/form/useFormAttempt'
import type { PriceDraft } from '~/utils/library/price'
import type { GamePrice, GameView } from '~~/shared/game'
import { kitty, signInAs } from './auth'

// The Price group of the game form (#361): the field alone. The form's outcome (the body, the CTA, the order) stays in
// game-form.test.ts; here the field's own text, roles, PATCH and events.
const GAME_ID = '00000000-0000-4000-8000-0000000000a1'
const checkedAt = '2026-11-03T10:00:00.000Z'
const stored: GamePrice = { cents: 1999, source: 'steam', checkedAt }

// The confirm answers with the Price the server stamped (#337, #360).
let patchPrice: GamePrice | null = stored
let patchFailWith: string | null = null
const patchedWith = vi.fn()
registerEndpoint(`/api/games/${GAME_ID}`, {
  method: 'PATCH',
  handler: async (event) => {
    const body = await readBody(event)
    patchedWith(body)
    if (patchFailWith) throw createError({ statusCode: 400, statusMessage: patchFailWith })
    const game: GameView = { id: GAME_ID, name: 'Mario Kart', imageUrl: null, youtubeId: null, clipStart: 0, clipLength: 30, playersMin: null, playersMax: null, suitabilities: [], updatedAt: '2026-10-28T10:00:00.000Z', notes: null, tags: [], archived: false, price: patchPrice, storeUrl: null }
    return game
  },
})
// The confirm refreshes the library and the game's page; they must run, but their answers do not matter here.
registerEndpoint('/api/games', {
  method: 'GET',
  handler: () => ({ games: [], tagsInUse: [] }),
})

type Page = VueWrapper

function field(page: Page, label: string) {
  const labelEl = page.findAll('label').find(el => el.text() === label)
  if (!labelEl) throw new Error(`no field "${label}"`)
  return page.get(`[id="${labelEl.attributes('for')}"]`)
}

function amount(page: Page) {
  return field(page, 'Betrag in €')
}

function source(page: Page) {
  return field(page, 'Woher?')
}

function confirmButton(page: Page) {
  return page.findAll('button').find(button => button.text() === 'Preis stimmt noch')
}

/** The last value the field wrote into the model (`v-model`), or undefined when it never wrote one. */
function lastModel(page: Page) {
  return page.emitted<[unknown]>('update:modelValue')?.at(-1)?.[0]
}

// The field sits in a form that owns the „submit tried“ flag (#797); its button is the blocked submit. The host passes the field's
// events on, so `page.emitted` reads them as it did on the field itself.
const Host = defineComponent({
  props: { modelValue: { type: Object as PropType<PriceDraft>, default: null }, stored: { type: Object as PropType<GamePrice | null>, default: null }, gameId: { type: String, default: undefined }, storeUrl: { type: String, default: '' } },
  emits: ['update:modelValue', 'update:storeUrl', 'error', 'storeUrlError', 'failure'],
  setup(props, { emit }) {
    const { attempt } = provideFormAttempt()
    return () => h('div', [
      h(PriceField, {
        'modelValue': props.modelValue,
        'stored': props.stored,
        'gameId': props.gameId,
        'storeUrl': props.storeUrl,
        'onUpdate:storeUrl': (value: string) => emit('update:storeUrl', value),
        'onUpdate:modelValue': (value: PriceDraft) => emit('update:modelValue', value),
        'onError': (message: string | null) => emit('error', message),
        'onStoreUrlError': (message: string | null) => emit('storeUrlError', message),
        'onFailure': (message: string | null) => emit('failure', message),
      }),
      h('button', { 'data-submit': '', 'onClick': attempt }, 'Speichern'),
    ])
  },
})

function mountField(props: Record<string, unknown> = {}) {
  return mountSuspended(Host, { props: { modelValue: null, stored: null, ...props } })
}

describe('the Price field (#361)', () => {
  beforeEach(() => {
    signInAs({ ...kitty, canHost: true })
    patchPrice = stored
    patchFailWith = null
    patchedWith.mockClear()
  })

  it('emits the text of an amount the rule refuses, so the rules refuse it downstream', async () => {
    const page = await mountField()

    await source(page).setValue('steam')
    await amount(page).setValue('abc')

    expect(lastModel(page)).toEqual({ cents: 'abc', source: 'steam' })
  })

  it('emits failure null, then the German reason, when the confirm is refused, and keeps the old line', async () => {
    patchFailWith = 'invalid_price'
    const page = await mountField({ modelValue: { cents: 1999, source: 'steam' }, stored, gameId: GAME_ID })

    await confirmButton(page)!.trigger('click')

    await vi.waitFor(() => expect(page.emitted<[string | null]>('failure')).toHaveLength(2))
    expect(page.emitted<[string | null]>('failure')!.map(([message]) => message)).toEqual([
      null,
      'Der Preis braucht eine Quelle und einen Betrag von 0,01 € bis 999,99 €. Bei Free-to-play und Abo gibt es keinen Betrag.',
    ])
    expect(page.text()).toContain('Stand: 3. November 2026')
    expect(confirmButton(page)!.attributes('disabled')).toBeUndefined()
  })

  it('sends one PATCH for two quick presses of „Preis stimmt noch“', async () => {
    const page = await mountField({ modelValue: { cents: 1999, source: 'steam' }, stored, gameId: GAME_ID })

    await confirmButton(page)!.trigger('click')
    await confirmButton(page)!.trigger('click')
    await flushPromises()

    expect(patchedWith).toHaveBeenCalledTimes(1)
  })
})
