import { createLucideIcon } from '@lucide/vue'

// COMPIES' own icons (#1135, docs/design_handoff_compies/30-eigene-icons.md): what the nav, the tab bar, the Host dock and the main buttons show. Everything
// else is Lucide, with the same stroke, caps and corners (`.lucide` in compies-theme.css), so both stand side by side. They are made with Lucide's factory:
// the same props, the same `aria-hidden`, and the stroke that app.vue sets.
// How one is built: the 24 grid, straight lines and hard corners, circles only for what is round; a line in the text's colour; one flat fill (`icon-fill`), and on it
// at most one mark (`icon-mark`), which is ink in both looks. The colours are tokens, so a colour fill, a control that is off and AppIcon's offset copy change them.
// Each call is marked pure, so the bundler drops an icon nothing uses.

type IconNode = Parameters<typeof createLucideIcon>[1]

/** A calendar sheet with its ink head and rings, and on it what the sheet says. */
const sheet = (mark: string, fine = false): IconNode => [
  ['path', { class: 'icon-fill', d: 'M3.5 5.5h17v15h-17z' }],
  ['path', { class: 'icon-mark', d: mark, ...(fine && { 'stroke-width': 2.25 }) }],
  ['path', { d: 'M3.5 7.5h17M8 3v2M16 3v2' }],
]

/** Home, the hub: a house with its door. */
export const HouseIcon = /* @__PURE__ */ createLucideIcon('house', [
  ['path', { class: 'icon-fill', d: 'M5.5 10.5v10h13v-10L12 4.5z' }],
  ['path', { class: 'icon-mark', d: 'M12 19v-3.2' }],
  ['path', { d: 'M2.8 12.2 12 4l9.2 8.2' }],
])

/** The Archiv: the box of a board game, back on the shelf. */
export const GameBoxIcon = /* @__PURE__ */ createLucideIcon('game-box', [
  ['path', { d: 'M4.5 9v11.5h15V9M10.2 14h3.6' }],
  ['path', { class: 'icon-fill', d: 'M2.5 4h19v5h-19z' }],
])

/** „Herausnehmen“, a Game out of the pool: its card, pulled out of the tray. */
export const TakeOutIcon = /* @__PURE__ */ createLucideIcon('take-out', [
  ['path', { d: 'M3.5 13.5v7h17v-7' }],
  ['path', { class: 'icon-fill', transform: 'rotate(12 12 8)', d: 'M7.5 2.5h9v11h-9z' }],
])

/** The Bibliothek and a Game: a square-shouldered gamepad. */
export const GamepadIcon = /* @__PURE__ */ createLucideIcon('gamepad', [
  ['path', { class: 'icon-fill', d: 'M4.5 6h15l2 12.5H17l-2.5-3h-5l-2.5 3H2.5z' }],
  ['path', { 'class': 'icon-mark', 'stroke-width': 2.25, 'd': 'M8.5 8.9v3.6M6.7 10.7h3.6M15.6 10.7h.01' }],
])

/** A person: a pawn. */
export const PawnIcon = /* @__PURE__ */ createLucideIcon('pawn', [
  ['path', { d: 'M8.7 12.5 5 20.5h14l-3.7-8' }],
  ['circle', { class: 'icon-fill', cx: 12, cy: 7.3, r: 4.3 }],
])

/** People, a team: two pawns. */
export const PawnsIcon = /* @__PURE__ */ createLucideIcon('pawns', [
  ['path', { d: 'M16 4.3a4 4 0 0 1 1.4 7.2l3.9 9M6.3 13l-3.6 7.5h12.6L11.7 13' }],
  ['circle', { class: 'icon-fill', cx: 9, cy: 8, r: 4 }],
])

/** Einladen: one more pawn. */
export const InviteIcon = /* @__PURE__ */ createLucideIcon('invite', [
  ['path', { d: 'M6.5 12.8l-3.8 7.7h13.6l-3.8-7.7M19.3 3.7v6M16.3 6.7h6' }],
  ['circle', { class: 'icon-fill', cx: 9.5, cy: 7.7, r: 4.2 }],
])

/** Admin: a halved coat of arms. */
export const ShieldIcon = /* @__PURE__ */ createLucideIcon('shield', [
  ['path', { class: 'icon-fill', stroke: 'none', d: 'M12 3v18c5-2.3 7.8-5.5 7.8-10V5.5z' }],
  ['path', { d: 'M12 3 4.2 5.5V11c0 4.5 2.8 7.7 7.8 10 5-2.3 7.8-5.5 7.8-10V5.5zM12 4v16' }],
])

/** A Bonus Veto: the same shape whole, with a plus. */
export const BonusShieldIcon = /* @__PURE__ */ createLucideIcon('bonus-shield', [
  ['path', { class: 'icon-fill', d: 'M12 3 4.2 5.5V11c0 4.5 2.8 7.7 7.8 10 5-2.3 7.8-5.5 7.8-10V5.5z' }],
  ['path', { class: 'icon-mark', d: 'M12 8.9v5M9.5 11.4h5' }],
])

/** The Event: an admission ticket, thrown on the table. */
export const TicketIcon = /* @__PURE__ */ createLucideIcon('ticket', [
  ['path', { class: 'icon-fill', transform: 'rotate(-12 12 12)', d: 'M2.5 5.5h19v3.9a2.6 2.6 0 0 0 0 5.2v3.9h-19v-3.9a2.6 2.6 0 0 0 0-5.2z' }],
  ['path', { class: 'icon-mark-fill', transform: 'rotate(-12 12 12)', d: 'M12 8.8l3.2 3.2-3.2 3.2L8.8 12z' }],
])

/** The Standings, a win, the Award ceremony: a cup. */
export const TrophyIcon = /* @__PURE__ */ createLucideIcon('trophy', [
  ['path', { d: 'M7.5 6h-4v2.5l4 3M16.5 6h4v2.5l-4 3M12 14v5M7.5 20.5h9' }],
  ['path', { class: 'icon-fill', d: 'M7 3.5h10V10l-2.5 4h-5L7 10z' }],
])

/** The Activity feed, what is going on: a megaphone. */
export const MegaphoneIcon = /* @__PURE__ */ createLucideIcon('megaphone', [
  ['path', { d: 'M7 14v6.5h3.5V15M21.8 10v3' }],
  ['path', { class: 'icon-fill', d: 'M3 8.8h5.5L18 3.8v15.4l-9.5-5H3z' }],
])

/** The Chat: a comic's speech bubble. */
export const SpeechIcon = /* @__PURE__ */ createLucideIcon('speech', [
  ['path', { class: 'icon-fill', d: 'M3 4h18v12.5h-9.5L6.5 21v-4.5H3z' }],
  ['path', { 'class': 'icon-mark', 'stroke-width': 2.25, 'd': 'M8 8.5h8M8 12.2h4' }],
])

/** The Host: a crown with one stone. */
export const CrownIcon = /* @__PURE__ */ createLucideIcon('crown', [
  ['path', { class: 'icon-fill', d: 'M3.2 19.5v-13L8 11.5 12 4l4 7.5 4.8-5v13z' }],
  ['path', { class: 'icon-mark', d: 'M12 15.5h.01' }],
])

/** Setting an Event up: two faders of a mixing desk. */
export const FadersIcon = /* @__PURE__ */ createLucideIcon('faders', [
  ['path', { d: 'M3 7h18M3 17h18' }],
  ['path', { class: 'icon-fill', d: 'M12.5 3.8h6v6.4h-6zM5.5 13.8h6v6.4h-6z' }],
])

/** Dates: one calendar sheet, and on it what is done with the date. */
export const CalendarIcon = /* @__PURE__ */ createLucideIcon('calendar', /* @__PURE__ */ sheet('M8 13h.01M12 13h.01M16 13h.01M8 17h.01M12 17h.01', true))
export const CalendarCheckIcon = /* @__PURE__ */ createLucideIcon('calendar-check', /* @__PURE__ */ sheet('m8.5 14.2 2.3 2.3 4.7-4.3'))
export const CalendarClockIcon = /* @__PURE__ */ createLucideIcon('calendar-clock', /* @__PURE__ */ sheet('M12 11.5V15l2.7 1.7', true))
export const CalendarPlusIcon = /* @__PURE__ */ createLucideIcon('calendar-plus', /* @__PURE__ */ sheet('M12 12v5.5M9.25 14.75h5.5'))
export const CalendarMinusIcon = /* @__PURE__ */ createLucideIcon('calendar-minus', /* @__PURE__ */ sheet('M9 14.75h6'))
export const CalendarXIcon = /* @__PURE__ */ createLucideIcon('calendar-x', /* @__PURE__ */ sheet('m9.8 12.5 4.4 4.4M14.2 12.5l-4.4 4.4'))

/** Start, play. */
export const PlayIcon = /* @__PURE__ */ createLucideIcon('play', [
  ['path', { class: 'icon-fill', d: 'M6 3.8 20 12 6 20.2z' }],
])

/** The end of a Session: the chequered flag. */
export const FinishFlagIcon = /* @__PURE__ */ createLucideIcon('finish-flag', [
  ['path', { class: 'icon-fill', d: 'M5 4h15.5v10H5z' }],
  ['path', { class: 'icon-mark-fill', d: 'M5 4h7.75v5H5zM12.75 9h7.75v5h-7.75z' }],
  ['path', { d: 'M5 21.5V4h15.5v10H5' }],
])

/** The end of an Event: the medal for the winner. */
export const MedalIcon = /* @__PURE__ */ createLucideIcon('medal', [
  ['path', { d: 'm7 2.8 3 6.5M17 2.8l-3 6.5' }],
  ['circle', { class: 'icon-fill', cx: 12, cy: 15, r: 6 }],
  ['path', { class: 'icon-mark', d: 'M12 14v2' }],
])

/** The Lucky Wheel on its stand, with six slices. */
export const WheelIcon = /* @__PURE__ */ createLucideIcon('wheel', [
  ['path', { d: 'M7.5 21.5 9 18M16.5 21.5 15 18M6 21.5h12' }],
  ['circle', { class: 'icon-fill', cx: 12, cy: 10, r: 7.8 }],
  ['path', { 'class': 'icon-mark', 'stroke-width': 1.9, 'd': 'M12 3.5v13M6.4 6.8l11.2 6.4M17.6 6.8 6.4 13.2' }],
])

/** Drawing a Game: a die, thrown. */
export const DieIcon = /* @__PURE__ */ createLucideIcon('die', [
  ['path', { class: 'icon-fill', d: 'M5.5 3.8 20.2 5.5l-1.7 14.7L3.8 18.5z' }],
  ['path', { class: 'icon-mark', d: 'M15.6 9h.01M12 12h.01M8.4 15h.01' }],
])

/** The Coin flip: a thick coin. */
export const CoinIcon = /* @__PURE__ */ createLucideIcon('coin', [
  ['path', { d: 'M15.5 5.2A7.7 7.7 0 1 1 5.2 15.5' }],
  ['circle', { class: 'icon-fill', cx: 9.8, cy: 9.8, r: 7.2 }],
  ['path', { class: 'icon-mark', d: 'M9.8 8.3v3' }],
])

/** The Countdown and a turn's time: a stopwatch. */
export const StopwatchIcon = /* @__PURE__ */ createLucideIcon('stopwatch', [
  ['path', { d: 'M10 2.5h4M18.8 6.2l.9-.9M12 5V3' }],
  ['circle', { class: 'icon-fill', cx: 12, cy: 13.5, r: 7.5 }],
  ['path', { class: 'icon-mark', d: 'M12 13.5v-3' }],
])

/** What can't be changed any more. */
export const PadlockIcon = /* @__PURE__ */ createLucideIcon('padlock', [
  ['path', { d: 'M8 10V4.5h8V10' }],
  ['path', { class: 'icon-fill', d: 'M4.5 10.5h15v10h-15z' }],
  ['path', { class: 'icon-mark', d: 'M12 14.7v1.6' }],
])
