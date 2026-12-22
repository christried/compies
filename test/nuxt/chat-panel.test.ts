import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { getQuery, readBody } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOMWrapper } from '@vue/test-utils'
import ChatPanel from '~/components/chat/ChatPanel.vue'
import ToastStack from '~/components/shell/ToastStack.vue'
import { useToast } from '~/composables/shell/useToast'
import UserAvatar from '~/components/common/UserAvatar.vue'
import type { DeletedMessage, LiveMessage, Message, MessagePage, WriterView } from '~~/shared/chat'
import type { BoardTeam, MemberView } from '~~/shared/event'
import { envelope, type RoomMessage } from '~~/shared/realtime'
import { memberView } from './event-page'
import { tooltipOf } from './tooltip'

// The Chat panel (#761, spec #719 § A): the Activity feed's test (`activity-feed.test.ts`) for Messages. The room is a fake that the test sends messages on
// (the component asks for `on` and `state` only); the Chat's read is a served endpoint that pages newest first.
const BASE = Date.parse('2026-11-19T20:00:00.000Z')
let testNumber = 0

const live = (id: string, writerId: string, seconds: number, text = `text ${id}`): LiveMessage => ({ id, writerId, text, at: new Date(BASE + seconds * 1000).toISOString() })
const gone = (id: string, writerId: string, seconds: number, deletedBy: DeletedMessage['deletedBy'] = 'host'): DeletedMessage => ({ id, writerId, text: null, at: new Date(BASE + seconds * 1000).toISOString(), deletedBy })

const SANNE = 'u-sanne'
const LARSI = 'u-larsi'
const KITTY = 'u-kitty'
const members = [
  memberView({ id: SANNE, name: 'Sanne', zone: 'team', team: 1 }),
  memberView({ id: LARSI, name: 'Larsi', zone: 'stands' }),
  memberView({ id: KITTY, name: 'Kitty', isHost: true, zone: 'team', team: 2 }),
]
const teams: BoardTeam[] = [{ position: 1, name: 'Die Füchse' }, { position: 2, name: null }]

/** How the write answers: 200 with the Message, 200 with it deleted meanwhile, or a refusal. */
type WriteAnswer = 'ok' | 'deleted' | 'server-error' | 'rate-limited'

/**
 * A Chat endpoint for one test: pages by `before`, newest first, `pageSize` Messages; counts its reads and can fail or hold its answer.
 * The write (#667) sits on the same path: one `registerEndpoint` call per method, each `{ method, handler }`, serves both (the registry keeps a list per URL).
 */
function serveChat(all: Message[], { pageSize = 50, failing = false, viewerId = KITTY, writers = {} }: { pageSize?: number, failing?: boolean, viewerId?: string, writers?: Record<string, WriterView> } = {}) {
  testNumber += 1
  const slug = `chat-${testNumber}`
  const served = {
    reads: 0,
    failing,
    all,
    /** The writers the read carries (0.21-9): a test may add one, as the page learns a writer. */
    writers: { ...writers } as Record<string, WriterView>,
    hold: null as Promise<void> | null,
    posts: [] as { id: string, text: string }[],
    answer: 'ok' as WriteAnswer,
    postHold: null as Promise<void> | null,
    releasePost: () => {},
    /** The ids the delete (#763) was called for, in order, and how it answers. */
    deletes: [] as string[],
    deleteAnswer: 'ok' as 'ok' | 'refused' | 'server-error',
    /** The write's answer waits until `releasePost()`. */
    holdPost() {
      served.postHold = new Promise<void>((resolve) => {
        served.releasePost = resolve
      })
    },
  }
  registerEndpoint(`/api/e/${slug}/messages`, {
    method: 'POST',
    handler: async (event) => {
      const body = await readBody<{ id: string, text: string }>(event)
      served.posts.push(body)
      const hold = served.postHold
      if (hold) await hold
      if (served.answer === 'server-error') throw createError({ statusCode: 500 })
      if (served.answer === 'rate-limited') throw createError({ statusCode: 429, statusMessage: 'rate_limited' })
      const at = new Date().toISOString()
      if (served.answer === 'deleted') return { id: body.id, writerId: viewerId, text: null, at, deletedBy: 'writer' } satisfies Message
      return { id: body.id, writerId: viewerId, text: body.text, at } satisfies Message
    },
  })
  for (const message of all) {
    registerEndpoint(`/api/e/${slug}/messages/${message.id}`, {
      method: 'DELETE',
      handler: () => {
        served.deletes.push(message.id)
        if (served.deleteAnswer === 'server-error') throw createError({ statusCode: 500 })
        if (served.deleteAnswer === 'refused') throw createError({ statusCode: 403, statusMessage: 'not_your_message' })
        return { id: message.id, writerId: message.writerId, text: null, at: message.at, deletedBy: message.writerId === viewerId ? 'writer' : 'host' } satisfies Message
      },
    })
  }
  registerEndpoint(`/api/e/${slug}/messages`, {
    method: 'GET',
    handler: async (event) => {
      served.reads += 1
      if (served.hold) await served.hold
      if (served.failing) throw createError({ statusCode: 500 })
      const newestFirst = [...served.all].reverse()
      const { before } = getQuery(event)
      const start = typeof before === 'string' ? newestFirst.findIndex(item => item.id === before) + 1 : 0
      const messages = newestFirst.slice(start, start + pageSize)
      const next = start + pageSize < newestFirst.length ? messages[messages.length - 1]!.id : null
      return { messages, next, writers: { ...served.writers } } satisfies MessagePage
    },
  })
  return { slug, served }
}

/** The room as the Chat uses it: `on` registers a handler, `send` plays a message to it; `state` is the connection. */
function fakeRoom() {
  const handlers = new Map<string, ((message: unknown) => void)[]>()
  const state = ref<'connecting' | 'open' | 'closed'>('open')
  return {
    room: {
      enabled: true,
      state,
      retry: () => undefined,
      on: (type: string, handler: (message: never) => void) => {
        handlers.set(type, [...(handlers.get(type) ?? []), handler as (message: unknown) => void])
        return () => undefined
      },
    },
    send(message: RoomMessage) {
      for (const handler of handlers.get(message.type) ?? []) handler(envelope(message, Date.now()))
    },
    state,
  }
}

const settle = () => new Promise(resolve => setTimeout(resolve))

interface MountOptions { pageSize?: number, failing?: boolean, hold?: boolean, viewerId?: string, active?: boolean, members?: MemberView[], finished?: boolean, writers?: Record<string, WriterView>, ffa?: boolean }

async function mountChat(all: Message[], options: MountOptions = {}) {
  const chat = serveChat(all, options)
  let release = () => {}
  if (options.hold) {
    chat.served.hold = new Promise<void>((resolve) => {
      release = resolve
    })
  }
  const live = fakeRoom()
  const wrapper = await mountSuspended(ChatPanel, {
    props: { slug: chat.slug, room: live.room, members: options.members ?? members, teams, viewerId: options.viewerId ?? KITTY, active: options.active, finished: options.finished, ffa: options.ffa },
    attachTo: document.body,
  })
  await vi.waitFor(() => expect(chat.served.reads).toBeGreaterThan(0))
  await settle()
  return { ...chat, ...live, wrapper, release }
}

type Mounted = Awaited<ReturnType<typeof mountChat>>
const texts = (wrapper: Mounted['wrapper']) => wrapper.findAll('[data-message-id]').map(item => item.text())
const buttonNamed = (wrapper: Mounted['wrapper'], name: string) => wrapper.findAll('button').find(button => button.text() === name)

const realAnimate = Element.prototype.animate
let animated: { keyframes: Keyframe[], options: KeyframeAnimationOptions }[]

describe('ChatPanel', () => {
  beforeEach(() => {
    animated = []
    Element.prototype.animate = function (keyframes: Keyframe[], options: KeyframeAnimationOptions) {
      animated.push({ keyframes, options })
      return { finished: Promise.resolve(), cancel() {} }
    } as unknown as typeof Element.prototype.animate
  })

  afterEach(() => {
    Element.prototype.animate = realAnimate
    document.body.innerHTML = ''
    vi.restoreAllMocks()
  })

  it('shows a Message the room sends twice, and one the page already carries, once', async () => {
    const { wrapper, send, state, served } = await mountChat([live('a', SANNE, 0), live('b', SANNE, 10)])

    send({ type: 'chat.added', message: live('c', LARSI, 20) })
    send({ type: 'chat.added', message: live('c', LARSI, 20) })
    send({ type: 'chat.added', message: live('b', SANNE, 10) })
    await settle()
    expect(texts(wrapper)).toEqual(['text a', 'text b', 'text c'])

    // A reconnect reads the first page again, which overlaps what is shown.
    state.value = 'closed'
    await settle()
    state.value = 'open'
    await vi.waitFor(() => expect(served.reads).toBe(2))
    await settle()
    expect(texts(wrapper)).toEqual(['text a', 'text b'].concat('text c'))
  })

  it('loads older Messages on „Ältere laden“ in front of the newer ones, until the Chat has no more', async () => {
    const all = ['a', 'b', 'c', 'd', 'e'].map((id, index) => live(id, SANNE, index * 10))
    const { wrapper } = await mountChat(all, { pageSize: 2 })

    expect(texts(wrapper)).toEqual(['text d', 'text e'])
    await buttonNamed(wrapper, 'Ältere laden')!.trigger('click')
    await vi.waitFor(() => expect(texts(wrapper)).toHaveLength(4))
    expect(texts(wrapper)).toEqual(['text b', 'text c', 'text d', 'text e'])
    await buttonNamed(wrapper, 'Ältere laden')!.trigger('click')
    await vi.waitFor(() => expect(texts(wrapper)).toHaveLength(5))
    expect(texts(wrapper)[0]).toBe('text a')
    expect(buttonNamed(wrapper, 'Ältere laden')).toBeUndefined()
  })

  it('reads the first page again when the connection opens, and shows a Message that was live and is deleted now as its line', async () => {
    const { wrapper, state, served } = await mountChat([live('a', SANNE, 0, 'geheim'), live('b', LARSI, 10)])
    expect(texts(wrapper)).toEqual(['geheim', 'text b'])

    served.all = [gone('a', SANNE, 0, 'host'), live('b', LARSI, 10)]
    state.value = 'closed'
    await settle()
    state.value = 'open'
    await vi.waitFor(() => expect(served.reads).toBe(2))
    await settle()

    expect(texts(wrapper)).toEqual(['Vom Host gelöscht', 'text b'])
    expect(wrapper.text()).not.toContain('geheim')
  })

  // A re-read after a long disconnect (#848, review Q2/P2, spec story 17): more Messages were missed than a page holds, so the page and the held Messages share no id.
  it('replaces the held Messages by a re-read page that shares no id with them, and „Ältere laden“ then loads the page before it', async () => {
    const all = ['a', 'b', 'c', 'd', 'e'].map((id, index) => live(id, SANNE, index * 10))
    const { wrapper, state, served } = await mountChat(all, { pageSize: 2 })
    expect(texts(wrapper)).toEqual(['text d', 'text e'])

    served.all = [...all, ...['f', 'g', 'h', 'i'].map((id, index) => live(id, LARSI, 50 + index * 10))]
    state.value = 'closed'
    await settle()
    state.value = 'open'
    await vi.waitFor(() => expect(served.reads).toBe(2))
    await settle()

    expect(texts(wrapper)).toEqual(['text h', 'text i'])
    await buttonNamed(wrapper, 'Ältere laden')!.trigger('click')
    await vi.waitFor(() => expect(texts(wrapper)).toHaveLength(4))
    expect(texts(wrapper)).toEqual(['text f', 'text g', 'text h', 'text i'])
    await buttonNamed(wrapper, 'Ältere laden')!.trigger('click')
    await vi.waitFor(() => expect(texts(wrapper)).toHaveLength(6))
    expect(texts(wrapper)).toEqual(['text d', 'text e', 'text f', 'text g', 'text h', 'text i'])
  })

  it('shows a failed first read with „Nochmal versuchen“, which reads again', async () => {
    const { wrapper, served } = await mountChat([live('a', SANNE, 0)], { failing: true })

    expect(wrapper.text()).toContain('Der Chat konnte nicht geladen werden.')
    expect(wrapper.find('[role="log"]').exists()).toBe(false)
    served.failing = false
    await buttonNamed(wrapper, 'Nochmal versuchen')!.trigger('click')
    await vi.waitFor(() => expect(texts(wrapper)).toEqual(['text a']))
    expect(wrapper.text()).not.toContain('konnte nicht geladen')
  })

  it('keeps what it shows when a read after the connection opened fails', async () => {
    const { wrapper, state, served } = await mountChat([live('a', SANNE, 0)])

    served.failing = true
    state.value = 'closed'
    await settle()
    state.value = 'open'
    // A failed GET is tried once more by `$fetch`, so the count is not exact.
    await vi.waitFor(() => expect(served.reads).toBeGreaterThan(1))
    await settle()

    expect(texts(wrapper)).toEqual(['text a'])
    expect(wrapper.text()).not.toContain('konnte nicht geladen')
  })

  it('shows an address that is not http or https as text', async () => {
    const typed = 'ftp://x.de und <img src=x onerror=alert(1)>'
    const { wrapper } = await mountChat([live('a', SANNE, 0, typed)])

    const bubble = wrapper.find('[data-message-id="a"]')
    expect(bubble.find('a').exists()).toBe(false)
    expect(bubble.find('img').exists()).toBe(false)
    expect(bubble.text()).toBe(typed)
  })

  const ID = '11111111-1111-4111-8111-111111111111'
  const ID2 = '22222222-2222-4222-8222-222222222222'
  const input = (wrapper: Mounted['wrapper']) => wrapper.find('input[type="text"]')
  /** Types into the field the way the browser does: the value, then an `input` event. */
  async function type(wrapper: Mounted['wrapper'], value: string) {
    const field = input(wrapper)
    ;(field.element as HTMLInputElement).value = value
    await field.trigger('input')
  }
  async function write(wrapper: Mounted['wrapper'], value: string) {
    await type(wrapper, value)
    await input(wrapper).trigger('keydown', { key: 'Enter' })
  }
  /** The next ids `crypto.randomUUID()` gives. */
  function pinIds(...ids: string[]) {
    const spy = vi.spyOn(globalThis.crypto, 'randomUUID')
    for (const id of ids) spy.mockReturnValueOnce(id as `${string}-${string}-${string}-${string}-${string}`)
  }

  describe('writing (#667)', () => {
    const sendButton = (wrapper: Mounted['wrapper']) => wrapper.find('button[aria-label="Senden"]')
    const bubble = (wrapper: Mounted['wrapper'], id: string) => wrapper.find(`[data-message-id="${id}"]`)

    it('shows a sent Message at once as „wird gesendet …“ with the field empty and focused, and settles it from the answer', async () => {
      pinIds(ID)
      const { wrapper, served } = await mountChat([live('a', SANNE, 0, 'Moin')])
      ;(input(wrapper).element as HTMLInputElement).focus()
      served.holdPost()

      await write(wrapper, 'Hallo')
      await vi.waitFor(() => expect(served.posts).toHaveLength(1))

      expect(served.posts).toEqual([{ id: ID, text: 'Hallo' }])
      expect(bubble(wrapper, ID).text()).toBe('Hallo')
      expect(bubble(wrapper, ID).attributes('data-outgoing-state')).toBe('sending')
      expect(wrapper.text()).toContain('wird gesendet …')
      expect((input(wrapper).element as HTMLInputElement).value).toBe('')
      expect(document.activeElement).toBe(input(wrapper).element)

      served.releasePost()
      await vi.waitFor(() => expect(wrapper.text()).not.toContain('wird gesendet …'))
      expect(wrapper.findAll(`[data-message-id="${ID}"]`)).toHaveLength(1)
      expect(bubble(wrapper, ID).attributes('data-outgoing-state')).toBeUndefined()
    })

    it('shows a Message once when the answer and the room\'s chat.added meet by id, in either order, and reads nothing again', async () => {
      pinIds(ID, ID2)
      const { wrapper, served, send } = await mountChat([])

      // The answer first.
      await write(wrapper, 'eins')
      await vi.waitFor(() => expect(wrapper.text()).not.toContain('wird gesendet …'))
      send({ type: 'chat.added', message: live(ID, KITTY, 5, 'eins') })
      await settle()
      expect(wrapper.findAll(`[data-message-id="${ID}"]`)).toHaveLength(1)

      // The room first, while the answer is held.
      served.holdPost()
      await write(wrapper, 'zwei')
      await settle()
      send({ type: 'chat.added', message: live(ID2, KITTY, 6, 'zwei') })
      await settle()
      expect(wrapper.findAll(`[data-message-id="${ID2}"]`)).toHaveLength(1)
      expect(wrapper.text()).not.toContain('wird gesendet …')
      served.releasePost()
      await settle()

      expect(wrapper.findAll('[data-message-id]')).toHaveLength(2)
      expect(wrapper.text()).not.toContain('Nicht gesendet')
      expect(served.reads).toBe(1)
    })

    it('keeps the text of a failed send in its bubble under „Nicht gesendet. Erneut senden?“, and the retry sends the same id and text, once', async () => {
      pinIds(ID, ID2)
      const { wrapper, served } = await mountChat([])
      served.answer = 'server-error'

      await write(wrapper, 'Hallo')
      await vi.waitFor(() => expect(buttonNamed(wrapper, 'Nicht gesendet. Erneut senden?')).toBeDefined())
      expect(bubble(wrapper, ID).text()).toBe('Hallo')
      expect(bubble(wrapper, ID).attributes('data-outgoing-state')).toBe('failed')
      expect(bubble(wrapper, ID).classes()).not.toContain('opacity-60')
      expect((input(wrapper).element as HTMLInputElement).value).toBe('')
      expect(wrapper.text()).not.toContain('Langsam, langsam')

      served.answer = 'ok'
      await buttonNamed(wrapper, 'Nicht gesendet. Erneut senden?')!.trigger('click')
      await vi.waitFor(() => expect(bubble(wrapper, ID).attributes('data-outgoing-state')).toBeUndefined())

      expect(served.posts).toEqual([{ id: ID, text: 'Hallo' }, { id: ID, text: 'Hallo' }])
      expect(wrapper.findAll('[data-message-id]')).toHaveLength(1)
      expect(wrapper.text()).not.toContain('Nicht gesendet')
    })

    it('shows the deleted line, never the text, when the retry\'s answer is a Message deleted meanwhile', async () => {
      pinIds(ID)
      const { wrapper, served } = await mountChat([])
      served.answer = 'server-error'
      await write(wrapper, 'geheim')
      await vi.waitFor(() => expect(buttonNamed(wrapper, 'Nicht gesendet. Erneut senden?')).toBeDefined())

      served.answer = 'deleted'
      await buttonNamed(wrapper, 'Nicht gesendet. Erneut senden?')!.trigger('click')

      await vi.waitFor(() => expect(bubble(wrapper, ID).text()).toBe('Gelöscht'))
      expect(wrapper.text()).not.toContain('geheim')
    })

    it('says „Langsam, langsam …“ above the retry button on a rate limit and keeps the text, and a 500 shows no such line', async () => {
      pinIds(ID, ID2)
      const { wrapper, served } = await mountChat([])
      served.answer = 'rate-limited'

      await write(wrapper, 'zu schnell')
      await vi.waitFor(() => expect(wrapper.text()).toContain('Langsam, langsam. Versuch es in ein paar Sekunden.'))
      expect(bubble(wrapper, ID).text()).toBe('zu schnell')
      expect(buttonNamed(wrapper, 'Nicht gesendet. Erneut senden?')).toBeDefined()
      expect(wrapper.find('[role="status"]').text()).toBe('Langsam, langsam. Versuch es in ein paar Sekunden.')

      served.answer = 'server-error'
      await write(wrapper, 'kaputt')
      await vi.waitFor(() => expect(bubble(wrapper, ID2).attributes('data-outgoing-state')).toBe('failed'))
      // Only the first line carries the limiter's words.
      expect(wrapper.findAll('[role="status"]')).toHaveLength(1)

      served.answer = 'ok'
      await buttonNamed(wrapper, 'Nicht gesendet. Erneut senden?')!.trigger('click')
      await vi.waitFor(() => expect(wrapper.text()).not.toContain('Langsam, langsam'))
    })

    it('shows no failure for an id the Chat already holds', async () => {
      pinIds(ID)
      const { wrapper, served, send } = await mountChat([])
      served.answer = 'server-error'
      served.holdPost()

      await write(wrapper, 'Hallo')
      await vi.waitFor(() => expect(served.posts).toHaveLength(1))
      send({ type: 'chat.added', message: live(ID, KITTY, 5, 'Hallo') })
      await settle()
      served.releasePost()
      await settle()

      expect(wrapper.findAll(`[data-message-id="${ID}"]`)).toHaveLength(1)
      expect(wrapper.text()).not.toContain('Nicht gesendet')
      expect(bubble(wrapper, ID).attributes('data-outgoing-state')).toBeUndefined()
    })

    it('sends on Enter but not while an IME composes, treats Shift+Enter as Enter, and sends nothing for an empty or blank draft', async () => {
      pinIds(ID, ID2)
      const { wrapper, served } = await mountChat([])

      await type(wrapper, 'komponiert')
      await input(wrapper).trigger('keydown', { key: 'Enter', isComposing: true })
      await settle()
      expect(served.posts).toHaveLength(0)

      await input(wrapper).trigger('keydown', { key: 'Enter', shiftKey: true })
      await vi.waitFor(() => expect(served.posts).toHaveLength(1))
      expect(served.posts[0]).toEqual({ id: ID, text: 'komponiert' })

      await type(wrapper, '   ')
      expect(sendButton(wrapper).attributes('aria-disabled')).toBe('true')
      await sendButton(wrapper).trigger('click')
      await input(wrapper).trigger('keydown', { key: 'Enter' })
      await settle()
      expect(served.posts).toHaveLength(1)

      await type(wrapper, 'per Knopf')
      expect(sendButton(wrapper).attributes('aria-disabled')).toBe('false')
      await sendButton(wrapper).trigger('click')
      await vi.waitFor(() => expect(served.posts).toHaveLength(2))
      expect(served.posts[1]).toEqual({ id: ID2, text: 'per Knopf' })
    })

    it('shows a held outgoing line once when a re-read of the Chat already holds its Message', async () => {
      pinIds(ID)
      const { wrapper, served, state } = await mountChat([])
      served.holdPost()
      await write(wrapper, 'Hallo')
      await vi.waitFor(() => expect(served.posts).toHaveLength(1))

      served.all = [live(ID, KITTY, 0, 'Hallo')]
      state.value = 'closed'
      await settle()
      state.value = 'open'
      await vi.waitFor(() => expect(served.reads).toBe(2))
      await settle()

      expect(wrapper.findAll(`[data-message-id="${ID}"]`)).toHaveLength(1)
      expect(wrapper.text()).not.toContain('wird gesendet …')
    })
  })

  // Deleting an own Message (#763, spec #719 § A): the Message hides at once, a toast offers „Rückgängig“ for 5 s, and the call goes out when the toast ends. The toast stack
  // is mounted beside the panel, so „Rückgängig“ and ✕ are the real buttons.
  describe('deleting (#763)', () => {
    const mounted: { unmount: () => void }[] = []

    async function mountDeleting(all: Message[], options: MountOptions = {}) {
      const chat = await mountChat(all, { viewerId: SANNE, ...options })
      const stack = await mountSuspended(ToastStack, { attachTo: document.body })
      mounted.push(chat.wrapper, stack)
      return { ...chat, stack }
    }
    type Deleting = Awaited<ReturnType<typeof mountDeleting>>

    const bubble = (wrapper: Mounted['wrapper'], id: string) => wrapper.find(`[data-message-id="${id}"]`)
    /** The control of one Message: the button in the row of its bubble. */
    const controlOf = (wrapper: Mounted['wrapper'], id: string) => {
      const found = bubble(wrapper, id).element.nextElementSibling
      return found?.tagName === 'BUTTON' ? new DOMWrapper(found) : undefined
    }
    const controls = (wrapper: Mounted['wrapper']) => wrapper.findAll('button[aria-label^="Nachricht von"]')
    const undoButton = (stack: Deleting['stack']) => stack.findAll('button').find(button => button.text() === 'Rückgängig')
    const closeButton = (stack: Deleting['stack']) => stack.find('button[aria-label="Schließen"]')

    beforeEach(() => {
      useState('toasts').value = []
    })

    afterEach(() => {
      for (const wrapper of mounted.splice(0)) wrapper.unmount()
      vi.useRealTimers()
    })

    it('puts a delete control, named for the writer, on the viewer\'s own live Messages and on no other', async () => {
      const { wrapper } = await mountDeleting([live('a', SANNE, 0, 'meins'), live('b', LARSI, 10, 'deins'), gone('c', SANNE, 20, 'writer')])

      expect(controls(wrapper).map(control => control.attributes('aria-label'))).toEqual(['Nachricht von Sanne löschen'])
      expect(await tooltipOf(controlOf(wrapper, 'a')!)).toBe('Löschen')
      expect(controlOf(wrapper, 'a')!.attributes('type')).toBe('button')
      expect(controlOf(wrapper, 'a')!.attributes('tabindex')).toBeUndefined()
      expect(controlOf(wrapper, 'b')).toBeUndefined()
      expect(controlOf(wrapper, 'c')).toBeUndefined()
    })

    it('hides the Message at once on a click, sends nothing, shows a polite toast with „Rückgängig“ and puts focus on the log', async () => {
      const { wrapper, stack, served } = await mountDeleting([live('a', SANNE, 0, 'weg damit'), live('b', LARSI, 10, 'bleibt')])

      await controlOf(wrapper, 'a')!.trigger('click')
      await settle()

      expect(texts(wrapper)).toEqual(['bleibt'])
      expect(served.deletes).toEqual([])
      const toast = stack.get('[role="status"]')
      expect(toast.text()).toContain('Nachricht gelöscht')
      expect(undoButton(stack)).toBeDefined()
      expect(document.activeElement).toBe(wrapper.get('[role="log"]').element)
      expect(wrapper.get('[role="log"]').attributes('tabindex')).toBe('-1')
    })

    it('brings the Message back in its place and group on „Rückgängig“, with its control, and sends nothing, then or later', async () => {
      const { wrapper, stack, served } = await mountDeleting([live('a', SANNE, 0, 'eins'), live('b', SANNE, 10, 'zwei'), live('c', SANNE, 20, 'drei')])

      await controlOf(wrapper, 'b')!.trigger('click')
      await settle()
      expect(texts(wrapper)).toEqual(['eins', 'drei'])
      await undoButton(stack)!.trigger('click')
      await settle()

      expect(texts(wrapper)).toEqual(['eins', 'zwei', 'drei'])
      expect(wrapper.findAll('b')).toHaveLength(1)
      expect(controlOf(wrapper, 'b')).toBeDefined()
      expect(stack.find('[role="status"]').exists()).toBe(false)
      await settle()
      expect(served.deletes).toEqual([])
    })

    describe('each end of the toast sends the call once', () => {
      /** Deletes the Message `a` on a fresh page and returns it. */
      async function deleteA() {
        const page = await mountDeleting([live('a', SANNE, 0, 'weg')])
        await controlOf(page.wrapper, 'a')!.trigger('click')
        await settle()
        expect(page.served.deletes).toEqual([])
        return page
      }
      /** What a second end does after the first one sent: nothing more. */
      async function endAgain({ wrapper, served }: Deleting) {
        window.dispatchEvent(new Event('pagehide'))
        wrapper.unmount()
        await settle()
        expect(served.deletes).toEqual(['a'])
      }

      it('sends nothing at 4999 ms and the call at 5000 ms', async () => {
        const page = await mountDeleting([live('a', SANNE, 0)])
        vi.useFakeTimers()
        await controlOf(page.wrapper, 'a')!.trigger('click')

        await vi.advanceTimersByTimeAsync(4999)
        expect(page.stack.find('[role="status"]').exists()).toBe(true)
        expect(page.served.deletes).toEqual([])

        await vi.advanceTimersByTimeAsync(1)
        expect(page.stack.find('[role="status"]').exists()).toBe(false)
        vi.useRealTimers()
        await vi.waitFor(() => expect(page.served.deletes).toEqual(['a']))
        await endAgain(page)
      })

      it('holds the call while Tab presses go on for more than 5 s, and „Rückgängig“ then brings the Message back and sends nothing (#867)', async () => {
        const page = await mountDeleting([live('a', SANNE, 0, 'weg'), live('b', LARSI, 10, 'bleibt')])
        vi.useFakeTimers()
        await controlOf(page.wrapper, 'a')!.trigger('click')

        for (let at = 0; at < 8000; at += 250) {
          await vi.advanceTimersByTimeAsync(250)
          document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
        }
        expect(page.stack.find('[role="status"]').exists()).toBe(true)
        expect(page.served.deletes).toEqual([])

        await undoButton(page.stack)!.trigger('click')
        await vi.advanceTimersByTimeAsync(10_000)
        vi.useRealTimers()
        await settle()
        expect(texts(page.wrapper)).toEqual(['weg', 'bleibt'])
        expect(page.served.deletes).toEqual([])
      })

      it('sends the call at once when the toast is dismissed with ✕', async () => {
        const page = await deleteA()

        await closeButton(page.stack)!.trigger('click')
        await vi.waitFor(() => expect(page.served.deletes).toEqual(['a']))
        await endAgain(page)
      })

      it('sends the call at once when the page is left (the panel unmounts), and dismisses the toast', async () => {
        const page = await deleteA()

        page.wrapper.unmount()
        await vi.waitFor(() => expect(page.served.deletes).toEqual(['a']))
        await settle()
        expect(page.stack.find('[role="status"]').exists()).toBe(false)
        await endAgain(page)
      })

      it('sends the call at once on pagehide', async () => {
        const page = await deleteA()

        window.dispatchEvent(new Event('pagehide'))
        await vi.waitFor(() => expect(page.served.deletes).toEqual(['a']))
        await endAgain(page)
      })

      it('sends the call at once when a fourth toast evicts this one from the stack', async () => {
        const page = await deleteA()

        for (const text of ['eins', 'zwei', 'drei']) useToast().toast({ tone: 'info', text })
        await vi.waitFor(() => expect(page.served.deletes).toEqual(['a']))
        await endAgain(page)
      })
    })

    it('shows the line in place of the Message, in its group, once the call is answered, and nothing before', async () => {
      const { wrapper, stack, served } = await mountDeleting([live('a', SANNE, 0, 'eins'), live('b', SANNE, 10, 'zwei'), live('c', SANNE, 20, 'drei')])

      await controlOf(wrapper, 'b')!.trigger('click')
      await settle()
      expect(texts(wrapper)).toEqual(['eins', 'drei'])
      await closeButton(stack)!.trigger('click')
      await vi.waitFor(() => expect(texts(wrapper)).toEqual(['eins', 'Gelöscht', 'drei']))

      expect(served.deletes).toEqual(['b'])
      expect(wrapper.findAll('time')).toHaveLength(1)
      expect(wrapper.findAll('b')).toHaveLength(1)
      expect(controlOf(wrapper, 'b')).toBeUndefined()
      expect(controls(wrapper)).toHaveLength(2)
    })

    it('shows the line once when the room\'s chat.deleted comes before the answer, and when it comes after', async () => {
      const first = await mountDeleting([live('a', SANNE, 0, 'eins')])
      await controlOf(first.wrapper, 'a')!.trigger('click')
      await settle()
      first.send({ type: 'chat.deleted', id: 'a', deletedBy: 'writer' })
      await settle()
      await closeButton(first.stack)!.trigger('click')
      await vi.waitFor(() => expect(first.served.deletes).toEqual(['a']))
      await settle()
      expect(texts(first.wrapper)).toEqual(['Gelöscht'])

      const second = await mountDeleting([live('a', SANNE, 0, 'eins')])
      await controlOf(second.wrapper, 'a')!.trigger('click')
      await settle()
      await closeButton(second.stack)!.trigger('click')
      await vi.waitFor(() => expect(texts(second.wrapper)).toEqual(['Gelöscht']))
      second.send({ type: 'chat.deleted', id: 'a', deletedBy: 'writer' })
      await settle()
      expect(texts(second.wrapper)).toEqual(['Gelöscht'])
    })

    describe('chat.deleted from the room', () => {
      it('turns another writer\'s shown Message into „Vom Host gelöscht“ or „Gelöscht“ in place, group and name line kept, without a rise', async () => {
        const { wrapper, send } = await mountDeleting([live('a', LARSI, 0, 'eins'), live('b', LARSI, 10, 'zwei'), live('c', LARSI, 20, 'drei')])
        expect(texts(wrapper)).toEqual(['eins', 'zwei', 'drei'])

        send({ type: 'chat.deleted', id: 'b', deletedBy: 'host' })
        send({ type: 'chat.deleted', id: 'c', deletedBy: 'writer' })
        await settle()

        expect(texts(wrapper)).toEqual(['eins', 'Vom Host gelöscht', 'Gelöscht'])
        expect(wrapper.findAll('b')).toHaveLength(1)
        expect(wrapper.findAll('time')).toHaveLength(1)
        expect(animated).toHaveLength(0)
      })

      it('shows nothing for an id it does not hold, keeps the first deleter of a Message that is deleted already, and remembers the unknown id for its Message', async () => {
        const { wrapper, send } = await mountDeleting([live('a', LARSI, 0, 'eins'), gone('b', LARSI, 10, 'host')])

        send({ type: 'chat.deleted', id: 'zzz', deletedBy: 'host' })
        send({ type: 'chat.deleted', id: 'b', deletedBy: 'writer' })
        await settle()
        expect(texts(wrapper)).toEqual(['eins', 'Vom Host gelöscht'])

        // The Message of the unknown id arrives later, by the room: it comes as its line (#848).
        send({ type: 'chat.added', message: live('zzz', LARSI, 20, 'spät') })
        await settle()
        expect(texts(wrapper)).toEqual(['eins', 'Vom Host gelöscht', 'Vom Host gelöscht'])
      })

      // A delete that came before its Message (#848, review Q1): the room announces it while a page is on its way, or before the `chat.added` it follows.
      it('shows the line, never the text, for a delete the room announced while the first read was on its way', async () => {
        const { wrapper, send, release } = await mountChat([live('a', LARSI, 0, 'geheim'), live('b', LARSI, 10, 'bleibt')], { hold: true })

        send({ type: 'chat.deleted', id: 'a', deletedBy: 'host' })
        release()
        await vi.waitFor(() => expect(texts(wrapper)).toHaveLength(2))

        expect(texts(wrapper)).toEqual(['Vom Host gelöscht', 'bleibt'])
        expect(wrapper.text()).not.toContain('geheim')
      })

      it('shows the line, never the text, for a delete the room announced before „Ältere laden“ answered', async () => {
        const all = ['a', 'b', 'c', 'd', 'e'].map((id, index) => live(id, LARSI, index * 10, `geheim ${id}`))
        const { wrapper, send, served } = await mountChat(all, { pageSize: 2 })
        expect(texts(wrapper)).toEqual(['geheim d', 'geheim e'])
        let release = () => {}
        served.hold = new Promise<void>((resolve) => {
          release = resolve
        })

        await buttonNamed(wrapper, 'Ältere laden')!.trigger('click')
        await vi.waitFor(() => expect(served.reads).toBe(2))
        send({ type: 'chat.deleted', id: 'c', deletedBy: 'writer' })
        release()
        await vi.waitFor(() => expect(texts(wrapper)).toHaveLength(4))

        expect(texts(wrapper)).toEqual(['geheim b', 'Gelöscht', 'geheim d', 'geheim e'])
        expect(wrapper.text()).not.toContain('geheim c')
      })

      it('shows the line, never the text, for a delete that arrives before its chat.added, and the line does not rise', async () => {
        const { wrapper, send } = await mountChat([live('a', LARSI, 0, 'eins')])

        send({ type: 'chat.deleted', id: 'b', deletedBy: 'host' })
        send({ type: 'chat.added', message: live('b', LARSI, 10, 'geheim') })
        await settle()

        expect(texts(wrapper)).toEqual(['eins', 'Vom Host gelöscht'])
        expect(wrapper.text()).not.toContain('geheim')
        expect(animated).toHaveLength(0)
      })

      it('keeps a pending Message hidden through a re-read that brings it again, and the undo shows it', async () => {
        const { wrapper, stack, state, served } = await mountDeleting([live('a', SANNE, 0, 'meins'), live('b', LARSI, 10, 'deins')])
        await controlOf(wrapper, 'a')!.trigger('click')
        await settle()

        state.value = 'closed'
        await settle()
        state.value = 'open'
        await vi.waitFor(() => expect(served.reads).toBe(2))
        await settle()
        expect(texts(wrapper)).toEqual(['deins'])

        await undoButton(stack)!.trigger('click')
        await settle()
        expect(texts(wrapper)).toEqual(['meins', 'deins'])
        expect(served.reads).toBe(2)
      })

      it('does not unhide a pending Message when the room says it is deleted', async () => {
        const { wrapper, send } = await mountDeleting([live('a', SANNE, 0, 'meins')])
        await controlOf(wrapper, 'a')!.trigger('click')
        await settle()

        send({ type: 'chat.deleted', id: 'a', deletedBy: 'writer' })
        await settle()

        expect(texts(wrapper)).toEqual([])
      })
    })

    it('keeps an outgoing line and a pending delete through a re-read that replaces the held Messages (#848)', async () => {
      pinIds(ID)
      const all = ['a', 'b', 'c', 'd', 'e'].map((id, index) => live(id, SANNE, index * 10))
      const { wrapper, stack, state, served } = await mountDeleting(all, { pageSize: 2 })
      await controlOf(wrapper, 'e')!.trigger('click')
      served.holdPost()
      await write(wrapper, 'Hallo')
      await vi.waitFor(() => expect(served.posts).toHaveLength(1))
      expect(texts(wrapper)).toEqual(['text d', 'Hallo'])

      served.all = [...all, ...['f', 'g', 'h', 'i'].map((id, index) => live(id, LARSI, 50 + index * 10))]
      state.value = 'closed'
      await settle()
      state.value = 'open'
      await vi.waitFor(() => expect(served.reads).toBe(2))
      await settle()

      // The page replaced what was held; the line the page sent is still there, and so is the toast of the delete, which is sent when it ends.
      expect(texts(wrapper)).toEqual(['text h', 'text i', 'Hallo'])
      expect(wrapper.find(`[data-message-id="${ID}"]`).attributes('data-outgoing-state')).toBe('sending')
      expect(served.deletes).toEqual([])
      await closeButton(stack)!.trigger('click')
      await vi.waitFor(() => expect(served.deletes).toEqual(['e']))
    })

    it('keeps the undo of each of two deletes in a row: the first „Rückgängig“ restores the first only, the second ends and sends its id only', async () => {
      const { wrapper, stack, served } = await mountDeleting([live('a', SANNE, 0, 'eins'), live('b', SANNE, 10, 'zwei')])

      await controlOf(wrapper, 'a')!.trigger('click')
      await controlOf(wrapper, 'b')!.trigger('click')
      await settle()
      expect(stack.findAll('[role="status"]')).toHaveLength(2)
      expect(texts(wrapper)).toEqual([])

      await undoButton(stack)!.trigger('click')
      await settle()
      expect(texts(wrapper)).toEqual(['eins'])
      expect(stack.findAll('[role="status"]')).toHaveLength(1)

      await closeButton(stack)!.trigger('click')
      await vi.waitFor(() => expect(texts(wrapper)).toEqual(['eins', 'Gelöscht']))
      expect(served.deletes).toEqual(['b'])
    })

    // The Host deletes any Message (#764, spec #719 § A): her control is on every live Message, her own included, and a Member's delete runs the same flow as an own one.
    describe('the Host deletes any (#764)', () => {
      const HOST = KITTY
      const three = () => [live('a', SANNE, 0, 'eins'), live('b', LARSI, 10, 'zwei'), live('c', SANNE, 20, 'drei')]
      const labels = (wrapper: Mounted['wrapper']) => wrapper.findAll('button[aria-label^="Nachricht"]').map(control => control.attributes('aria-label'))

      it('gives the Host a control on every live Message, her own and a Member\'s, and none on a deleted one', async () => {
        const { wrapper } = await mountDeleting([live('a', SANNE, 0, 'von Sanne'), live('b', KITTY, 10, 'vom Host'), live('c', LARSI, 20, 'von Larsi'), gone('d', LARSI, 30, 'host')], { viewerId: HOST })

        expect(labels(wrapper)).toEqual(['Nachricht von Sanne löschen', 'Nachricht von Kitty löschen', 'Nachricht von Larsi löschen'])
        expect(controlOf(wrapper, 'd')).toBeUndefined()
        for (const control of controls(wrapper)) {
          expect(control.attributes('type')).toBe('button')
          expect(control.attributes('tabindex')).toBeUndefined()
        }
      })

      it('hides a Member\'s Message at once on the Host\'s click, sends it once when the toast ends, and then reads „Vom Host gelöscht“ in place', async () => {
        const { wrapper, stack, served } = await mountDeleting(three(), { viewerId: HOST })

        await controlOf(wrapper, 'b')!.trigger('click')
        await settle()
        expect(texts(wrapper)).toEqual(['eins', 'drei'])
        expect(served.deletes).toEqual([])

        await closeButton(stack)!.trigger('click')
        await vi.waitFor(() => expect(served.deletes).toEqual(['b']))
        await settle()
        expect(texts(wrapper)).toEqual(['eins', 'Vom Host gelöscht', 'drei'])
      })

      it('puts a Member\'s Message back with its control and an error toast when the call fails', async () => {
        const { wrapper, stack, served } = await mountDeleting(three(), { viewerId: HOST })
        served.deleteAnswer = 'server-error'

        await controlOf(wrapper, 'b')!.trigger('click')
        await settle()
        await closeButton(stack)!.trigger('click')

        await vi.waitFor(() => expect(texts(wrapper)).toEqual(['eins', 'zwei', 'drei']))
        expect(controlOf(wrapper, 'b')).toBeDefined()
        await vi.waitFor(() => expect(stack.get('[role="alert"]').text()).toContain('Konnte nicht speichern. Nochmal versuchen?'))
      })
    })
  })

  describe('the writers who are no Member (0.21-9, #916)', () => {
    const GONE = 'u-gone'
    const DREIER = 'u-dreier'
    const writersBy: Record<string, WriterView> = {
      [GONE]: { name: '', image: null, deleted: true },
      [DREIER]: { name: 'Dreier', image: 'https://example.com/dreier.png' },
    }
    const labels = (wrapper: Mounted['wrapper']) => wrapper.findAll('button[aria-label^="Nachricht"]').map(control => control.attributes('aria-label'))

    it('gives a Member no control on a Message of a writer who is no Member', async () => {
      const { wrapper } = await mountChat([live('a', GONE, 0, 'Boo')], { viewerId: LARSI, writers: writersBy })

      expect(labels(wrapper)).toEqual([])
    })

    it('reads its newest page again when a Member leaves the Members, and shows their Messages as „Gelöschtes Konto“ with the neutral picture, never „?“ (0.21-18, #990)', async () => {
      const { wrapper, served } = await mountChat([live('a', SANNE, 0, 'Hallo'), gone('b', SANNE, 30, 'writer')], { viewerId: KITTY })
      expect(wrapper.find('b').text()).toBe('Sanne')

      served.writers[SANNE] = { name: '', image: null, deleted: true }
      await wrapper.setProps({ members: members.filter(member => member.id !== SANNE) })
      await vi.waitFor(() => expect(served.reads).toBe(2))
      await vi.waitFor(() => expect(wrapper.find('b').text()).toBe('Gelöschtes Konto'))

      const avatar = wrapper.findComponent(UserAvatar)
      expect(avatar.props('deleted')).toBe(true)
      expect(avatar.find('svg').exists()).toBe(true)
      expect(avatar.find('img').exists()).toBe(false)
      expect(wrapper.text()).not.toContain('?')
      expect(texts(wrapper)).toEqual(['Hallo', 'Gelöscht'])
    })

    // A finished Event keeps a Deleted User's Seat (ADR 0013, amendment of 2026-11-20): no id leaves the list, the Member turns `deleted` (0.21-20, #992).
    it('reads its newest page again when a Member turns deleted and stays in the Members, and shows their Messages as „Gelöschtes Konto“ (0.21-20, #992)', async () => {
      const { wrapper, served } = await mountChat([live('a', SANNE, 0, 'Hallo'), gone('b', SANNE, 30, 'writer')], { viewerId: KITTY })
      expect(wrapper.find('b').text()).toBe('Sanne')

      served.writers[SANNE] = { name: '', image: null, deleted: true }
      await wrapper.setProps({ members: members.map(member => member.id === SANNE ? { ...member, name: '', image: null, deleted: true as const } : member) })
      await vi.waitFor(() => expect(served.reads).toBe(2))
      await vi.waitFor(() => expect(wrapper.find('b').text()).toBe('Gelöschtes Konto'))
      expect(wrapper.text()).not.toContain('Sanne')
    })

    it('reads nothing when the Members change without losing one', async () => {
      const { wrapper, served } = await mountChat([live('a', SANNE, 0)])

      const joined = [...members, memberView({ id: 'u-neu', name: 'Neu', zone: 'stands' })]
      await wrapper.setProps({ members: joined })
      await settle()
      await wrapper.setProps({ members: [...joined].reverse() })
      await settle()

      expect(served.reads).toBe(1)
    })
  })
})
