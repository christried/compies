<script setup lang="ts">
import { Armchair, Hand, Hourglass, UserMinus } from '@lucide/vue'
import type { MoveTarget } from '~/components/common/MoveToMenuList.vue'
import { formatScreen, reasonKey } from '~/utils/common/api-error'
import { colourName, placeFromKey, placeKey, placeNameAt, seatStateLabel, teamName } from '~/utils/board/board'
import { startedIn, unevenNoticeIn, type EventPageState } from '~/utils/event/event-page'
import { fade, glide, pop } from '~/utils/common/motion'
import { shownPerson } from '~/utils/common/shown-person'
import { teamsText } from '~/utils/setup/settings-summary'
import { countSeats, movesBySwap, moveRejection, type Place } from '~~/shared/board'
import type { EmoteId } from '~~/shared/emote'
import type { BoardTeam, MemberView, RemovedMember } from '~~/shared/event'
import { isFfa, type EventSettings } from '~~/shared/settings'
import { PadlockIcon, PawnsIcon } from '~/utils/common/memphis-icons'

// The Game board (#160, GLOSSARY: Game board, 02-components § GameBoard, 11-event-seite § GameBoard): the teams and the
// Stands (one zone, #437), and where everybody sits. A Player moves themselves, the Host anyone: by dragging (pointer events,
// a long press on touch), or from the keyboard through the MoveToMenu. An own move shows at once and glides home with
// a toast when the server refuses it; somebody else's move arrives through the room (`member.moved`) and glides in (#208).
// Four phases: `setup` (an Event without settings has no teams), `poll` (no Session has a Date: Players cannot take a
// team yet), `open` (Team choice is open) and `running` (the first Session has started, #164: teams are locked for
// Players, their Team word stays open (#438), the Stands stay free, the Host moves anyone). Avatars are keyed by user id, so the refetch that follows a move keeps the
// glide going. The room comes from the Event page: one socket per page. In free-for-all (#1056, ADR 0021) the same rules hold with one Seat per Party: the Seats
// stand in one zone (SeatZone) beside the Stands, each named by its colour („Slot Rot“), there is no Team word, and the texts take their free-for-all form.
// There the Host puts somebody onto a taken Seat too (#1120): the two change Seats, or the Seat's Player goes to the Stands.
const props = withDefaults(defineProps<{
  slug: string
  members: MemberView[]
  teams: BoardTeam[]
  settings: EventSettings | null
  teamChoiceOpen: boolean
  /**
   * The page's state (`pageState.kind`, #166), from which the board takes whether the first Session has started (#164)
   * and which notices it says: the locked one only while a Session runs (between Sessions the page's own notice says
   * it), the uneven one until a Session runs or every Session is over (#237, review 1.4 N11; one prop, because the
   * three facts are one).
   */
  pageKind: EventPageState['kind']
  viewerId: string
  isHost: boolean
  room: Pick<ReturnType<typeof useEventRoom>, 'on'>
  /** Whether somebody is online in the room (#162); undefined while presence is not known (no dots then). */
  online?: (userId: string) => boolean | undefined
}>(), { online: undefined })
const emit = defineEmits<{
  /** A tap on one of the Emote buttons at the board's bottom-left (#668): the page sends it to the room. */
  emote: [emote: EmoteId]
}>()

const { t } = useI18n()
const { toast } = useToast()
const root = useTemplateRef<HTMLElement>('root')
const slug = toRef(() => props.slug)

/** The first Session has started (#164): from the page's state, every one but the two before the first start. */
const started = computed(() => startedIn(props.pageKind))
const phase = computed<'setup' | 'poll' | 'open' | 'running'>(() => (props.settings === null ? 'setup' : started.value ? 'running' : props.teamChoiceOpen ? 'open' : 'poll'))

/** Free-for-all (#1056): Parties of one Player, each on its Seat. */
const ffa = computed(() => isFfa(props.settings))
/** The screen the refusals are worded for: free-for-all has its own words for Seats (api-error.ts). */
const screen = computed(() => formatScreen(props.settings))
const colourOf = (position: number) => colourName(position, t)
const { nameOf: partyName } = useParties(() => props.teams)
// A place's name as it is shown (`placeNameAt`): a team's Party name, a Seat's label („Slot Rot“).
const nameOfTeam = (position: number) => placeNameAt(position, ffa.value, partyName, t)
// The names the board shows are the shown ones: a Deleted User reads „Gelöschtes Konto“ (#915, shownPerson).
const nameOf = (userId: string) => {
  const member = props.members.find(item => item.id === userId)
  return member ? shownPerson(member, t).name : ''
}
// Where everybody is drawn (useBoardPlaces): the server's place, under the moves other people made and the moves this viewer is making.
const places = useBoardPlaces({ slug, members: () => props.members, room: props.room, refresh: () => refreshEvent(props.slug), people: { nameOf, teamName: nameOfTeam, screen: () => screen.value } })

const people = computed(() => props.members.map(member => ({ ...member, ...shownPerson(member, t), place: places.placeOf(member.id) })))
const seats = computed(() => countSeats(people.value.map(person => person.place)))
const currentPlace = (userId: string): Place => places.placeOf(userId)
const inPlace = (place: Place) => people.value.filter(person => placeKey(person.place) === placeKey(place))
const whereText = (place: Place) => (place.zone === 'team' ? nameOfTeam(place.team) : t('board.stands'))

/** Why the viewer cannot put this Member there (`moveRejection`, the server's rule), or null. A taken Seat the Host may swap into is no reason. */
function rejectionFor(userId: string, to: Place) {
  return swapFor(userId, to) ? null : ruleFor(userId, to)
}

/** The Player a move of this Member to `to` puts in their place (#1120, `movesBySwap`), and where it puts them; null for a move to a free place. */
function swapFor(userId: string, to: Place) {
  const player = to.zone === 'team' ? playerOn(to.team) : null
  return player && movesBySwap({ actorIsHost: props.isHost, ffa: ffa.value }, ruleFor(userId, to)) ? { player, from: currentPlace(userId) } : null
}

function ruleFor(userId: string, to: Place) {
  return moveRejection({
    actorId: props.viewerId,
    actorIsHost: props.isHost,
    userId,
    from: currentPlace(userId),
    to,
    settings: props.settings,
    teamChoiceOpen: props.teamChoiceOpen,
    started: started.value,
    seats: seats.value,
  })
}

// The slots of a team read „Zu“ (poll) or „Gesperrt“ (running) while the viewer cannot move into a team; the Host always can (#160, #164).
const lockReason = computed(() => {
  if (props.isHost) return null
  if (phase.value === 'poll') return t(reasonKey('team_choice_closed', screen.value))
  return phase.value === 'running' ? t(reasonKey('teams_locked', screen.value)) : null
})

/** Whether the viewer sits in a team (the running notice tells them their seat is fixed). */
const inTeam = computed(() => currentPlace(props.viewerId).zone === 'team')
const runningNotice = computed(() => {
  const key = props.isHost ? 'board.notice.runningHost' : inTeam.value ? 'board.notice.runningPlayer' : 'board.notice.running'
  return ffa.value && !props.isHost ? `${key}Ffa` : key
})

const live = ref('')
const announce = (text: string) => void (live.value = text)
const freeIn = (team: number) => Math.max((props.settings?.teamSize ?? 0) - (seats.value[team] ?? 0), 0)

function personEl(userId: string): HTMLElement | null {
  return root.value?.querySelector<HTMLElement>(`[data-user-id="${userId}"]`) ?? null
}

// The board's three sounds (#742, spec #718) are asked for in three places and nowhere else, each entered only by this device's User acting (the Host
// moving another Member is the same act): the pick-up of the drag, the answer `requestMove` awaits and the release over no place. An avatar that
// moves because of somebody else's move or a refetch (the room's `member.moved`, the `members` prop, the layout watch below) asks for nothing.
const playCue = useImmediateCue()

const { plan, countsWins } = usePairingPlan()

/**
 * The key of a swap's text: once the Event has started it says what becomes of the points. They go with two Players who swap and stay on the Seat for somebody from the Stands (ADR 0021).
 * In a Tournament bracket (#693) it is the games won and the place in the tree.
 */
const withPoints = (key: 'board.swapped' | 'board.replaced' | 'board.swapNote' | 'board.replaceNote') => (!started.value ? key : countsWins.value ? `${key}Bracket` : `${key}Started`)

/**
 * Whether a move puts this Member onto a free Seat whose Party has already played (ADR 0021): they take over what it has, and from another Seat they
 * leave their own behind. Null for any other move, and before the Event has started, when a Seat holds nothing yet.
 */
function takeoverFor(userId: string, to: Place) {
  if (!ffa.value || !started.value || to.zone !== 'team' || playerOn(to.team) || rejectionFor(userId, to)) return null
  return { from: currentPlace(userId) }
}
const takeoverKey = <Key extends 'board.took' | 'board.takeNote'>(key: Key, from: Place) => `${key}${from.zone === 'team' ? 'Leaving' as const : '' as const}${countsWins.value ? 'Bracket' as const : 'Started' as const}` as const

/** Moves somebody, from a drop or from the menu: drawn at once, announced and heard when the server took it, heard bouncing when it did not. */
async function requestMove(userId: string, to: Place) {
  if (rejectionFor(userId, to)) return
  const swap = swapFor(userId, to)
  const takeover = takeoverFor(userId, to)
  const taken = places.move(userId, to, swap && { from: swap.from, other: swap.player.id })
  if (await taken) {
    if (swap && to.zone === 'team') {
      const names = { name: nameOf(userId), color: colourOf(to.team), other: swap.player.name }
      announce(swap.from.zone === 'team' ? t(withPoints('board.swapped'), { ...names, otherColor: colourOf(swap.from.team) }) : t(withPoints('board.replaced'), names))
    }
    else if (takeover && to.zone === 'team') {
      const names = { name: nameOf(userId), color: colourOf(to.team), otherColor: takeover.from.zone === 'team' ? colourOf(takeover.from.team) : '' }
      announce(t(takeoverKey('board.took', takeover.from), names))
    }
    else if (ffa.value && to.zone === 'team') announce(t('board.movedSeat', { name: nameOf(userId), color: colourOf(to.team) }))
    else announce(t(to.zone === 'team' ? 'board.movedTeam' : 'board.movedStands', { name: nameOf(userId), team: to.zone === 'team' ? nameOfTeam(to.team) : '' }))
    playCue('drag-snap')
  }
  else playCue('drag-reject')
}

const drag = useBoardDrag({
  canDrag: userId => props.isHost || userId === props.viewerId,
  zoneAt(x, y) {
    for (const zone of root.value?.querySelectorAll<HTMLElement>('[data-drop-zone]') ?? []) {
      const rect = zone.getBoundingClientRect()
      if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return zone.dataset.dropZone ?? null
    }
    return null
  },
  pickedUp: () => playCue('drag-pick'),
  accepts(userId, key) {
    const to = placeFromKey(key)
    return to !== null && rejectionFor(userId, to) === null
  },
  drop(userId, key) {
    const to = placeFromKey(key)
    if (to) void requestMove(userId, to)
  },
  async release(userId) {
    // Let go anywhere else (Escape, a cancelled pointer and a drop on their own place too): the person was lifted off their place and glides back to it.
    playCue('drag-reject')
    announce(t('board.cancelled'))
    const element = personEl(userId)
    if (!element) return
    const from = element.getBoundingClientRect()
    await nextTick()
    glide(element, from, element.getBoundingClientRect(), 'bounce')
  },
})

watch(drag.overZone, (key) => {
  const place = placeFromKey(key ?? undefined)
  if (place?.zone === 'team' && ffa.value) announce(dropLabel(place))
  else if (place?.zone === 'team') announce(t('board.zoneAria', { name: nameOfTeam(place.team), n: freeIn(place.team), size: props.settings?.teamSize ?? 0 }))
  else if (place) announce(whereText(place))
})

// A change of anyone's place glides their avatar from the old slot to the new one (Flip). The pre-flush watcher sees the
// old layout, the post-flush one the new; the avatars are found by user id because each zone draws its own element.
// Whoever's place changed lands with a pop (04-motion § Avatar, #208), the own drop as much as somebody else's; a refused
// move bounces home without a second pop, and people who only shift because others moved glide without a pop. A move
// the room announced and the refetch never confirmed goes back after HEARD_MS the same way: the place changes, the glide runs.
const layout = computed(() => people.value.map(person => `${person.id}:${placeKey(person.place)}`).join('|'))
const placesOf = (list: typeof people.value) => new Map(list.map(person => [person.id, placeKey(person.place)] as const))
// The places the board last drew: a landing is a place that differs from them.
let placesShown = placesOf(people.value)
let before = new Map<string, DOMRect>()
const measure = () => new Map([...(root.value?.querySelectorAll<HTMLElement>('[data-user-id]') ?? [])].map(element => [element.dataset.userId ?? '', element.getBoundingClientRect()]))
watch(layout, () => void (before = measure()), { flush: 'pre' })
watch(layout, () => {
  const placesNow = placesOf(people.value)
  for (const element of root.value?.querySelectorAll<HTMLElement>('[data-user-id]') ?? []) {
    const id = element.dataset.userId ?? ''
    const from = before.get(id)
    const bounced = places.bounced.has(id)
    const landed = placesShown.has(id) && placesShown.get(id) !== placesNow.get(id)
    if (from) glide(element, from, element.getBoundingClientRect(), bounced ? 'bounce' : 'glide')
    if (landed) {
      // Under reduced motion neither the glide nor the pop runs: whoever took a new place, by their own move, somebody
      // else's, a bounce-back or a heard move the refetch never confirmed, fades in there instead (#237).
      fade(element)
      if (!bounced) pop(element)
    }
    places.bounced.delete(id)
  }
  before = new Map()
  placesShown = placesNow
}, { flush: 'post' })

// Everything a person on the board is bound to, the same in every zone: what it shows, and the pointer, click and menu handlers.
function personBindings(person: (typeof people.value)[number]) {
  const held = drag.dragging.value?.userId === person.id ? drag.dragging.value : null
  return {
    userId: person.id,
    name: person.name,
    image: person.image,
    deleted: person.deleted,
    isHost: person.isHost,
    you: person.id === props.viewerId,
    team: person.place.zone === 'team' ? person.place.team : null,
    where: whereText(person.place),
    lifted: held !== null,
    online: props.online?.(person.id),
    menuOpen: menu.value?.userId === person.id,
    draggable: props.isHost || person.id === props.viewerId,
    style: held ? { transform: `translate(${held.dx}px, ${held.dy}px)` } : undefined,
    onPointerdown: (event: PointerEvent) => drag.start(event, person.id),
    onClick: (event: MouseEvent) => openMenu(event, person.id),
    onContextmenu: (event: Event) => event.preventDefault(),
  }
}

// The MoveToMenu.
const menu = ref<{ userId: string, anchor: HTMLElement } | null>(null)

function openMenu(event: MouseEvent, userId: string) {
  if (drag.wasDragged()) return
  menu.value = { userId, anchor: event.currentTarget as HTMLElement }
}

function targetFor(place: Place, label: string, extra: Partial<MoveTarget>): MoveTarget {
  const rejection = menu.value ? rejectionFor(menu.value.userId, place) : null
  return { key: placeKey(place), label, reason: rejection ? t(reasonKey(rejection, screen.value)) : null, ...extra }
}

/** Who sits on a Seat (free-for-all); null while it is free. */
const playerOn = (position: number) => inPlace({ zone: 'team', team: position })[0] ?? null
/** A Seat as assistive technology hears it: „Slot Rot, frei“ or „Slot Rot: Kitty“. */
const seatLabel = (position: number) => seatStateLabel(position, playerOn(position)?.name ?? null, t)

/** A Seat with somebody held over it, for assistive technology: its label, on a taken one what letting go does (#1120), on a free one what they take over. */
function dropLabel(place: Extract<Place, { zone: 'team' }>) {
  const swap = drag.dragging.value ? swapFor(drag.dragging.value.userId, place) : null
  if (swap) return `${t('board.seat', { color: colourOf(place.team) })}: ${swapNote(swap)}`
  const note = drag.dragging.value ? takeoverNote(drag.dragging.value.userId, place) : undefined
  return note ? `${seatLabel(place.team)}. ${note}` : seatLabel(place.team)
}

/** What becomes of the Player on the Seat: „Tauscht mit Bo“, or „Bo geht auf die Tribüne“; once the Event has started, of the points too. */
const swapNote = ({ player, from }: { player: { name: string }, from: Place }) => t(withPoints(from.zone === 'team' ? 'board.swapNote' : 'board.replaceNote'), { name: player.name })

/** What somebody who moves onto a free Seat takes over: „Übernimmt die Punkte von diesem Slot“; undefined while there is nothing to take. */
function takeoverNote(userId: string, place: Place) {
  const takeover = takeoverFor(userId, place)
  return takeover ? t(takeoverKey('board.takeNote', takeover.from)) : undefined
}

/**
 * A Seat in the MoveToMenu (hand-off 23 § A): „Auf Slot Rot“, for the Host on a taken one with what becomes of its Player (#1120); for a Player a taken
 * one is „Slot Rot“, disabled with who sits there.
 */
function seatTarget(position: number): MoveTarget {
  const place: Place = { zone: 'team', team: position }
  const player = playerOn(position)
  const swap = menu.value ? swapFor(menu.value.userId, place) : null
  const rejection = menu.value ? rejectionFor(menu.value.userId, place) : null
  const reason = rejection === 'team_full' && player ? t('board.seatOccupied', { name: player.name }) : rejection ? t(reasonKey(rejection, 'ffa')) : null
  return { key: placeKey(place), label: t(player && !swap ? 'board.seat' : 'board.moveToSeat', { color: colourOf(position) }), reason, note: swap ? swapNote(swap) : menu.value ? takeoverNote(menu.value.userId, place) : undefined, team: position }
}

// „Aus dem Event entfernen“ (#896): the Host's last row on every Member but the Host, on a Seat and on the Stands, in every Phase before the Finish.
// It is no place: `placeFromKey` knows nothing of it, so a drop never sees it.
const REMOVE_KEY = 'remove'
const removable = computed(() => {
  const member = props.members.find(item => item.id === menu.value?.userId)
  return props.isHost && props.pageKind !== 'finished' && member !== undefined && !member.isHost
})

const targets = computed((): MoveTarget[] => [
  ...props.teams.map(team => (ffa.value ? seatTarget(team.position) : targetFor({ zone: 'team', team: team.position }, t('board.moveToTeam', { team: teamName(team, t) }), { team: team.position }))),
  targetFor({ zone: 'stands' }, t('board.moveToStands'), { icon: Armchair }),
  ...(removable.value ? [{ key: REMOVE_KEY, label: t('board.remove.entry'), icon: UserMinus, reason: null, danger: true }] : []),
])

// The person the removal sheet is about; not cleared on close, so its title does not blank while the sheet leaves.
const removing = ref<{ userId: string, name: string } | null>(null)
const removeOpen = ref(false)

function pick(key: string) {
  const picked = menu.value
  menu.value = null
  if (!picked) return
  if (key === REMOVE_KEY) {
    // The focus is on the person before the sheet opens: the sheet gives it back to whatever had it, and the menu row that was picked is gone by then.
    picked.anchor.focus()
    removing.value = { userId: picked.userId, name: nameOf(picked.userId) }
    removeOpen.value = true
    return
  }
  const to = placeFromKey(key)
  if (to) void moveFromMenu(picked.userId, to)
}

/** A move from the menu keeps the focus on the person: each zone draws its own button, so the one that had it is gone with the move, and gone again when a refusal sends them home. */
async function moveFromMenu(userId: string, to: Place) {
  const answered = requestMove(userId, to)
  await focusPerson(userId)
  await answered
  await nextTick()
  if (document.activeElement === document.body) await focusPerson(userId)
}

async function focusPerson(userId: string) {
  await nextTick()
  const element = personEl(userId)
  // They are still gliding in from their old place, so the page scrolls to the zone they land in and not to them.
  element?.focus({ preventScroll: true })
  element?.closest('[data-drop-zone]')?.scrollIntoView({ block: 'nearest' })
}

// The removal: the answer's `inviteUrl` says whether the link was renewed, so the toast follows it and not the switch. A refusal toasts in `send`, and the sheet stays open.
const { send } = useEventMutation(slug, () => refreshEvent(props.slug))
function removeMember(rotateInvite: boolean) {
  const removed = removing.value
  if (!removed) return Promise.resolve(false)
  return send<RemovedMember>('POST', 'remove-member', {
    body: { userId: removed.userId, rotateInvite },
    done: ({ inviteUrl }) => {
      removeOpen.value = false
      toast({ tone: 'success', text: t(inviteUrl === null ? 'board.remove.done' : 'board.remove.doneRotated', { name: removed.name }) })
    },
  })
}

// A Member can disappear while the Host looks at them (a removal from a second tab, #896): their menu and their sheet close, quietly.
watch(() => props.members, (members) => {
  const present = (userId?: string) => members.some(item => item.id === userId)
  if (menu.value && !present(menu.value.userId)) menu.value = null
  if (removeOpen.value && !present(removing.value?.userId)) removeOpen.value = false
})

// The viewer's own Team word, and the names of the Players who gave one in a team, for the TeamNameBuilder (#161).
const myWord = computed(() => props.members.find(member => member.id === props.viewerId)?.teamWord ?? null)
const authorsIn = (team: number) => inPlace({ zone: 'team', team }).filter(person => person.teamWord !== null).map(person => person.name)

// The notice about uneven teams: the smallest team against the biggest. The Host's says the next start waits for it, also
// between two Sessions, where the next start is blocked again (#166); a Player's says the team looks for somebody, only
// while Team choice is open (11-event-seite § NoticeBanner).
/** The teams the next start asks: all of them, and once a Pairing plan (#693) is drawn the two of the next Pairing, or none while no Pairing can be played. */
const asked = computed(() => {
  if (!plan.value?.drawn) return props.teams
  const next = plan.value.pairings.find(pairing => pairing.number === plan.value?.next)
  return props.teams.filter(team => next?.sides.some(side => side.team === team.position))
})
const uneven = computed(() => {
  if (!unevenNoticeIn(props.pageKind) || props.settings === null || asked.value.length < 2 || ffa.value) return null
  if (!props.isHost && phase.value !== 'open') return null
  const counts = asked.value.map(team => ({ team: team.position, count: seats.value[team.position] ?? 0 }))
  const small = counts.reduce((least, next) => (next.count < least.count ? next : least))
  const big = Math.max(...counts.map(entry => entry.count))
  return small.count === big ? null : { team: nameOfTeam(small.team), small: small.count, big }
})

// The free-for-all form of the uneven notice (#1056): some Seats are taken and some are free, which blocks the start as an empty team does (story 20).
// It names how many are free; a Member's names the first free Seat, while Team choice is open.
const emptySeats = computed(() => {
  if (!ffa.value || !unevenNoticeIn(props.pageKind)) return null
  if (!props.isHost && phase.value !== 'open') return null
  const free = asked.value.filter(team => playerOn(team.position) === null).map(team => team.position)
  return free.length === 0 || free.length === asked.value.length ? null : { n: free.length, color: colourOf(free[0]!) }
})

/** How many Seats are taken (free-for-all). */
const seatsTaken = computed(() => props.teams.filter(team => playerOn(team.position) !== null).length)

/** What the board says about itself under its title (11-event-seite § GameBoard): who is there, or how full the teams are. While Team choice is still closed it says nothing (#800); the running line adds the red „gesperrt“ in the template. */
const meta = computed(() => {
  const size = props.settings?.teamSize ?? 0
  switch (phase.value) {
    case 'setup': return t('board.meta.setup', { n: props.members.length })
    case 'poll': return null
    // In free-for-all the Seats' zone says how many are taken (hand-off 23 § A), so the line under the title does not say it again.
    case 'open': return ffa.value ? null : t('board.meta.open', { taken: Object.values(seats.value).reduce((sum, n) => sum + n, 0), places: props.teams.length * size })
    default: return teamsText({ format: props.settings?.format, teamCount: props.teams.length, teamSize: size }, t)
  }
})
</script>

<template>
  <!-- A plain block of the stage, no card around it (11-event-seite § GameBoard): its notices sit above the title like the other notices of the page. -->
  <section
    ref="root"
    data-tour="board"
    class="@container flex flex-col gap-3 text-ink"
    aria-labelledby="board-title"
  >
    <NoticeBanner
      v-if="pageKind === 'running'"
      tone="info"
      :icon="PadlockIcon"
    >
      {{ t(runningNotice) }}
    </NoticeBanner>
    <NoticeBanner
      v-if="uneven"
      tone="warning"
      :icon="PawnsIcon"
      :host-only="isHost"
    >
      <b v-if="isHost">{{ t('board.notice.unevenTitle') }}</b>
      {{ t(isHost ? (plan?.drawn ? 'board.notice.unevenPlan' : 'board.notice.uneven') : 'board.notice.unevenMember', uneven) }}
    </NoticeBanner>
    <NoticeBanner
      v-if="emptySeats"
      tone="warning"
      :icon="PawnsIcon"
      :host-only="isHost"
    >
      <b v-if="isHost">{{ t('board.notice.emptyTitleFfa', { n: emptySeats.n }) }}</b>
      {{ t(isHost ? (plan?.drawn ? 'board.notice.emptyPlanFfa' : 'board.notice.emptyFfa') : 'board.notice.emptyMemberFfa', emptySeats) }}
    </NoticeBanner>

    <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <h2
        id="board-title"
        class="m-0 font-display text-h2 leading-none font-normal"
      >
        {{ t('board.title') }}
      </h2>
      <span
        v-if="meta"
        class="text-small font-bold text-ink-2"
      >{{ meta }}<template v-if="phase === 'running'"> · <span class="text-error-fg">{{ t('board.meta.running') }}</span></template></span>
      <!-- Beside the title, not at the right edge: there the ring of the background stands on a phone (#1138). -->
      <span
        v-if="phase === 'open'"
        class="inline-flex items-center gap-1 text-caption font-bold text-ink-2 md:hidden"
      >
        <AppIcon
          :icon="Hand"
          :size="14"
        />
        {{ t('board.longPress') }}
      </span>
    </div>

    <NoticeBanner
      v-if="phase === 'setup'"
      tone="info"
      :icon="Hourglass"
    >
      {{ t('board.note.setup') }}
    </NoticeBanner>
    <NoticeBanner
      v-else-if="phase === 'poll'"
      tone="info"
      :icon="PadlockIcon"
    >
      {{ t(ffa ? 'board.notice.pollFfa' : 'board.notice.poll') }}
    </NoticeBanner>

    <!-- Free-for-all (#1056, hand-off 23 § A): the Seats in one zone, the Tribüne beside it from a board 720 px wide, under it on a phone. -->
    <div
      v-if="ffa"
      class="grid gap-3 @min-[720px]:grid-cols-[minmax(0,1fr)_250px] @min-[720px]:items-start"
    >
      <SeatZone
        :count="teams.length"
        :taken="seatsTaken"
      >
        <Seat
          v-for="team in teams"
          :key="team.position"
          :position="team.position"
          :player="playerOn(team.position)?.name ?? null"
          :lock-reason="lockReason"
          :lock-label="phase === 'running' ? 'locked' : 'closed'"
          :drop-target="drag.overZone.value === `team-${team.position}`"
          :replaces="drag.dragging.value !== null && currentPlace(drag.dragging.value.userId).zone === 'stands'"
          :started="started"
          :counts-wins="countsWins"
          :mine="placeKey(currentPlace(viewerId)) === `team-${team.position}`"
          :origin="drag.dragging.value !== null && drag.dragging.value.userId === playerOn(team.position)?.id"
        >
          <BoardPerson
            v-for="person in inPlace({ zone: 'team', team: team.position })"
            :key="person.id"
            v-bind="personBindings(person)"
            seat
            :on-target="drag.overZone.value === `team-${team.position}`"
          />
        </Seat>
      </SeatZone>
      <StandsZone
        :count="inPlace({ zone: 'stands' }).length"
        :drop-target="drag.overZone.value === 'stands'"
      >
        <BoardPerson
          v-for="person in inPlace({ zone: 'stands' })"
          :key="person.id"
          v-bind="personBindings(person)"
        />
      </StandsZone>
    </div>

    <!-- Two columns on a phone; from a board 560 px wide as many as fit with at least 250 px each (4 at full width). -->
    <div
      v-if="!ffa && teams.length > 0"
      class="grid grid-cols-2 gap-2 @min-[560px]:grid-cols-[repeat(auto-fit,minmax(250px,1fr))] @min-[560px]:gap-3"
    >
      <TeamZone
        v-for="team in teams"
        :key="team.position"
        :team="team.position"
        :name="teamName(team, t)"
        :size="settings?.teamSize ?? 0"
        :taken="inPlace({ zone: 'team', team: team.position }).length"
        :lock-reason="lockReason"
        :lock-label="phase === 'running' ? 'locked' : 'closed'"
        :drop-target="drag.overZone.value === `team-${team.position}`"
        :mine="placeKey(currentPlace(viewerId)) === `team-${team.position}`"
      >
        <BoardPerson
          v-for="person in inPlace({ zone: 'team', team: team.position })"
          :key="person.id"
          v-bind="personBindings(person)"
        />
        <template #builder>
          <TeamNameBuilder
            :slug="slug"
            :team="team.position"
            :name="teamName(team, t)"
            :named="team.name !== null"
            :mine="placeKey(currentPlace(viewerId)) === `team-${team.position}`"
            :my-word="myWord"
            :is-host="isHost"
            :authors="authorsIn(team.position)"
          />
        </template>
      </TeamZone>
    </div>

    <StandsZone
      v-if="!ffa"
      :count="inPlace({ zone: 'stands' }).length"
      :drop-target="drag.overZone.value === 'stands'"
    >
      <BoardPerson
        v-for="person in inPlace({ zone: 'stands' })"
        :key="person.id"
        v-bind="personBindings(person)"
      />
    </StandsZone>

    <!-- The Emote buttons (#668): the board's own bottom-left, in the flow, for the Host and the Members alike; not in the Host's dock. -->
    <EmoteBar
      class="self-start"
      @send="emit('emote', $event)"
    />

    <div
      class="sr-only"
      role="status"
      aria-live="polite"
    >
      {{ live }}
    </div>

    <MoveToMenu
      :open="menu !== null"
      :name="menu ? nameOf(menu.userId) : ''"
      :targets="targets"
      :anchor="menu?.anchor ?? null"
      @close="menu = null"
      @pick="pick"
    />
    <MemberRemoveSheet
      :open="removeOpen"
      :ffa="ffa"
      :name="removing?.name ?? ''"
      :remove="removeMember"
      @close="removeOpen = false"
    />
  </section>
</template>
