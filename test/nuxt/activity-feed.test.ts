import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { getQuery } from 'h3'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ActivityFeed from '~/components/chat/ActivityFeed.vue'
import type { FeedSession } from '~/utils/chat/activity'
import type { ActivityEntry, ActivityPage } from '~~/shared/activity'
import { envelope, type RoomMessage } from '~~/shared/realtime'

// The Activity feed (#159, spec #153 § Activity feed): it loads the first page from the feed endpoint, adds what the
// room sends at once, keeps an entry once, and loads older entries on request. The room is a fake that the test sends
// messages on (the component asks for `on` and `state` only).
const sanne = { id: 'u-sanne', name: 'Sanne' }
let testNumber = 0

function entry(id: string, minutesAgo: number, extra: Partial<ActivityEntry> = {}): ActivityEntry {
  return { id, at: new Date(Date.now() - minutesAgo * 60_000).toISOString(), actor: sanne, people: {}, games: {}, type: 'member_joined', params: {}, ...extra } as ActivityEntry
}

/** A feed endpoint for one test: pages by `before`, newest first, `limit` entries; counts its reads. */
function serveFeed(all: ActivityEntry[], { pageSize = 50 }: { pageSize?: number } = {}) {
  testNumber += 1
  const slug = `feed-${testNumber}`
  const served = { reads: 0, failing: false }
  registerEndpoint(`/api/e/${slug}/activity`, {
    method: 'GET',
    handler: (event) => {
      served.reads += 1
      if (served.failing) throw createError({ statusCode: 500 })
      const newestFirst = [...all].reverse()
      const { before } = getQuery(event)
      const start = typeof before === 'string' ? newestFirst.findIndex(item => item.id === before) + 1 : 0
      const entries = newestFirst.slice(start, start + pageSize)
      const next = start + pageSize < newestFirst.length ? entries[entries.length - 1]!.id : null
      return { entries, next } satisfies ActivityPage
    },
  })
  return { slug, served }
}

/** The room as the feed uses it: `on` registers a handler, `send` plays a message to it; `state` is the connection. */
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
    send(message: RoomMessage | Record<string, unknown>) {
      for (const handler of handlers.get(message.type as string) ?? []) handler(envelope(message as RoomMessage, Date.now()))
    },
    state,
  }
}

const settle = () => new Promise(resolve => setTimeout(resolve))

async function mountFeed(all: ActivityEntry[], options: { pageSize?: number, sessions?: FeedSession[], nextNumber?: number | null } = {}) {
  const feed = serveFeed(all, options)
  const live = fakeRoom()
  const wrapper = await mountSuspended(ActivityFeed, { props: { slug: feed.slug, room: live.room, sessions: options.sessions, nextNumber: options.nextNumber } })
  await vi.waitFor(() => expect(feed.served.reads).toBeGreaterThan(0))
  await settle()
  return { ...feed, ...live, wrapper }
}

const lines = (wrapper: Awaited<ReturnType<typeof mountFeed>>['wrapper']) => wrapper.findAll('[role="log"] li').map(item => item.text())

describe('ActivityFeed', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  describe('an ended membership (0.21-18, #990)', () => {
    const marked = (id: string, minutesAgo: number) => entry(id, minutesAgo, { actor: { id: 'u-sanne', name: '' }, deleted: ['u-sanne'] })

    async function mountWithMembers(all: ActivityEntry[], memberIds: string[]) {
      const feed = serveFeed(all)
      const live = fakeRoom()
      const wrapper = await mountSuspended(ActivityFeed, { props: { slug: feed.slug, room: live.room, memberIds } })
      await vi.waitFor(() => expect(feed.served.reads).toBeGreaterThan(0))
      await settle()
      return { ...feed, ...live, wrapper }
    }

    it('reads the first page again when a Member leaves the Members, and the entry the server now marks replaces the held one; a held entry the page lacks stays', async () => {
      const all = [entry('old', 9, { actor: { id: 'u-larsi', name: 'Larsi' } }), entry('a', 3)]
      const { wrapper, served } = await mountWithMembers(all, ['u-sanne', 'u-larsi'])
      expect(lines(wrapper)[1]).toContain('Sanne ist dem Event beigetreten')

      // The server answers a later read with the person marked, and with a page that no longer reaches the oldest entry.
      all.splice(0, all.length, marked('a', 3))
      await wrapper.setProps({ memberIds: ['u-larsi'] })
      await vi.waitFor(() => expect(served.reads).toBe(2))
      await vi.waitFor(() => expect(lines(wrapper).join('\n')).toContain('Gelöschtes Konto ist dem Event beigetreten'))

      expect(lines(wrapper)).toHaveLength(2)
      expect(lines(wrapper)[0]).toContain('Larsi ist dem Event beigetreten')
      expect(wrapper.text()).not.toContain('Sanne')
    })

    it('reads nothing when the Members change without losing one', async () => {
      const { wrapper, served } = await mountWithMembers([entry('a', 3)], ['u-sanne'])

      await wrapper.setProps({ memberIds: ['u-sanne', 'u-larsi'] })
      await settle()
      await wrapper.setProps({ memberIds: ['u-larsi', 'u-sanne'] })
      await settle()

      expect(served.reads).toBe(1)
    })
  })

  it('adds an entry the room sends at once, without reading the feed again', async () => {
    const { wrapper, served, send } = await mountFeed([entry('a', 3)])
    const reads = served.reads

    send({ type: 'activity.added', entry: entry('b', 0, { actor: { id: 'u-larsi', name: 'Larsi' } }) })
    await settle()

    expect(lines(wrapper)).toHaveLength(2)
    expect(lines(wrapper)[1]).toContain('Larsi ist dem Event beigetreten')
    expect(served.reads).toBe(reads)
  })

  it('shows an entry once when the room and the feed both bring it', async () => {
    const { wrapper, send, state, served } = await mountFeed([entry('a', 3), entry('b', 2)])
    const reads = served.reads

    send({ type: 'activity.added', entry: entry('b', 2) })
    send({ type: 'activity.added', entry: entry('b', 2) })
    await settle()
    expect(lines(wrapper)).toHaveLength(2)

    // A reconnect reads the first page again, which overlaps what is shown.
    state.value = 'closed'
    await settle()
    state.value = 'open'
    await vi.waitFor(() => expect(served.reads).toBe(reads + 1))
    await settle()
    expect(lines(wrapper)).toHaveLength(2)
  })

  it('ignores a message that is no entry', async () => {
    const { wrapper, send } = await mountFeed([entry('a', 3)])

    send({ type: 'activity.added' })
    send({ type: 'activity.added', entry: { id: 'x' } })
    await settle()

    expect(lines(wrapper)).toHaveLength(1)
  })

  it('loads older entries on „Ältere laden“ in front of the newer ones, while the feed has more', async () => {
    const all = [entry('a', 5, { actor: { id: 'u-larsi', name: 'Larsi' } }), entry('b', 4), entry('c', 3), entry('d', 2)]
    const { wrapper } = await mountFeed(all, { pageSize: 2 })
    expect(lines(wrapper)).toHaveLength(2)

    const older = wrapper.findAll('button').find(button => button.text() === 'Ältere laden')
    expect(older).toBeDefined()
    await older!.trigger('click')
    await vi.waitFor(() => expect(lines(wrapper)).toHaveLength(4))

    expect(lines(wrapper)[0]).toContain('Larsi')
    expect(wrapper.findAll('button').find(button => button.text() === 'Ältere laden')).toBeUndefined()
  })

  it('says so when the feed could not be loaded, and tries again on request', async () => {
    const feed = serveFeed([entry('a', 3)])
    feed.served.failing = true
    const live = fakeRoom()
    const wrapper = await mountSuspended(ActivityFeed, { props: { slug: feed.slug, room: live.room } })
    await vi.waitFor(() => expect(wrapper.text()).toContain('Die Aktivität konnte nicht geladen werden.'))

    feed.served.failing = false
    await wrapper.findAll('button').find(button => button.text() === 'Nochmal versuchen')!.trigger('click')

    await vi.waitFor(() => expect(lines(wrapper)).toHaveLength(1))
    expect(wrapper.text()).not.toContain('konnte nicht geladen')
  })
})
