# 02 Components

Vue 3 SFCs, PascalCase, `<script setup lang="ts">`. Props listed as TypeScript-ish. All visuals from tokens. „Ref“ = the design file to compare against (in `reference/`).

Order of the MVP build: everything tagged **[MVP]** first.

Common rules for every component:
- Focus ring 3 px `focus`, 3 px offset, on `:focus-visible`.
- Hit area ≥ 44 px.
- Disabled = `aria-disabled="true"` + visible reason.
- Motion respects `--cp-motion`; the reduced twin is listed per component.
- A shadowed element that can be clicked lifts on hover (`lift`: 2 px up and the card shadow, `dur-instant` `ease-snap`, only where the device hovers) and moves onto its shadow when pressed; a static card never lifts, so a lift always means a click. Reduced motion: the hover tint, no movement, no growing shadow.
- Copy only via i18n keys (`06-copy.md`).

## Index
- [`AppButton`](#appbutton) [MVP]
- [`IconButton`](#iconbutton) [MVP]
- [`HintElement`](#hintelement) [0.13.1]
- [`RevealPopover`](#revealpopover) [0.14]
- [`RangeSlider`](#rangeslider) [0.13.1]
- [`HoldToConfirmButton`](#holdtoconfirmbutton) [MVP]
- [`TextField`](#textfield) [MVP]
- [`DateTimeField`](#datetimefield) [MVP]
- [`ToggleSwitch`](#toggleswitch) [1.0]
- [`RadioCardGroup`](#radiocardgroup) [1.0]
- [`SegmentedControl`](#segmentedcontrol) [MVP]
- [`NumberStepper`](#numberstepper) [1.0]
- [`TabBar`](#tabbar) [1.0]
- [`Sheet`](#sheet) [MVP]
- [`ConfirmModal`](#confirmmodal) [MVP]
- [`ToastStack`](#toaststack) [MVP]
- [`NoticeBanner`](#noticebanner) [MVP]
- [`AppIcon`](#appicon) [MVP]
- [`CpNum`](#cpnum) [1.0]
- [`SkeletonCard`](#skeletoncard) [1.0]
- [`EmptyState`](#emptystate) [MVP]
- [`LockedOption`](#lockedoption) [1.0]
- [`BaustelleZone`](#baustellezone) [MVP]
- [`ConstructionPage`](#constructionpage) [MVP]
- [`NavSoonMarker`](#navsoonmarker) [MVP]
- [`AppShell`](#appshell) [MVP]
- [`AppHeader`](#appheader) [MVP]
- [`HubNav`](#hubnav) [MVP]
- [`PhasePill`](#phasepill) [MVP]
- [`HostDock`](#hostdock) [1.0]
- [`SidePanel`](#sidepanel) [1.0]
- [`ConnectionBanner`](#connectionbanner) [1.0]
- [`FullScreenState`](#fullscreenstate) [MVP]
- [`SoundToggle`](#soundtoggle) [1.0]
- [`BootSplash`](#bootsplash) [1.0]
- [`UserAvatar`](#useravatar) [MVP]
- [`TeamMark`](#teammark) [1.0]
- [`TeamChip`](#teamchip) [1.0]
- [`TeamNameBuilder`](#teamnamebuilder) [1.0]
- [`GameBoard`](#gameboard) [1.0]
- [`TeamZone`](#teamzone) [1.0]
- [`BenchZone / StandsZone`](#benchzone-standszone) [1.0]
- [`MoveToMenu`](#movetomenu) [1.0]
- [`PlayerList`](#playerlist) [1.0]
- [`ProfileForm`](#profileform) [MVP] name only · [1.0] full
- [`EventStepper`](#eventstepper) [1.0] (MVP: date step only = M2)
- [`InfoSheet`](#infosheet) [1.0]
- [`PointsTableEditor`](#pointstableeditor) [1.0]
- [`GamePoolPicker`](#gamepoolpicker) [1.0]
- [`PollSlotCard`](#pollslotcard) [MVP]
- [`PollMatrix`](#pollmatrix) [MVP]
- [`NotePopover`](#notepopover) [MVP]
- [`NoteDialog`](#notedialog) [MVP]
- [`DateConfirmDialog`](#dateconfirmdialog) [MVP]
- [`DateSetCard`](#datesetcard) [MVP]
- [`CalendarSheet`](#calendarsheet) [MVP]
- [`InviteLinkCard`](#invitelinkcard) [MVP]
- [`SlotEditSheet`](#sloteditsheet) [MVP]
- [`GameCard`](#gamecard) [1.0]
- [`LuckyWheel`](#luckywheel) [1.0]
- [`ClipPlayer`](#clipplayer) [1.0]
- [`VetoWindow`](#vetowindow) [1.0]
- [`CoinFlip`](#coinflip) [1.0]
- [`PickBanBoard`](#pickbanboard) [1.0]
- [`LoserBanPanel`](#loserbanpanel) [1.0] (after T12)
- [`LoserPickPanel`](#loserpickpanel) [1.0] (after T12)
- [`NextGamePicker`](#nextgamepicker) [1.0]
- [`ResultEntry`](#resultentry) [1.0]
- [`Leaderboard`](#leaderboard) [1.0]
- [`GameHistory`](#gamehistory) [1.0]
- [`TiebreakerBanner`](#tiebreakerbanner) [1.0]
- [`ChatPanel`](#chatpanel) [1.0]
- [`ActivityFeed`](#activityfeed) [1.0]
- [`EmoteBar`](#emotebar) [1.0]
- [`FloatingEmote`](#floatingemote) [1.0]
- [`PushAsk`](#pushask) [1.0]
- [`PwaInstallHint`](#pwainstallhint) [1.0]
- [`SoundUnlockPrompt`](#soundunlockprompt) [1.0]
- [`AwardCeremony`](#awardceremony) [1.0]
- [`ShareImage`](#shareimage) [1.0]
- [`ShareDialog`](#sharedialog) [1.0]
- [`BattleReplay`](#battlereplay) [1.0 – last ticket]
- [`ArchiveList / ArchiveCard / ArchiveDetail`](#archivelist-archivecard-archivedetail) [1.0]
- [`Compibert`](#compibert) [MVP] head + still full · [1.0] all states
- [`GameLibrary / GameForm`](#gamelibrary-gameform) [1.0]
- [`AdminUserTable`](#adminusertable) [1.0]
- [`Confetti`](#confetti) [1.0]
- [`ReleaseCard`](#releasecard) [1.x] (with CopyLinkButton and NewStamp)
- [`ChangeGroup`](#changegroup) [1.x]
- [`ChangelogInline`](#changeloginline) [1.x] (with IssueChip)
- [`ReleaseNav`](#releasenav) [1.x] (ReleaseRail and ReleaseJumpStrip)
- [`PageFooter`](#pagefooter) [1.x] (Impressum, Datenschutz, Version; in UserMenu below md)
- [`NewChip`](#newchip) [1.x]
- [`SettingsRow`](#settingsrow) [1.x]
- [`Scrollbar`](#scrollbar) [0.19] (one root rule, no component)

## AppButton
**Scope:** [MVP] · **Ref:** DS Basics

The button. One `primary` per view.

- **Props / variants:** `variant: primary | secondary | ghost | hot`, `size: sm (36) | md (44) | lg (52)`, `icon?: string`, `iconRight?: string`, `loading?: boolean`, `disabled?: boolean`, `disabledReason?: string`, `to?: RouteLocation` (renders `<NuxtLink>`), `block?: boolean`, `aura?: boolean` (the aura, see Motion)
- **States:** default · hover (lift −2 px, shadow +1) · active (translate by shadow offset, shadow none) · focus-visible · loading (spinner replaces icon, label stays, `aria-busy`) · disabled (dashed border, paper-2 fill, ink-2 text, `aria-disabled="true"`, reason rendered next to it or via `aria-describedby`)
- **Slots:** default (label), `#icon`
- **Desktop / mobile:** Same on both. `block` on mobile for sheet/footer CTAs.
- **Card size (#49):** `size: card` is 48 px with 15 px / 700 text, and it is the same set on a Session card: „Verschieben“, „Einladen“, „Session hinzufügen“, „Neue Terminsuche“, „Entfernen“ and „In den Kalender“. Only „In den Kalender“ is filled (primary); the others are secondary. Text size and weight do not depend on the variant at this size.
- **Accessibility:** Native `<button>`/`<a>`. Disabled keeps focus (aria-disabled, click handler no-ops). Hot variant is only for destructive actions and is usually wrapped by HoldToConfirmButton; no hot button sits on a Session card (#49).
- **Aura:** the one button in a page's head that starts something new. Never two on a page; never a form's submit. Home's „Neue Terminumfrage“ and the library's „Spiel anlegen“ have it; the empty state's button does not.
- **Motion:** hover/press `dur-instant` `ease-snap`. Reduced: no lift, colour change only. Aura: the ring's light turns (cp-aura-spin, 4 s, linear, infinite). Reduced: it stands still, the ring stays at 70 % of --cp-hot.

## IconButton
**Scope:** [MVP] · **Ref:** DS Basics

Round icon-only button (sound toggle, close, remove slot).

- **Props / variants:** `icon`, `label` (required → `aria-label`), `size: 32 | 36 | 40` (default 40), `tone?: success | error` (solid fill: `bg-success text-on-success` / `bg-error text-on-error`, `shadow-sm`; none = surface), `variant: outline | solid | ghost`, `pressed?: boolean`, `tooltip?: boolean` (default `true`: the label is also the native `title`; `false` leaves it out, for a button whose popover opens on hover: the HintElement, #616)
- **States:** as AppButton; `pressed` shows ink fill (toggle)
- **Slots:** —
- **Desktop / mobile:** Visual 32–40 px, hit area always ≥ 44 (`hit-44`). The Note editor's ✓ and ✗ are 36 px with an 8 px gap, so their 44 px hit areas touch (#124).
- **Accessibility:** `aria-label` required; toggles use `aria-pressed`. Tooltip on hover/focus (desktop) with the same label.
- **Motion:** as AppButton.

## HintElement
**Scope:** [0.13.1] · **Ref:** none, own build from IconButton and the popover look (#515)

A small round „?“ that opens a popover with a short hint. Used first by the game form (#465), where its caller hides it on devices without a fine pointer.

- **Props / variants:** `label?` (the button's accessible name, default „Hinweis anzeigen“), `text?` (the short text), `size: 32 | 36 | 40` (default 32, passed on to IconButton). The icon is the bare „?“ (`QuestionMark`, `app/utils/common/question-mark-icon.ts`: lucide's `circle-question-mark` without its circle, its paths scaled 1.5 about the centre): the IconButton's border is the one circle (#616). The native tooltip is off (`tooltip: false`; the label stays the `aria-label`): it would show beside the popover. This is the exception to § IconButton's „tooltip on hover/focus“.
- **States:** closed · open (popover in the Notes popover's look: `rounded-[18px]`, line border, `bg-surface`, `shadow-modal`, on `layer-popover`, so above a Sheet). It opens by the shared behaviour of § RevealPopover: on mouse hover, and closes 120 ms after the mouse left the button and the popover (the pointer may move onto the popover); it opens on focus too, also for a tap. A click or tap pins it open until a click outside, a second click on the button or Esc. Esc, a press outside, a scroll outside the popover and a window resize close it.
- **Deviation (0.14, #621):** 0.13.1 said „click or tap“ opens it; it now opens by the shared reveal behaviour (hover, focus, click pins).
- **Slots:** default (replaces `text` for a richer hint)
- **Desktop / mobile:** A popover at every width, no sheet. As wide as its content up to 288 px; placed by `placeNotePopover`: above the button with a 12 px gap, below when there is no room, 12 px inside the window's edges, and capped to the roomier side with its own scroll when it fits on neither (#494). The component does no media query and takes its place in the page from its caller's class.
- **Accessibility:** the button carries `aria-expanded` at all times and `aria-controls` while open; the popover is `role="note"` and holds no control, so the focus stays on the button. Esc and a press outside close it and return the focus to the button; a scroll or a window resize close it and leave the focus where it was. Esc stops at the hint: it does not close a Sheet around it, the next Esc does. The focus-open is exempt from a scroll for two frames, so the browser's scroll of a focused button into view does not close what it just opened.
- **Motion:** the popover enters with `animate-enter` (04-motion § UI enters; reduced motion handled there). Nothing else moves.

## RevealPopover
**Scope:** [0.14] · **Ref:** none, the behaviour of the HintElement (#515) made shared (#616)

„A trigger opens a popover“: one behaviour and one box, used by HintElement, and by the game card's Tags popover (#614).

- **Props / variants:** the composable `useRevealPopover(trigger: Ref<HTMLElement | null>)` (`app/composables/common/useRevealPopover.ts`) returns `{ open, popoverId, triggerAttrs, popoverAttrs, close }`: `triggerAttrs` (to `v-bind` on the trigger: the hover and focus handlers, `onClick`, `aria-expanded`, and `aria-controls` while open) and `popoverAttrs` (to `v-bind` on the component: `id`, `data-reveal-popover`, the hover handlers). The caller keeps its own `type`, name and class. The component `RevealPopover` takes `open` and `anchor` (the trigger's element), and passes its attrs on to the box. It stands beside `useNoteReveal` and shares nothing with it but the placement (`placeNotePopover`).
- **States:** closed · open (hover or focus, unpinned) · pinned. A mouse (not touch or pen) entering the trigger or the popover opens it; leaving both closes it after 120 ms, whatever holds the focus; only a popover that was opened by focus stays while the trigger holds it. Focus opens it, blur closes it unless pinned. A click on the trigger pins an open popover, opens and pins a closed one, and closes a pinned one. Esc, a press on neither trigger nor popover, a scroll outside the popover (not for two frames after a focus-open) and a window resize close it and unpin it.
- **Slots:** default (the content)
- **Desktop / mobile:** the box is the Notes popover's look in a Teleport to `body` (`layer-popover`, `max-w-72`, scrolls past 60 vh), placed by `placeNotePopover` as § HintElement says. No media query: a tap arrives as focus and click, so a touch screen opens and pins it by a tap.
- **Accessibility:** `role="note"`, no control inside, the focus stays on the trigger and the popover is not focusable. Esc stops there and does not close a Sheet around it; it returns the focus to the trigger when it is on the page background, the popover or the trigger, and leaves it in a field. A press outside on the page background returns the focus to the trigger when the popover was pinned. The listeners on the document and the window exist only while it is open.
- **Motion:** `animate-enter` (04-motion § UI enters).

## HoldToConfirmButton
**Scope:** [MVP] · **Ref:** DS Basics, VetoWindow, DS Game

Irreversible or destructive actions: veto, ban, pick, rotate link, end/delete Event, remove a Session, remove slot with votes.

- **Props / variants:** `label`, `holdingLabel?` („Halten …“), `doneLabel?`, `duration = 1000`, `variant: hot | primary | secondary`, `size: card (48 px) | lg (52 px)`, `disabled`, `disabledReason`, `icon`, `action?: () => Promise<boolean>` (runs after the hold; without it the parent acts on `confirm`). On a Session card „Entfernen“ and „Neue Terminsuche“ are `secondary` and keep the hold fill while held (#49).
- **States:** idle · holding (fill sweeps left→right) · released early (fill drains back 200 ms, nothing happens) · confirmed (emits `confirm`; with an `action`, the fill stays full while it runs) · done (fill full, icon → check, `doneLabel`; with an `action`, only when it resolves to true) · refused (the `action` resolved to false: fill drains back, idle again, the caller shows why; #74) · locked (team already used it: dashed + reason, e.g. „Larsi hat schon ein Veto eingelegt“)
- **Slots:** default (label)
- **Desktop / mobile:** Desktop pointer hold; mobile touch hold with `drag-longpress` haptic tick (`navigator.vibrate(10)`) at start. Mobile action bar version is full-width 56 px.
- **Accessibility:** `<button>`; Space/Enter **held** for 1 s works the same (keydown starts, keyup cancels; ignore key repeat). Live region announces „Veto eingelegt“. Help text „1 Sekunde halten“ always visible on first use.
- **Motion:** GSAP `fill.scaleX 0→1`, `duration 1`, `ease none`; release: `scaleX → 0`, `0.2 s power2.out`. Confirm: button `scale 1→0.96→1` 0.18 s + sound `ui-hold-done`. Reduced: same fill (it is information), no scale. Hover: lift −2 px and the card shadow only where the device hovers; reduced: the tint, no lift, no growing shadow (#608).

## TextField
**Scope:** [MVP] · **Ref:** DS Basics, M2

Input / textarea with label, help, error, counter.

- **Props / variants:** `modelValue`, `label`, `help?`, `error?`, `maxlength?`, `counter?: boolean`, `type`, `multiline?`, `readonly?`, `prefixIcon?`
- **States:** default · focus (3 px focus border) · error (error-fg border + message with icon, `aria-invalid`) · readonly (dashed) · disabled
- **Slots:** `#prefix`, `#suffix`
- **Desktop / mobile:** Height 56 for primary fields, 48 for rows (date/time).
- **Accessibility:** Real `<label for>`; help + error linked via `aria-describedby`; counter in a polite live region only when ≥ 80 % of max.
- **`invalid`** (bool): the help text becomes the reason: bold, error colour, announced (polite live region), field marked `aria-invalid`. For a field whose help turns into the error (profile setup).
- **`cutAtMax`** (bool, with `maxlength`): longer input is cut to the maximum instead of shown with an error.
- **Counter:** counts characters as the User sees them (an emoji such as 👍🏽 or 👨‍👩‍👧 is one), via `characterCount` in `shared/text.ts` (#76).
- **Motion:** border colour `dur-fast`. Error shake: none (never).

## DateTimeField
**Scope:** [MVP] · **Ref:** M2

Date + time pair for poll slots and direct date.

- **Props / variants:** `modelValue: string (ISO, local Europe/Berlin)`, `min`, `error`
- **States:** default · focus · error („Der Termin liegt in der Vergangenheit.“, „Diesen Termin gibt es schon.“)
- **Slots:** —
- **Desktop / mobile:** Own fields on every device, not native inputs (ADR 0010): date typed as TT.MM.JJJJ with a calendar popover, time typed as four digits (24 h) with a list in 15-minute steps. Styled like TextField (date flex 1, Bungee digits). Escape with the calendar or the time list open closes only that popover and leaves the focus in the field; inside a dialog (Reschedule) the dialog stays open (#46).
- **Accessibility:** Grouped with `role="group"` + label „Termin 1“ etc. On the create page's direct mode, each row shows its „Termin n“ on screen when there is more than one Session (#49).
- **Motion:** —

## ToggleSwitch
**Scope:** [1.0] · **Ref:** DS Basics

On/off settings (sound, push, reduced motion, hide wheel).

- **Props / variants:** `modelValue`, `label`, `description?`, `disabled`, `disabledReason`
- **States:** on · off · focus · disabled + reason
- **Slots:** —
- **Desktop / mobile:** Same.
- **Accessibility:** `role="switch"` + `aria-checked`; label clickable.
- **Motion:** knob `dur-base ease-snap`. Reduced: instant.
- **As built (#400):** without `label`, the switch is the track alone, named and described from outside through `labelledby` and `describedby` (SettingsRow).

## RadioCardGroup
**Scope:** [1.0] · **Ref:** App Vorbereitung 05

Big choice cards (format, mode, points preset, date mode).

- **Props / variants:** `options: {value, label, desc, icon, planned?: boolean}[]`, `modelValue`, `columns`
- **States:** default · selected (3 px border, card shadow, primary icon chip) · focus · **planned** („Bald verfügbar“ chip, dashed, lock, `aria-disabled`, skipped by arrow keys, one shared note below the group)
- **Slots:** `#info` per option (mobile „Info“ button that opens the InfoSheet)
- **Desktop / mobile:** Desktop 2 columns + InfoSheet on the right; mobile 1 column, info via button → bottom sheet.
- **Accessibility:** `role="radiogroup"`; roving tabindex; arrows move, Space selects.
- **Motion:** selection lift `dur-base ease-out`.
- **As built (#350):** a planned option has no chip: „Bald verfügbar“ is a bold 13 px line with the lock under the title, in the card's muted ink (the user's call, 2026-11-09: fewer pills outside status displays). The shared note under the group stays dropped (#174).

## SegmentedControl
**Scope:** [MVP] · **Ref:** M2, DS Basics

2–4 short exclusive options (Terminumfrage / Direkt festlegen, Desktop filter chips).

- **Props / variants:** `options: {value,label,icon?,fill?}[]`, `modelValue`, `label`, `disabled?`. An option's `fill` (e.g. success for „Ja“) replaces the ink fill when it is selected; `icon` is drawn before the label.
- **States:** selected (ink fill, paper text, or the option's own `fill`) · focus · disabled (a past Slot: the options show, none is selected, no pointer and no hover tint)
- **Slots:** —
- **Desktop / mobile:** Same; full width on mobile.
- **Accessibility:** `role="radiogroup"` with radios (or buttons with `aria-pressed` for filters).
- **Motion:** selection fill `dur-fast`.
- **Deviation (0.14, #621):** `arrows="horizontal"` leaves ArrowUp and ArrowDown to the parent, for a row inside a menu that walks its items with them (#617).

## NumberStepper
**Scope:** [1.0] · **Ref:** DS Scoring

Teams, team size, number of games, points per place.

- **Props / variants:** `modelValue`, `min`, `max`, `step=1`, `unit?`, `label`
- **States:** default · at min/max (that button aria-disabled with reason) · focus
- **Slots:** —
- **Desktop / mobile:** Same; buttons 44 px.
- **Accessibility:** Value in `<output>` + `role="spinbutton"` semantics (arrow up/down).
- **Motion:** value tick `animate-tick`.

## RangeSlider
**Scope:** [0.13.1] · **Ref:** none, own build on the native range input (#516)

A value between a minimum and a maximum, with a label and a value text. First used by the game form's image crop: the zoom from „Passt“ to 3× under the tile (#516). Built so another form could use it.

- **Props / variants:** `v-model` (a number), `min`, `max`, `step=1`, `label` (visible, and the accessible name), `valueText` (visible, and `aria-valuetext`), `disabled?`. Emits `change` with the number, forwarding the native change.
- **States:** default · focus (the 3 px focus ring on the input) · disabled (the native attribute, muted to 60 % opacity; the caller says why): a deviation from the common rule „Disabled = `aria-disabled`“ (line 10), since `aria-disabled` would still let the thumb move
- **Slots:** —
- **Desktop / mobile:** The same at every width; the caller sets the width (the game form: `w-full`, at most 240 px). The input is 44 px high.
- **Accessibility:** a native `input[type=range]` named by its `<label>`, with no `tabindex`: the arrow keys, Home and End are the browser's. The value text is its `aria-valuetext`.
- **Tokens:** the track is `paper-2` on a 2 px `line` border, 10 px high; the thumb is `primary` on a 3 px `line` border, 18 px. Both switch with the Appearance (Hell and Dunkel) through the tokens, no colour literal.
- **Motion:** none.

## TabBar
**Scope:** [1.0] · **Ref:** DS Frame, AppFrame

Side panel tabs (Chat, Aktivität, Tabelle, Leute) and mobile bottom tabs.

- **Props / variants:** `tabs: {key,label,icon,badge?}[]`, `modelValue`, `placement: panel | bottom`
- **States:** active (3 px hot bar, offset-coloured icon, 800 weight) · inactive · badge (count, 99+) · focus
- **Slots:** —
- **Desktop / mobile:** Panel: top of the 340 px panel. Bottom: 58 px items + safe-area inset.
- **Accessibility:** Panel = `role="tablist"`; bottom nav = `<nav>` with `aria-current="page"`. Badge text in the accessible name („Chat, 3 ungelesen“).
- **Motion:** bar slides between tabs `dur-base ease-snap` (GSAP Flip or CSS).

## Sheet
**Scope:** [MVP] · **Ref:** DS Basics

Side sheet (desktop: info sheet, host „Mehr“) and bottom sheet (mobile: host menu, chat, move-to).

- **Props / variants:** `open`, `title`, `side: right | bottom`, `size`
- **States:** closed · opening · open · closing
- **Slots:** default, `#footer`
- **Desktop / mobile:** Desktop right, 360–420 px. Mobile bottom, max 76 % height, drag handle, swipe down closes.
- **Accessibility:** `role="dialog"` + `aria-modal`, focus trap, Esc + overlay click close, focus returns to the trigger.
- **Motion:** enter `x 100%→0` (bottom: `y`), `dur-slow ease-out`; exit `dur-base ease-in`; overlay fade `dur-fast`. Reduced: fade only.

## ConfirmModal
**Scope:** [MVP] · **Ref:** App Vorbereitung 08 confirm

Short confirm for consequential but reversible actions (confirm date, start Session).

- **Props / variants:** `open`, `title`, `icon`, `confirmLabel`, `cancelLabel`
- **States:** open · loading on confirm
- **Slots:** default (body), `#summary`
- **Desktop / mobile:** Desktop centred 480 px; mobile bottom sheet.
- **Accessibility:** `role="dialog"`, focus on title, Esc cancels.
- **Motion:** pop-in `scale .96→1 + fade`, `dur-base ease-out`. Reduced: fade.

## ToastStack
**Scope:** [MVP] · **Ref:** DS Basics

Transient feedback („Link kopiert“, „X war schneller“, vote failed).

- **Props / variants:** `toast({tone: success | info | warning | error, text, action?, duration?})`
- **States:** enter · visible · leave; max 3 stacked; errors stay until dismissed. Every toast has an ✕ that dismisses it.
- **Slots:** —
- **Desktop / mobile:** Desktop bottom centre above the dock; mobile above the tab bar. With a Host dock on the page, desktop sits above the dock pill (bottom 96 px) and phones above the crown button (bottom 144 px).
- **Accessibility:** `role="status"` (errors `role="alert"`); action reachable by keyboard; auto-dismiss pauses on hover/focus.
- **Motion:** `y 20→0, opacity`, `dur-base ease-out`; leave `dur-fast`. Sound `ui-toast`.
- **Deviation (0.36.3, #1111):** while the Veto bar shows, during a Clip too, the stack sits 12 px above the bar's measured top edge, for everyone who has the bar. Held sideways, where the bar is a column, it stays at the bottom.

## NoticeBanner
**Scope:** [MVP] · **Ref:** DS People, M3

Inline notices (team selection locked, uneven teams, pool warning).

- **Props / variants:** `tone`, `icon`, `hostOnly?: boolean`, `action?`
- **States:** default · host-only (chip „Nur du siehst das“). Every notice has an ✕: it emits `close`, and the page decides what closing means.
- **Slots:** default, `#action`
- **Desktop / mobile:** Same.
- **Accessibility:** `role="status"` when it appears live, else plain text.
- **Motion:** enter fade `dur-base`.
- **Deviation (0.14, #621):** a Host-only notice shows „Nur du siehst das“ as a small bold line with a divider under it, above the text, at every width; its action sits below the text. 0.12 drew it as a chip beside the text.

## AppIcon
**Scope:** [MVP] · **Ref:** Icon

> **Superseded in parts by [30-eigene-icons.md](30-eigene-icons.md) (0.37):** the prop is `icon`, a component: one of our own or Lucide's. The stroke is 2.75 with square caps and miter joins for both, set for the whole app and no prop. The offset stands.

Lucide wrapper.

- **Props / variants:** `name`, `size`, `strokeWidth = 2.5`, `offset?: colour` (active-state colour shadow)
- **States:** —
- **Slots:** —
- **Desktop / mobile:** —
- **Accessibility:** Decorative by default (`aria-hidden`); meaning comes from the label next to it.
- **Motion:** —

## CpNum
**Scope:** [1.0] · **Ref:** Num, DS Foundations

Live numbers (scores, timers, points) without layout jump.

- **Props / variants:** `value: string | number`, `face: score | timer`, `say?: string` (screen reader text), `animate?: boolean`
- **States:** static · counting (on change)
- **Slots:** —
- **Desktop / mobile:** —
- **Accessibility:** Visual digits `aria-hidden`, a visually hidden `say` (e.g. „noch 42 Sekunden“). Timers announce only at 30, 10, 5 s.
- **Motion:** count-up per digit with GSAP `snap: 1`, 0.4–0.8 s `power2.out`; reduced: instant.

## SkeletonCard
**Scope:** [1.0] · **Ref:** App Ende & Archiv 21, App Bibliothek 23

Loading placeholders in the real card shape.

- **Props / variants:** `shape: card | row`, `count`
- **States:** pulsing
- **Slots:** —
- **Desktop / mobile:** —
- **Accessibility:** Container `aria-busy="true"`; skeletons `aria-hidden`.
- **Motion:** opacity .55↔1, 1.2 s, stagger 0.08; reduced: static.

## EmptyState
**Scope:** [MVP] · **Ref:** M1 empty

Nothing to show yet.

- **Props / variants:** `title`, `text`, `compibertState = "sleep"`, `action?`
- **States:** —
- **Slots:** `#action`
- **Desktop / mobile:** Desktop row (Compibert left); mobile stacked, centred.
- **Accessibility:** Heading level fits the page.
- **Motion:** Compibert sleep loop; reduced: held pose.

## LockedOption
**Scope:** [1.0] · **Ref:** App Vorbereitung 05

„Bald verfügbar“ chip + locked style for not-yet-built options (the bracket until 0.39, the League until 0.40, loser modes until T12).

- **Props / variants:** `label = "Bald verfügbar"`
- **States:** —
- **Slots:** —
- **Desktop / mobile:** —
- **Accessibility:** Option gets `aria-disabled` + description from the shared note.
- **Motion:** —

## BaustelleZone
**Scope:** [MVP] · **Ref:** BaustelleZone.dc.html

Construction strip inside working pages (Home, create, poll): says what is not built yet.

- **Props / variants:** `title`, `text`, `chip = t("mvp.zone.chip")`, `compact?: boolean`, `sign = true`
- **States:** — (static)
- **Slots:** default (overrides text)
- **Desktop / mobile:** Desktop: copy top-left (max 600), scene 138 px: tape at −3°, 9 fence panels 150 × 100, sign at 30 %, cone bottom-right. Compact/mobile: 4 panels 112 × 82, scene 118, sign left. Fence overflows and is clipped by the 18 px rounded container.
- **Accessibility:** `role="note"` with `aria-label="Baustelle: <title>"`. Scene (tape, fence, sign, cone) `aria-hidden`. Never focusable, never a link.
- **Motion:** None. No looping tape (people idle on these pages).

## ConstructionPage
**Scope:** [MVP] · **Ref:** App MVP Terminfindung M4, BaustelleZone variant=hero

Full page for every route that is not built yet.

- **Props / variants:** `area: archiv | bibliothek | profil | brett | admin | generic` (copy keys `mvp.site.<area>.*`), `primaryTo` (poll or home), `secondary?: {label, icon, action}` (Profil: Abmelden)
- **States:** one per area
- **Slots:** —
- **Desktop / mobile:** Desktop: fills the stage (min-height = stage height), row: Compibert full 250 px with hard hat + text (title 56 px). Tape across the top at −4°, fence + barrier + sign + cone along the bottom (130 px). Mobile: stacked and centred, Compibert 170, title 36, 4 fence panels.
- **Accessibility:** `<h1>` = title; focus moves to it on route change. Decorative scene `aria-hidden`. Compibert `aria-hidden`.
- **Motion:** Compibert idle (breathing + blink) only. Reduced: still.

## NavSoonMarker
**Scope:** [MVP] · **Ref:** AppFrame (prop soon)

Small tape chip next to nav items that lead to a construction page.

- **Props / variants:** —
- **States:** —
- **Slots:** —
- **Desktop / mobile:** Desktop: 16 × 10 after the label. Mobile tab bar: top-right of the icon.
- **Accessibility:** `title="Baustelle"`; the nav item gets `aria-description="Baustelle"`.
- **Motion:** —

## AppShell
**Scope:** [MVP] · **Ref:** AppFrame, DS Frame

Layout frame: header, stage, side panel, mobile tab bar, host dock slot.

- **Props / variants:** `kind: hub | event | bare`, `panel?: boolean`
- **States:** —
- **Slots:** `#header`, default (stage), `#panel`, `#dock`, `#tabs`
- **Footer:** the PageFooter is the last child after the stage, on every page. Signed in it shows from md up (below md the user menu holds the links); signed out it shows at every width. While a Host dock is attached, the footer keeps 96 px of room under its links.
- **Desktop / mobile:** ≥ 980: header 64, stage max 1100 centred, panel 340 right (Event only), dock floating. < 980: header 56, content, bottom TabBar, crown button 56 bottom-right for hosts.
- **Accessibility:** Landmarks: `header`, `nav`, `main`, `aside`. Skip link „Zur Bühne springen“.
- **Motion:** —
- **Deviation (0.14, #621):** while a Clip shows on a device, the backdrop (#587) covers the page's regions: the header, the stage, the side panel, the footer and the tab bar are `inert`; the Clip, the Veto bar, the Host dock, sheets and toasts stay usable. Details: § ClipPlayer.

## AppHeader
**Scope:** [MVP] · **Ref:** AppFrame

Logo (Compibert head), hub nav or Event title + phase pill, invite button, sound toggle, avatar menu.

- **Props / variants:** `kind`, `title?`, `phase?: draft | poll | date_set | running | finished | archived`, `isHost`
- **States:** hub · event · bare
- **Slots:** `#actions`
- **Desktop / mobile:** Desktop shows wordmark + nav. Mobile: head logo only, Event title + pill wrap to 2 lines max.
- **Accessibility:** Logo links to Home; pill has text (dot is decorative).
- **Motion:** Logo Compibert reacts (idle → cheer/confused) via CompibertBus.
- **Deviation (0.20, #887):** `phase?` is `draft | poll | date_set | running | finished`; there is no `archived`.

## HubNav
**Scope:** [MVP] · **Ref:** AppFrame

Main navigation: Events, (Crews dropped, #692), Archiv, Bibliothek, Profil, (Admin). Bibliothek only for Users with the Host permission and the Platform admin; Admin only for the Platform admin.

- **Props / variants:** `current`, `canHost`, `isAdmin`, `soon: string[]` (MVP: archiv, bibliothek, profil)
- **States:** active (3 px hot underline, offset icon) · soon (NavSoonMarker)
- **Slots:** —
- **Desktop / mobile:** Desktop header nav; mobile = bottom TabBar with the same items.
- **Accessibility:** `<nav aria-label="Hauptnavigation">`, `aria-current="page"`.
- **Motion:** —

On a finished Event's address the current tab is Archiv, not Events, and the Event context row hangs on it (0.20, #886; see 15-header-eventseite § HubNav).

## PhasePill
**Scope:** [MVP] · **Ref:** AppFrame

Event phase chip in the header and on cards.

- **Props / variants:** `phase`
- **States:** Entwurf · Terminumfrage (info dot) · Termin steht (success dot) · Läuft (yellow, hot dot) · Beendet · Archiv
- **Slots:** —
- **Desktop / mobile:** —
- **Accessibility:** Text carries the meaning.
- **Motion:** —
- **Deviation (0.20, #887):** five states, no „Archiv“: Entwurf · Terminumfrage · Termin steht · Läuft · Beendet. Beendet is the last Phase; no Event is ever archived (`GLOSSARY.md` § Phase).

## HostDock
**Scope:** [1.0] · **Ref:** AppFrame, App Lobby 10

Host controls, reachable wherever the host sits.

- **Props / variants:** `actions: {key,label,icon,primary?,disabledReason?}[]` (max 3 + „Mehr“), `phase`
- **States:** expanded · collapsed to crown after 8 s idle · „Mehr“ open (sheet) · lifted above veto bar
- **Slots:** —
- **Desktop / mobile:** Desktop floating pill bottom-centre of the stage (`layer-dock`). Mobile: crown button 56 px bottom-right → bottom sheet with the same menu. MVP uses it for „Termin festlegen“, „Verschieben“, „Einladen“.
- **Accessibility:** `role="toolbar" aria-label="Host-Steuerung"`; shortcut **H** focuses it; arrows move inside.
- **Motion:** collapse/expand width `dur-slow ease-out`; reduced: instant.
- **Deviation (0.36.3, #1111):** the dock is not lifted above the Veto bar: in a Host's own Veto window it gives way to it, with its reason bubble, and comes back at the window's end. The Veto bar's „Mehr“ then has the same menu (`HostActionMenu`) or phone sheet (`HostActionSheet`) with what still applies (§ VetoWindow), and H focuses it. A Host without a Veto bar (on the Tribüne) keeps the dock.

## SidePanel
**Scope:** [1.0] · **Ref:** AppFrame

Event side panel with tabs Chat, Aktivität, Tabelle, Leute.

- **Props / variants:** `tab`
- **States:** per tab; unread badges
- **Slots:** one per tab
- **Desktop / mobile:** Desktop only (340 px). Mobile: the same content as bottom tabs.
- **Accessibility:** Tabs pattern.
- **Motion:** tab content crossfade `dur-fast`.

## ConnectionBanner
**Scope:** [1.0] · **Ref:** App Systemzustände 27

Realtime connection state.

- **Props / variants:** `state: ok | reconnecting | lost | back`
- **States:** nothing < 2 s · reconnecting (warning, after 2 s) · lost (hot, after 15 s, retry button) · back (success, 2 s)
- **Slots:** —
- **Desktop / mobile:** Full-width bar under the header.
- **Accessibility:** reconnecting/back `role="status"`, lost `role="alert"`. Input is queued, never lost.
- **Motion:** slide down `dur-base`; Compibert → confused (prio 4).

## FullScreenState
**Scope:** [MVP] · **Ref:** App Systemzustände 31, App Einstieg 07

Loading, invalid link, deleted Event, 404, no permission, generic error.

- **Props / variants:** `kind`, `errorId?`
- **States:** one per kind
- **Slots:** `#actions`
- **Desktop / mobile:** Centred column; Compibert bust (confused for errors, think for loading).
- **Accessibility:** Focus to `<h1>` on mount.
- **Motion:** Compibert only.

## SoundToggle
**Scope:** [1.0] · **Ref:** AppFrame

Global mute (header).

- **Props / variants:** —
- **States:** on · muted
- **Slots:** —
- **Desktop / mobile:** Header right.
- **Accessibility:** IconButton with `aria-pressed`, label „Ton aus/an“. Persisted per device.
- **Motion:** —

## BootSplash
**Scope:** [1.0] · **Ref:** App Einstieg 01, Compibert Momente 3b

„Reinsprinten“ boot: Compibert runs in, letters spring up, skid, wave.

- **Props / variants:** —
- **States:** boot (first visit per 24 h) · loading (short) · reduced
- **Slots:** —
- **Desktop / mobile:** Same, scaled.
- **Accessibility:** Tap/any key skips. `aria-live` „COMPIES lädt“.
- **Motion:** see 04-motion § Boot.

## UserAvatar
**Scope:** [MVP] · **Ref:** Avatar, DS People

Person everywhere (board, poll matrix, chat).

- **Props / variants:** `user: {name, avatarUrl?}`, `size: 24 | 32 | 40 | 48 | 80 | 120`, `team?: 1–8`, `host?: boolean`, `online?: boolean`, `showPresence?: boolean`, `lifted?: boolean`
- **States:** default · offline (greyscale + hollow ring) · lifted (scale 1.08 + `shadow-lift`, while dragging) · bounce-back (lost slot) · emote rising above
- **Slots:** —
- **Desktop / mobile:** —
- **Accessibility:** `alt` = name; team/host/presence added to the accessible name („Kitty, Team Rot, online“).
- **Motion:** drop: `scale .6→1.12→1`, 0.34 s pop; bounce-back 0.6 s spring.

## TeamMark
**Scope:** [1.0] · **Ref:** TeamMark

Team colour + symbol; never colour alone.

- **Props / variants:** `team: 1–8`, `size`
- **States:** —
- **Slots:** —
- **Desktop / mobile:** —
- **Accessibility:** Name in text next to it; mark `aria-hidden` unless standalone (then `aria-label="Team Rot"`).
- **Motion:** —

## TeamChip
**Scope:** [1.0] · **Ref:** DS People

Team name label (mark + name), truncates with full name on hover/focus.

- **Props / variants:** `team`, `name`, `compact?`
- **States:** full · compact (mark only in tight rows)
- **Slots:** —
- **Desktop / mobile:** 36 px.
- **Accessibility:** `title` + accessible full name.
- **Motion:** —

## TeamNameBuilder
**Scope:** [1.0] · **Ref:** DS People

Each member adds one word (≤ 12 chars) to the team name.

- **Props / variants:** `team`, `words: {user, word}[]`, `myWord`, `frozen`, `canReset`
- **States:** empty (colour name) · editing (counter, spaces stripped with hint) · frozen (readonly, after kick-off) · host reset
- **Slots:** —
- **Desktop / mobile:** Inline in the TeamZone header; mobile in the team sheet.
- **Accessibility:** TextField rules; live region for the composed name.
- **Motion:** new word pops in `dur-slow ease-pop`.
- **Deviation (0.12, #425):** there is no `frozen` state. A Player changes their word at any time until the Finish, a Player the Host moved in after the start included. Once the team has its first word, the builder collapses to the name with a pencil button that opens the field again. The Host's reset to the colour name stays at any time and clears the team's words; the Host never types a word. The TeamZone shows no lock for the name.
- **Deviation (0.18.1, #948):** writing follows being in the team, whatever the role. A Host seated in a team has the field and the pencil in that team's band and writes a word like any other Player; a Host on the Stands has no field in any band. The reset stays the Host's alone, on every team with a name from words, the Host's own team included.

## GameBoard
**Scope:** [1.0] · **Ref:** DS People, App Lobby 09

The lobby: teams, bench, stands; drag and drop.

- **Props / variants:** `teams[]`, `bench[]`, `stands[]`, `teamSize`, `phase`, `role: host | player`, `me`
- **States:** poll (team slots locked „Teamwahl öffnet, sobald der Termin steht“) · open · dragging · drop target · full/refused · lost slot (bounce-back + toast „X war schneller“) · running (teams locked for players) · uneven (host notice)
- **Slots:** —
- **Desktop / mobile:** Desktop grid of TeamZones (2–4 columns by container width) + bench + stands rows. Mobile: teams stacked, bench/stands as rows; drag = long-press 300 ms.
- **Accessibility:** Every avatar: focus + Enter opens MoveToMenu („Verschieben nach …“). Drop zones announce „Team Rot, 1 von 2 frei“. Players can only move themselves; host moves everyone.
- **Motion:** GSAP Draggable or pointer events; drop = Flip from old slot; refused = bounce-back.
- **Deviation (0.12, #425):** the board has the teams and one zone, the Tribüne (`stands[]`); there is no `bench[]`. See § BenchZone / StandsZone.

## TeamZone
**Scope:** [1.0] · **Ref:** DS People

One team (or FFA player slot) on the board.

- **Props / variants:** `team`, `members[]`, `size`, `locked`, `lockReason`, `isDropTarget`
- **States:** open · drop target (dashed → solid, sparkle) · full · locked (poll / running) · winner glow (after a game)
- **Slots:** `#header` (TeamChip + TeamNameBuilder)
- **Desktop / mobile:** Container-query: 2-col slots ≥ 260 px, else 1-col.
- **Accessibility:** `role="group"` + name.
- **Motion:** drop-target wake `dur-fast`.

## BenchZone / StandsZone
**Scope:** [1.0] · **Ref:** DS People

Unlimited zones: substitutes (Bench) and spectators (Tribüne).

- **Props / variants:** `people[]`
- **States:** empty · filled · drop target
- **Slots:** —
- **Desktop / mobile:** Horizontal wrap; mobile rows.
- **Accessibility:** as TeamZone.
- **Motion:** as TeamZone.
- **Deviation (0.12, #425):** Bench and Tribüne are one zone, the Tribüne, for every Member not in a team, whether they will play later or only watch. Arrivals through the Invite link and the Players of a removed team land there; from there Players move into the teams. No sub-line „Zuschauer, spielen nicht mit“, and no copy says Bench anywhere („Von der Tribüne nachziehen“). The reference artboards still show two zones.

## MoveToMenu
**Scope:** [1.0] · **Ref:** DS People

Keyboard/touch alternative to dragging.

- **Props / variants:** `person`, `targets[]` (with disabled reasons)
- **States:** open · target disabled (full, locked)
- **Slots:** —
- **Desktop / mobile:** Desktop popover; mobile bottom sheet.
- **Accessibility:** `role="menu"`, `aria-expanded` on trigger.
- **Motion:** popover fade `dur-fast`.

## PlayerList
**Scope:** [1.0] · **Ref:** DS People

„Leute“ tab: everyone by zone, online state, move menu.

- **Props / variants:** `people[]`, `role`
- **States:** host (menu on every row) · player (menu on own row only)
- **Slots:** —
- **Desktop / mobile:** Panel tab / mobile tab.
- **Accessibility:** List with sections; row menu button labelled.
- **Motion:** —

## ProfileForm
**Scope:** [MVP] name only · [1.0] full · **Ref:** App Einstieg 03, App Bibliothek 25

Display name, avatar (provider or upload), linked accounts, settings.

- **Props / variants:** `user`
- **States:** provider image · uploading (progress) · name missing (error) · last account (can't unlink)
- **Slots:** —
- **Desktop / mobile:** Single column max 560.
- **Accessibility:** Form semantics; upload button with file input.
- **Motion:** —

## EventStepper
**Scope:** [1.0] (MVP: date step only = M2) · **Ref:** App Vorbereitung 05

Guided 8-step setup: Name, Format, Anzahl Spiele, Punktetabelle, Auswahlmodus, Spielepool, Tiebreaker-Pool, Termin.

- **Props / variants:** `event`, `step`
- **States:** per step; error per step; done
- **Slots:** one per step, `#info`
- **Desktop / mobile:** Desktop: step list left (230), form centre, InfoSheet right (340) on format/mode/tie steps. Mobile: progress bar (8 segments), form, info via button + bottom sheet, sticky footer Zurück/Weiter. The info button's glyph is the bare „?“ (`QuestionMark`, as § HintElement), the circle being the button's own (#616); the desktop info column's heading keeps `CircleHelp`.
- **Deviation (0.14, #621):** „Mobile: … sticky footer Zurück/Weiter“ became one rule for every width: the footer is a pill fixed at the window's bottom (`bottom-4`, `layer-sticky`) on every step, its right edge on the form column's right edge; on a step without the info column (from 980 px) it is inset by that column's width and gap (356 px), so Weiter does not move between steps. „Zurück“ appears left of „Weiter“ from step 2. The form reserves the pill's height (`pb-40`), and a blocked reason above the pill is capped at 320 px (#613).
- **Accessibility:** Step list `aria-current="step"`; „Schritt n von 8“ in the heading.
- **Motion:** step change crossfade `dur-base`.

## InfoSheet
**Scope:** [1.0] · **Ref:** App Vorbereitung 05

Explains every format/mode with „So läuft's“, „Gut für“, „Achtung“ + example run.

- **Props / variants:** `topic: ffa | teams | admin | wheel | pickBan | loserPick | loserAdv | tiebreaker`
- **States:** —
- **Slots:** —
- **Desktop / mobile:** Desktop side column; mobile bottom sheet.
- **Accessibility:** Headings per section.
- **Motion:** content swap fade `dur-fast`.

## PointsTableEditor
**Scope:** [1.0] · **Ref:** DS Scoring

Linear / Winner takes all / custom points per place.

- **Props / variants:** `preset`, `custom[]`, `parties`
- **States:** preset · custom · error (worse place > better place)
- **Slots:** —
- **Desktop / mobile:** —
- **Accessibility:** Steppers per row; error linked to row.
- **Motion:** —

## GamePoolPicker
**Scope:** [1.0] · **Ref:** App Vorbereitung 05

Fill wheel/pick pool and tiebreaker pool from the library with suggestions.

- **Props / variants:** `pool[]`, `suggestions[]`, `kind: main | tiebreaker`, `required` (for the pool warning)
- **States:** suggested · in pool · pool warning (host only)
- **Slots:** —
- **Desktop / mobile:** Desktop 4-col cards + 2-col rows; mobile 2-col cards.
- **Accessibility:** Add/remove buttons labelled with the game name.
- **Motion:** card into pool: Flip `dur-slow`.

## PollSlotCard
**Scope:** [MVP] · **Ref:** M3

One proposed date in the poll.

- **Props / variants:** `slot: {startsAt}`, `counts: {yes, maybe, no}`, `total`, `myVote`, `best`, `canPick` (host), `notes` (NoteRow[]), `myNote`; emits `note(text)`
- **States:** not voted (all options neutral) · voted (selected option filled: Ja success with a check, Meh warning text only, no icon (#50), Nein error red with dark text (`bg-error text-on-error`) with an x) · best (3 px focus border, card shadow, „Bester Termin“ chip) · confirmed
- **Notes (#102):** an „Anmerkungen“ NoteList sits under the counts (also on a past card). Under Ja / Meh / Nein a NoteEditor offers the User's own Note once voted: „+ Anmerkung“ without a Note, „Deine Anmerkung · sehen alle“ with the Note text and a pencil, and the editor (#124); choosing Meh opens its field by itself, unfocused. A past card has the list but no button.
- **Slots:** —
- **Desktop / mobile:** Desktop 4 columns; mobile 1 column. Host on desktop gets „Termin festlegen“ in the card.
- **Accessibility:** Options = `role="radiogroup"` labelled with the slot („Sa 25.10. 20:30“); chip text says best.
- **Motion:** bar widths tween `dur-slow ease-out` on new votes; best chip pops `ease-pop`. Reduced: instant.

## PollMatrix
**Scope:** [MVP] · **Ref:** M3

„Wer kann wann?“: everyone × every slot.

- **Props / variants:** `people[]`, `slots[]`, `votes` (each may carry a `note`), `me`
- **States:** cells: Ja (check, circle, success) · Meh (minus, circle, warning) · Nein (x, square, error red with dark text) · Noch offen (dashed circle)
- **Notes (#102, #125):**
  - A cell with a Note is a `<button type="button" aria-haspopup="dialog">`, 44 × 44, radius 12, `paper-2` on hover and while its popover or dialog is open. The 26 px vote mark sits inside; a 10 px `primary` dot with a `line` border sits at its top-right corner (`aria-hidden`). Every vote cell has the same 44 px box, so rows are even.
  - **Input type decides, not width:** a mouse gets the NotePopover on hover and on focus; touch and pen get the NoteDialog from a tap; the keyboard gets the popover on focus and the dialog on Enter or Space. A mouse click opens nothing more, its popover is already open. Focus that follows a tap is ignored. The last pointer type is read from a `pointerdown` on the document, a `keydown` resets it.
  - Leaving the cell closes the popover after 120 ms; entering the cell or the popover cancels that (WCAG 1.4.13). Blur and Esc close it, focus stays. Scrolling the matrix or the page closes it. On keyboard focus the matrix first scrolls a cell that is under the sticky column or past the right edge by the overlap + 8 px, and that scroll doesn't close the popover. Any open by focus (also the browser's own scroll into view) ignores scroll-close for two animation frames. The state machine lives in `useNoteReveal` (`app/composables`); PollMatrix keeps the table, the CSV and the wiring.
  - One popover and one dialog per matrix, not one per cell.
  - **No `title` anywhere in the matrix.** The cell's name is its sr-only text, „Meh: kann maximal bis 20:30“ (the row header gives the Member). The popover is visual only (`aria-hidden`, no `aria-describedby`), since the button's name already says everything and a link would read the Note twice. The dialog is a real dialog. The CSV export writes the same text in the cell.
- **Slots:** —
- **Desktop / mobile:** Desktop name column 200 + equal columns; mobile 130 + 72 px columns, horizontal scroll only when the Slots don't fit. Headers show the day and the time on separate lines, never cut.
- **Accessibility:** Real `<table>` with row/column headers; every cell has its text equivalent („Ja“) as sr-only text, no `title`.
- **Motion:** cell change pop `dur-base ease-pop`.

## NotePopover
**Scope:** [MVP] · **Ref:** Footer und Anmerkungen 4a · **Spec:** 10-footer-und-anmerkungen § NotePopover

The Note of a matrix cell on mouse hover or keyboard focus (#125).

- **Props / variants:** `open`, `anchor: HTMLElement | null`, `name`, `image`, `value: yes | maybe | no`, `note`
- **States:** closed · open (hover) · open (focus)
- **Slots:** —
- **Desktop / mobile:** `<Teleport to="body">`, `position: fixed`, `layer-sheet`: above the sticky column and the HostDock, below modals. Width `min(280px, 100vw − 24px)`. Prefers above the cell (12 px gap), flips below when there is no room (an 80-character Note always fits on one side, so it ignores the `maxHeight` that `placeNotePopover` returns when a box fits neither, which the game Notes popover applies, #494); centred on the cell and clamped 12 px from the viewport edges, the arrow stays 20 px inside the box and points at the cell (`placeNotePopover`, `app/utils/common/note-popover.ts`). The vote chip uses the cell's fill (Nein stays `error`).
- **Accessibility:** `aria-hidden`, no role, not linked: the cell's sr-only text already says it. Pointer can move onto it (close delay 120 ms).
- **Motion:** enter `opacity 0→1` + `y 4→0` (from below `−4→0`), `dur-fast`, `ease-out`. Reduced: fade only.

## NoteDialog
**Scope:** [MVP] · **Ref:** Footer und Anmerkungen 4a (touch) · **Spec:** 10-footer-und-anmerkungen § NoteDialog

The same content as a small centred dialog for touch and pen (#125). Not a bottom sheet.

- **Props / variants:** `open`, `name`, `image`, `value`, `note`; emits `close`
- **States:** open · closed
- **Slots:** —
- **Desktop / mobile:** the same at every width: card `max-width: 320px`, 24 px from the edges, `layer-modal`.
- **Accessibility:** `role="dialog"`, `aria-modal="true"`, labelled by the Display name. Focus lands on „Schließen“ and stays inside (`useDialog`). The ✗, a tap on the overlay and Esc close it; focus returns to the cell.
- **Motion:** as ConfirmModal.

## DateConfirmDialog
**Scope:** [MVP] · **Ref:** M3 confirm

Host confirms a slot.

- **Props / variants:** `slot`, `counts`, `notes` (NoteRow[])
- **Notes (#102):** each option lists its Notes (NoteList) under its counts.
- **States:** open · saving · selected option (filled radio dot, 3px focus-blue border, light focus-blue wash; unselected options: hollow dot). The option that opened the dialog, else the Best slot, starts selected.
- **Slots:** —
- **Desktop / mobile:** ConfirmModal / bottom sheet.
- **Accessibility:** as ConfirmModal.
- **Motion:** as ConfirmModal.

## DateSetCard
**Scope:** [MVP] · **Ref:** M3 set

Confirmed date with calendar tile, .ics download, reschedule (host).

- **Props / variants:** `startsAt`, `isHost`, `icsUrl`, `notes` (NoteRow[], read-only)
- **Notes (#102):** an „Anmerkungen“ NoteList with the Notes of the Slot the Date came from, also after a Reschedule. None for a Date set directly.
- **States:** player · host
- **Slots:** —
- **Desktop / mobile:** Desktop row; mobile stacked.
- **Accessibility:** Date as `<time datetime>`.
- **Motion:** tile drops in `y −20→0` 0.45 s `back.out(2)`, once.

## NoteList
**Scope:** [MVP] · **Ref:** — (#102, built from existing parts, no design of its own)

The Notes on the Votes of one Slot.

- **Props / variants:** `notes: NoteRow[]` (`userId`, `name`, `isMe`, `value`, `note`), in the order of the rows in „Wer kann wann?“.
- **States:** empty (renders nothing) · list: a small bold „Anmerkungen“ heading, then one row per Note: the name (your own as „Name (du)“), a 10 px dot in the Vote's colour with a 2 px line border, the text.
- **Slots:** —
- **Desktop / mobile:** same; long text wraps.
- **Accessibility:** a real list. The dot is `aria-hidden`; the Vote's label („Meh“) follows the name as screen-reader text, so the colour is not the only signal.
- **Motion:** —

## NoteEditor
**Scope:** [MVP] · **Ref:** — (#102, built from existing parts, no design of its own)

The User's own Note on their Vote, inside a PollSlotCard.

- **Props / variants:** `note`, `voted`, `past`; emits `save(text)`; exposes `open(focus)`, `closeIfUntouched()`. Ref: Footer und Anmerkungen 5a, 5b (spec `10-footer-und-anmerkungen § NoteEditor`, #124).
- **States:**
  - no Vote or past: nothing;
  - voted without Note: text button „+ Anmerkung“ (13 / 700, 44 px hit area, `aria-label` „Anmerkung hinzufügen“);
  - voted with Note: „Deine Anmerkung · sehen alle“ (12 / 700 ink-2) and the Note (13 / 600), with a pencil IconButton „Anmerkung bearbeiten“ (32 px);
  - editing: a top row („Anmerkung“ label 13 / 800, „sehen alle“ 12 / 600 ink-2, and the counter `n/80` in mono on the right, `warning-fg` from 72, otherwise ink-2); below it a text area (`rows=1`, grows with its text via `field-sizing: content`, with a height fallback on input, no inner scrollbar, `resize: none`; placeholder „z. B. kann maximal bis 20:30“); below that ✓ IconButton „Anmerkung speichern“ (`tone="success"`, 36 px) and ✗ IconButton „Abbrechen“ (`tone="error"`, 36 px), right-aligned, nothing else. No help text.
  - The root has a 2 px dashed `line-soft` rule above it while voted or editing.
- **Slots:** —
- **Desktop / mobile:** same, inline in the card; the text area takes the card's width at 390 px.
- **Behaviour:** line breaks are not allowed: Enter saves (not while IME composing, never a line break, Shift+Enter saves too); pasted line breaks become spaces (as the server stores them); a rewrite (line break, cut) keeps the caret where it was; input stops at 80 characters as the User sees them (`characterCount` / `cutToCharacters`, no native `maxlength`).
- **Accessibility:** the label belongs to the text area; „sehen alle“ is its `aria-describedby`. The counter is `aria-hidden`; a polite live region announces „Noch {n} Zeichen“ from 64 characters (80 %, as the TextField). Enter and ✓ save, Escape and ✗ cancel. Opened by the button or the pencil it focuses the text area; opened by choosing Meh it does not take the focus. After closing by the User, focus moves to the pencil (saved) or „+ Anmerkung“ (empty or cancelled). Saving an empty field removes the Note.
- **Not built:** a saving spinner and an error state in the editor. Saving stays optimistic: the editor closes at once, and a failed Vote rolls back with its toast (as before).
- **Motion:** border colour `dur-fast` is not built; nothing animates.

## CalendarSheet
**Scope:** [MVP] · **Ref:** Sheet (#81, built from existing parts, no design of its own)

The choice behind „In den Kalender“, the one calendar button of the Event. Every Member can open it. Google and Outlook open a new, pre-filled event in that calendar; the file is the calendar file download.

- **Props / variants:** `open`, `view` (the Event view). One dated Session: „Google Kalender“, „Outlook“, „Apple & andere (.ics)“. Several dated Sessions: „Apple & andere (.ics) – alle Termine“ first, then one row per dated Session („Session 2 · Sa 24.10.“) with „Google“ and „Outlook“.
- **States:** closed · open. Stays closed while no Session has a Date.
- **Slots:** —
- **Desktop / mobile:** the Sheet (right on desktop, bottom on phones). Every button is `AppButton` secondary, size card (48 px). A Session row is the Slot editor's row card, with its two buttons side by side.
- **Accessibility:** as Sheet. Google and Outlook are links that open a new tab (`rel="noopener noreferrer"`, trailing external-link icon); the file is a `download` link. Each Session row is a `role="group"` named by its label. The trigger carries `aria-haspopup="dialog"`.
- **Motion:** as Sheet.

## InviteLinkCard
**Scope:** [MVP] · **Ref:** App Einstieg 06, M2 done

Show, copy and rotate the invite link.

- **Props / variants:** `url`, `canRotate`
- **States:** link · copied (toast) · rotate confirm (hold 1 s) · rotated
- **Slots:** —
- **Desktop / mobile:** Desktop dock „Einladen“ sheet; mobile bottom sheet.
- **Accessibility:** Copy button announces „Link kopiert“.
- **Motion:** —

## SlotEditSheet
**Scope:** [MVP] · **Ref:** — (the create form's Slot row, in a Sheet; #15, #85)

The Host's „Termine bearbeiten“, from the host dock while the Date poll is open: the open Slots, changed, removed and added.

- **Props / variants:** `open`, `slug`, `slots: {id, startsAt, votes}[]`
- **States:**
  - list: each open Slot in time order with „Ändern“ and remove. Without Votes, remove is an IconButton; with Votes, a HoldToConfirmButton under „N Stimmen gehen verloren“.
  - changing (one row at a time): „Ändern“ turns the row into the DateTimeField, prefilled with the Slot's time, with „Speichern“ and „Abbrechen“. The rules and messages of adding apply (in the future, not another Slot's minute; the Slot's own minute is fine). A Slot with Votes says „Die Stimmen bleiben erhalten – sag der Gruppe Bescheid.“: the Votes stay and Members are not told. Saved, the row closes and the list re-sorts, so the Slot may move. A Slot that became a Date meanwhile is refused with „Dieser Termin steht schon fest.“
  - adding: DateTimeField + „Termin hinzufügen“ (dashed). Full at 16 Slots: „Höchstens 16 Vorschläge.“ instead.
- **Slots:** —
- **Desktop / mobile:** Sheet.
- **Accessibility:** The changing field is named by the Slot's current time. „Speichern“ and „Termin hinzufügen“ stay focusable while blocked (`aria-disabled`), with the rule's message on the field.
- **Motion:** as Sheet.

## GameCard
**Scope:** [1.0] · **Ref:** GameCard

A game in library, pool, wheel lists, pick & ban.

- **Props / variants:** `game: {title, players, formats, coverUrl}`, `state: default | banned | picked | vetoed | drawn | disabled`, `team?`, `order?`, `layout: card | row`, `selected`, `suggested`, `inPool`
- **States:** as `state`; banned/picked carry the acting team mark; disabled explains why
- **Slots:** `#actions`
- **Desktop / mobile:** —
- **Accessibility:** Card is not a button unless selectable (then `aria-pressed`).
- **Motion:** ban: stamp `scale 2.2→1, rotate −8°` 0.4 s; pick: slap into order strip (Flip).
- **Deviation (0.12, #425):** on the Event page (Spielepool in „So wird gespielt“, „Zuletzt gezogen“ under the wheel, „Gerade dran“ on the open Rounds) a game is a tile with picture and name only, for the Host too; the pool's tiles sit side by side in a grid. A tap opens the game dialog (a sheet below md, a dialog from md up): the library entry, read-only. The Host sees players, Suitabilities, all Tags, the Price, the Notes and „In der Bibliothek öffnen“; a Member sees picture, name, players, Suitabilities and the Price, never Tags or Notes. No Clip in the dialog. On „Gerade dran“ the Host's Notes stay open under the tile. In the compact game browser (both pool pickers, „Nächstes Spiel setzen“) and on the chosen games of step „Spiele“, a game with Notes gets a Notes button that opens them in a popover from md up and a sheet below.
- **Deviation (0.14, #608):** a card lifts where the card itself can be clicked: the library's cards (the name is a link stretched over the card) and the Event's game tiles (the name is a button that opens the game dialog). A card in a picker, in the Veto window and in the Clip stays still.
- **Deviation (0.14, #621):** the name reserves two lines, in the tile and from sm (600 px) in the library card (#612, #707). The Tags sit on one line at the card's bottom, so every card of a row shares their top edge; „+N“ is a button whose popover lists every Tag (#614).
- **Deviation (0.19, #711):** the Tags fill two lines of the card by width, none cut short, and the ones that do not fit sit behind „+X“ at the end of the second line; in a row they fill one line the same way. A Tag wider than the whole line is the only one cut, with its full word as its tooltip. The Tag block is 52 px high on a card, whatever it holds, with the spare room above the Tags; a card without Tags keeps the same room (an `aria-hidden` spacer) while some card of its list has Tags, so every card of the grid is as high.

## LuckyWheel

**Scope:** [1.0] · **Ref:** GameWheel, App Spielrunde 11

„Show-Rad“: bulb rim, pins, flapper; spins on all devices in sync.

- **Props / variants:** `entries: {id, label, colour}[]`, `hidden?: boolean`, `placeholders?: string[]`, `spin?: {startAt, durationMs, resultIndex, offset}` (from server), `canSpin`, `muted`
- **States:** idle (bulbs blink) · spinning (bulbs chase, flapper kicks per pin, tick) · braking (last 40 %) · stopped (bulbs flash, winner outline) · reveal (hidden: fake name → real, 0.5 s after stop) · slice removing · put back · refill
- **Slots:** `#center`, `#controls` (host)
- **Desktop / mobile:** Desktop 420 px; mobile fits width (max 340). Never resizes during a spin.
- **Accessibility:** `role="img"` with label „Glücksrad mit 9 Spielen“; live region announces result („Glücksrad: Counter-Strike 2“). Spin button for host only.
- **Motion:** see 04-motion § Wheel.
- **Deviation (0.13):** the look is the reference's skin `show` and keeps its colours in both Appearances; the card around it follows the Appearance. The spin has no Host setting: the server draws 6 to 10 s for each spin. Compibert stands beside it as the bust behind the wheel (#526, hand-off 16, `LuckyWheelMascot`).
- **Deviation (0.13.2, #521, #523, #524, #526):** under reduced motion the bulbs are steady, all lit (#521); the pops at the stop are functions of the server time, one `EASE.pop` over three keyframes (#523); the refill after a put back runs on the page's own clock and never during a spin (#524); `LuckyWheelMascot`'s props are the spin's two instants `{spinStartAt, stopAt}` (not `{startAt, durationMs, hidden}`), `hidden`, `reduced`, `width` and the wheel's clock `now`, and the Vue rig has the state `excited` and the variant `bust` (#526). The numbers are in 04-motion § Lucky Wheel.

## ClipPlayer
**Scope:** [1.0] · **Ref:** App Spielrunde 11, App Systemzustände 30

30 s YouTube excerpt, synced.

- **Props / variants:** `videoId`, `start`, `length = 30`, `startAt` (server), `canSkipForAll` (host)
- **States:** playing with sound · autoplay blocked (muted + big „Ton aktivieren“) · muted by me · closed by me · skipped by host · ended
- **Slots:** —
- **Desktop / mobile:** Desktop overlay over the stage (`layer-clip`), 16:9 max 720; mobile top, full width.
- **Accessibility:** Controls labelled; closing is personal („Für mich schließen“).
- **Motion:** open `scale .96→1, fade` `dur-slow`; close `dur-base`.
- **Deviation (0.13):** `length` is 10 to 120 s (default 30). In a Session the player takes no pointer and no keyboard input from anyone; nothing is laid over it and nothing is cropped, so YouTube's title shows for the first seconds. A player that pauses for any other reason resumes at the synced second. Mute and „Für mich schließen“ stay with every Member, „Clip überspringen“ with the Host (#501).
- **Deviation (0.13.2, #550, #584):** on a phone held sideways (below md = 980 px, at least 656 px wide and at most 480 px high: the `sideways` variant in `compies-theme.css`) the player is the left column and the Veto bar the right one (`--cp-veto-side-w`, 16.5rem), so no fixed element lies over the video. The two labels „Ton aktivieren“ and „läuft für alle“ are visually hidden there, their names kept. For a viewer who gets no Veto bar (the Stands, a Host outside the Parties) the Clip is centred, as upright.
- **Deviation (0.14, #621):** while a Clip shows on a device, a backdrop (`ClipBackdrop`, `layer-backdrop`, `bg-backdrop`) darkens the page. The header, the stage, the side panel, the footer and the tab bar are `inert`: they take no click, tap or key. The Clip, the Veto bar, the Host dock (on a phone the crown button), sheets and toasts stay usable. The backdrop shows exactly while the Clip does (the page reads `ClipOverlay`'s `shown`: the read that carries the Clip starts it, the Clip's ticker ends it, the read after a skip ends it, „Für mich schließen“ ends it at once). A click on it does nothing, the page behind does not scroll, and nothing is laid over the player. The card of a game without a video and the card after a failed player count as the Clip. A device that opens the page while a Clip runs gets the backdrop and the `inert` in the server's HTML, with no fade (the Clip has no enter animation on a hard load either), so the page is never lit and usable behind a running Clip (#699).

## VetoWindow
**Scope:** [1.0] · **Ref:** VetoWindow

60 s veto phase per drawn game.

- **Props / variants:** `game`, `determinedAt`, `party: {vetosLeft, usedBy?}`, `revealed?: {partyId, by}[]`
- **States:** running (timer, clip first 30 s) · clip closed (30 s left) · own party vetoed (sealed, visible to own party only) · no vetos left · last 10 s (timer ticks, pulse) · reveal (all at once) · no veto: game is played
- **Slots:** —
- **Desktop / mobile:** Desktop bar at the bottom of the stage (`layer-veto`, above clip). Mobile action bar above the tab bar, thumb reach.
- **Accessibility:** HoldToConfirmButton „Veto (1 s halten)“; timer announces 30/10/5 s; reveal announced via live region.
- **Motion:** see 04-motion § Veto.
- **Deviation (0.13):** the window is not 60 s: it lasts the game's clip length plus 30 s, 30 s without a Clip, and a skipped Clip ends it 30 s after the skip if that is sooner. The states „clip first 30 s“ and „clip closed (30 s left)“ read accordingly (`GLOSSARY.md` § Veto window).
- **Deviation (0.13.2, #550):** on a phone held sideways the bar is the right column, 16.5rem wide, beside the Clip, with its bottom offsets as upright (a Host's crown button stays free); its hint line is visually hidden (`sr-only`) and the locked pill's stamp is smaller. Upright and desktop unchanged.
- **Deviation (0.36.3, #1111):** for the Host the bar stands where the Host dock was and has „Mehr“ after the clock (the word from lg, the „…“ alone below), which lists what the server takes while the window runs, in the dock's groups: „Clip überspringen“ while a Clip runs (it ends the window sooner), „Bonus-Veto geben“, „Münzwurf“, „Countdown“, „Einladen“, the Dates while a Session polls, „Einstellungen“. Spinning, setting a game, ending the Session, finishing and deleting are left out. The menu is 320 px wide, flush with the bar's left edge, 10 px above it. It never lies over the Clip (YouTube forbids covering the player, #509): beside a Clip it narrows to the room left of it, down to 240 px (a window from about 1280 px), and where that is too little and it does not fit under the Clip it is the sheet. Between md and lg the bar wraps to two rows (radius 20) while it also offers „Zum Video“.

## CoinFlip
**Scope:** [1.0] · **Ref:** Coin3D, Game Options 1i

Who starts in Pick & Ban. Kopf = Compibert head (yellow), Schwanz = tail (cobalt).

- **Props / variants:** `flip?: {startAt, result: head | tail}`
- **States:** ready · in the air · landed · result banner
- **Slots:** —
- **Desktop / mobile:** Desktop 220 px coin; mobile 160.
- **Accessibility:** Live region announces „Kopf: Wilde Gurken fangen an“.
- **Motion:** see 04-motion § Coin.
- **Deviation (0.31, #1066):** Pick & Ban has no starting Coin flip: [25-pick-und-ban.md](25-pick-und-ban.md) replaces what this entry says about Pick & Ban. The Coin flip itself stays.

## PickBanBoard
**Scope:** [1.0] · **Ref:** App Spielrunde 13

Snake order, current turn, pool, play order.

- **Props / variants:** `order: {party, action: ban | pick}[]`, `turnIndex`, `pool[]`, `myParty`
- **States:** our turn (banner in team colour + hold bar „X bannen“) · their turn (waiting) · bans done → picks · final play order
- **Slots:** —
- **Desktop / mobile:** Desktop: order strip top, pool grid, play order right. Mobile: strip scrolls, action bar bottom.
- **Accessibility:** Turn banner is a live region.
- **Motion:** ban stamp, pick slap (Flip), turn change `pb-turn`.
- **Deviation (0.31, #1066):** [25-pick-und-ban.md](25-pick-und-ban.md) replaces this entry.

## LoserBanPanel
**Scope:** [1.0] (after T12) · **Ref:** App Spielrunde 12

Loser's Advantage: last place bans one game before each spin.

- **Props / variants:** `bannerParties[]`, `wheelEntries[]`, `myParty`
- **States:** we ban · others wait · two last places ban in table order · banned → host spins
- **Slots:** —
- **Desktop / mobile:** as PickBanBoard.
- **Accessibility:** as PickBanBoard.
- **Motion:** slice removal as wheel.

## LoserPickPanel
**Scope:** [1.0] (after T12) · **Ref:** App Spielrunde 14

Loser's Pick: last place chooses from the pool.

- **Props / variants:** `picker`, `pool[]`
- **States:** we choose · others wait · veto window · after veto: choose again · tie for last → wheel
- **Slots:** —
- **Desktop / mobile:** —
- **Accessibility:** —
- **Motion:** —

## NextGamePicker
**Scope:** [1.0] · **Ref:** App Spielrunde 15, App Lobby 10

Host sets the next game directly (Admin-Wahl and fallback in every mode).

- **Props / variants:** `pool[]`, `library[]`
- **States:** choosing · set → clip
- **Slots:** —
- **Desktop / mobile:** Sheet.
- **Accessibility:** Searchable list.
- **Motion:** —

## ResultEntry
**Scope:** [1.0] · **Ref:** DS Scoring, App Spielrunde 16

Host orders parties into places; ties; optional cosmetic score.

- **Props / variants:** `parties[]`, `pointsTable`, `editingGame?`
- **States:** sorting · tie toggle „gleichauf“ (1, 1, 3) · score entered · players waiting · correction mode
- **Slots:** —
- **Desktop / mobile:** Desktop drag list; mobile up/down buttons + drag handle.
- **Accessibility:** Arrow buttons per row („Nach oben“), live region for the order.
- **Motion:** row reorder Flip 0.62 s spring.

## Leaderboard
**Scope:** [1.0] · **Ref:** DS Scoring, App Spielrunde 17

Live standings.

- **Props / variants:** `standings[]`, `played`, `total`, `lastWinner?`
- **States:** after game (mini celebration) · calm · end (ceremony or tiebreaker)
- **Slots:** —
- **Desktop / mobile:** Side panel tab „Tabelle“ + stage after each game; mobile tab.
- **Accessibility:** Table semantics; rank changes announced politely.
- **Motion:** see 04-motion § Leaderboard.
- **Deviation (0.12, #425):** in a finished Event the Standings, the Spielverlauf and the Tabelle tab wait for the Award ceremony: until the Host first starts it, every Member, the Host included, sees a card saying the ceremony is pending in their place.

## GameHistory
**Scope:** [1.0] · **Ref:** DS Scoring

All games with results; host can correct.

- **Props / variants:** `games[]`, `canEdit`
- **States:** default · „korrigiert“ marker
- **Slots:** —
- **Desktop / mobile:** —
- **Accessibility:** —
- **Motion:** —

## TiebreakerBanner
**Scope:** [1.0] · **Ref:** App Spielrunde 18

Announces a tie on 1st place and the tiebreaker wheel.

- **Props / variants:** `tied[]`
- **States:** announce · wheel · veto with remaining vetoes · tied again → spin again
- **Slots:** —
- **Desktop / mobile:** —
- **Accessibility:** `role="alert"` once.
- **Motion:** „Gleichstand!“ slam `scale 2→1` 0.4 s + `tie-alarm`.

## ChatPanel
**Scope:** [1.0] · **Ref:** DS Communication

Event chat for everyone incl. bench and stands.

- **Props / variants:** `messages[]`, `me`, `role`
- **States:** grouped (2 min) · own (right, yellow) · sending · failed + retry · deleted by host („Vom Host gelöscht“) · empty
- **Slots:** —
- **Desktop / mobile:** Desktop side panel; mobile tab / bottom sheet. On a phone it is the Chat tab's view (0.18, #765): the same component under the h1 „Chat“, mounted only while the view is shown.
- **Accessibility:** `role="log"` + `aria-live="polite"`; input labelled „Nachricht an alle“.
- **Motion:** new message `y 8→0, fade` `dur-base`.
- **Deviation (0.18, #761):** the artboard's „Bench“ is the Stands' „Tribüne“ (GLOSSARY: Stands), so a Member who sits there has „Tribüne“ in the name line; there is no „Leute“ tab. The side panel's tabs are Chat, Aktivität, Tabelle, in that order, and it opens on Chat. The empty state is a dashed box with a bold „Nix los bis jetzt 🤷‍♂️“ and the text, not `EmptyState`, whose 120 px Compibert is too wide for the panel. The curve of the rise is `--cp-ease-out`, the UI default, since 04-motion has no Chat entry (`chatRise`, `app/utils/common/motion.ts`); under reduced motion it fades only.
- **Deviation (0.18, #667):** the composer is one line, an `<input>` of 44 px (16 px type, so iOS does not zoom), and it has no `maxlength`: that counts UTF-16 units, the limit is 500 characters as a User sees them, so the input cuts at 500 graphemes (the Anmerkung's way). The counter shows from 400 as in the Anmerkung (`400/500`, warning colour from 492) above the row, with a screen-reader line „Noch {n} Zeichen“. A sent Message shows at once in its bubble at 60 % opacity with „wird gesendet …“ under it, and settles by id from the answer or the room's `chat.added`, whichever comes first. A failed one keeps its text and shows „Nicht gesendet. Erneut senden?“ as one button that sends the same id again; after a rate limit the line „Langsam, langsam. Versuch es in ein paar Sekunden.“ stands above it. An own Message never rises. A finished Event has no composer: a note „Das Event ist beendet. Das liest doch eh keiner mehr, also ist Schreiben aus.“ takes its place.
- **Deviation (0.18, #879):** three looks of the panel differ from the first build. The failed first read centres its text and its button in the dashed box. While „Ältere laden“ shows, the Messages fade out over the log's top 12 px (a mask on the scroller, `fade-top`; the log's own top padding, so at the top no row is faded) instead of ending in a hard cut under the button; without the button the log has no mask. The send button's icon is 22 px and ink in both states (`on-primary` on the yellow fill); the fill and the shadow tell the state: yellow with a shadow when a Message can be sent, `surface-2` without.
- **Deviation (0.36.3, #1137):** in a group's name line the place (mark and Team name) gives way before the writer's name: it is cut first, down to its mark, and only then the name. The name takes at most half the log's width (about 60 % of the line) beside a place, the whole line without one. A cut name and a cut place show in full in the tooltip (AppTooltip).

## ActivityFeed
**Scope:** [1.0] · **Ref:** DS Communication

Automatic events with timestamps.

- **Props / variants:** `events[]`
- **States:** 10 event types · sticky game headers · vetoes only after reveal · empty
- **Slots:** —
- **Desktop / mobile:** as ChatPanel.
- **Accessibility:** `role="log"`.
- **Motion:** as ChatPanel.

## EmoteBar
**Scope:** [1.0] · **Ref:** DS Communication

4 emotes: Klatschen, Freudentränen, Wütend, Compibert-Brüllen.

- **Props / variants:** `cooldownMs = 2000`
- **States:** ready · cooldown (ring drains, others dimmed) · collapsed to one button while an action bar shows (mobile)
- **Slots:** —
- **Desktop / mobile:** Desktop pill bottom-left of the stage; mobile floating bottom-left.
- **Accessibility:** `role="toolbar"`; each button labelled; cooldown as `aria-disabled` + „Kurz warten“.
- **Motion:** cooldown ring stroke-dashoffset linear 2 s.
- **Deviation (0.18, #668):** the row sits on the Game board, bottom-left inside the board, in its flow, for the Host and the Members alike: not in the dock and not beside the composer (DS Communication: „an emote button in the dock opens this row as a popover“). The four pictures are the SVGs of `reference/assets/emotes/`, served from `public/emotes/` (`EMOTE_PICTURE`, `app/utils/emote/emote-art.ts`). The tapped button carries the ring and the other three are dimmed; the DS draws a ring on all four. No `cooldownMs` prop: the wait is `EMOTE_COOLDOWN_MS` (`shared/emote.ts`), the number the room's rule uses. Below md the row gives way to one button (`md:hidden`, `Smile`, 48 px) at the same place, which opens `AppSheet` with the four, 72 px each, pictures 56 px (#768). Source: `EmoteBar.vue`.

## FloatingEmote
**Scope:** [1.0] · **Ref:** DS Communication

Emote rising above the sender's avatar.

- **Props / variants:** `emote`, `anchorEl`
- **States:** rise · fade
- **Slots:** —
- **Desktop / mobile:** —
- **Accessibility:** `aria-hidden`; feed does not log emotes.
- **Motion:** see 04-motion § Emote.
- **Deviation (0.18, #668):** it is the picture, not the rig's `emote` crop: an `<img>` of the static SVG, 48 px (this build's pick; the art is 100 × 100 and „readable at 32 px“), in a fixed layer of the page at the top edge of the avatar's button, `aria-hidden`. Source: `FloatingEmote.vue`, `useRisingEmotes`.

## PushAsk
**Scope:** [1.0] · **Ref:** App Systemzustände 28

Soft in-app ask before the browser prompt.

- **Props / variants:** —
- **States:** soft ask · native dialog · granted · denied (how to re-enable)
- **Slots:** —
- **Desktop / mobile:** Card under the poll after the first vote; mobile bottom sheet.
- **Accessibility:** —
- **Motion:** —

## PwaInstallHint
**Scope:** [1.0] · **Ref:** App Systemzustände 29

Install hint on Home after the first Event.

- **Props / variants:** —
- **States:** banner · iOS instruction sheet · installed
- **Slots:** —
- **Desktop / mobile:** —
- **Accessibility:** „Später“ hides for 14 days.
- **Motion:** —

## SoundUnlockPrompt
**Scope:** [1.0] · **Ref:** App Systemzustände 30

„Ton aktivieren“ when autoplay is blocked.

- **Props / variants:** —
- **States:** blocked · on
- **Slots:** —
- **Desktop / mobile:** Big button over the clip.
- **Accessibility:** Never steals focus; announced via a polite live region.
- **Motion:** pulse 2× then still.

## AwardCeremony
**Scope:** [1.0] · **Ref:** AwardCeremony, Compibert Momente 6b

„Pokal-Lauf“: banner, standings slide in, Compibert runs in with the trophy, trips/hits, stamp „SIEGER“, members pop in, dance, share.

- **Props / variants:** `standings[]`, `winner`, `members: {who, host?}[]`, `gag?: "trip" | "bonk"`
- **States:** run · share (wide) · share (square) · link copied
- **Slots:** `#share`
- **Desktop / mobile:** Desktop stage; mobile full screen.
- **Accessibility:** Winner and standings as real text, live region announces the winner. Skip button.
- **Motion:** see 04-motion § Ceremony.

## ShareImage
**Scope:** [1.0] · **Ref:** ShareImage (8a „Poster“)

Server-rendered share image (Satori).

- **Props / variants:** `format: wide (1200×630) | square (1080×1080)`, `event`, `date`, `rows`, `games`, `people`
- **States:** —
- **Slots:** —
- **Desktop / mobile:** —
- **Accessibility:** `alt` text = winner + standings.
- **Motion:** —

## ShareDialog
**Scope:** [1.0] · **Ref:** App Ende & Archiv 19

Download PNG or copy link with preview.

- **Props / variants:** `imageUrl`, `pageUrl`
- **States:** wide · square · copied
- **Slots:** —
- **Desktop / mobile:** Sheet.
- **Accessibility:** —
- **Motion:** shutter sound.

## BattleReplay
**Scope:** [1.0 – last ticket] · **Ref:** BattleReplay, battle-replay.js

„Wettrennen“: one lane per party, game by game.

- **Props / variants:** `parties[]`, `games: {name, pts[]}[]`, `autoplay`
- **States:** playing · 2× · next game · end · reduced (still frames + „Weiter“)
- **Slots:** —
- **Desktop / mobile:** Lanes adapt (≤4 58 px, ≤6 46, ≤8 38).
- **Accessibility:** Live line reports leader per game.
- **Motion:** see 05-assets § Battle replay storyboard.

## ArchiveList / ArchiveCard / ArchiveDetail
**Scope:** [1.0] · **Ref:** App Ende & Archiv 21, 22

Past Events you played in; read-only detail.

- **Props / variants:** `filter: alle | gewonnen | host`, `events[]`
- **States:** list · empty · no results · loading
- **Slots:** —
- **Desktop / mobile:** Desktop 3-col grid; mobile 1-col.
- **Accessibility:** —
- **Motion:** skeletons.
- **Deviation (0.20, #882):** every Member of a finished Event sees it in the list, a Member on the Stands too (not „played at least one game“, not the Platform admin's everything). The Event's own page is the detail: ArchiveDetail is not built, the card is one link to `/e/<slug>`.
- **Deviation (0.20, #882):** HubNav's `soon` no longer holds „archiv“, so the Archiv tab has no Baustelle marker in the header or in the phone's tabs.

## Compibert
**Scope:** [MVP] head + still full · [1.0] all states · **Ref:** CompibertRig, Compibert Rig, compibert-options.js

The mascot: inline SVG rig + GSAP + state machine.

- **Props / variants:** `variant: head | bust | full | emote | tail`, `size`, `state`, `still?: boolean`, `accessory?: "hardhat" | "partyhat"` (MVP; the party hat is the Event page's header head only, #38)
- **Framed pose:** the bust is a framed upper-body pose with a round sticker frame, and the frame is part of the pose, so every use shows it (empty states, the set Date, sign-in). Head and full have no frame. The still bust and the still full figure are pictures of the 3D figure (0.41, #1159, 05-assets § The 3D figure); the rig stays flat.
- **States:** 16 states (see 04-motion)
- **Slots:** —
- **Desktop / mobile:** Max one animated full body at a time.
- **Accessibility:** Always `aria-hidden`, never focusable.
- **Motion:** see 04-motion § Compibert.

## GameLibrary / GameForm
**Scope:** [1.0] · **Ref:** App Bibliothek & Profil 23, 24

Global library; create/edit games with YouTube preview and duplicate hint.

- **Props / variants:** `games[]`; form: `name, image, youtubeUrl, start, length=30, players, formats`
- **States:** list · detail · no results · loading; form: new with preview · duplicate hint · broken YouTube link · editing (creator or admin only, else aria-disabled + reason)
- **Slots:** —
- **Desktop / mobile:** —
- **Accessibility:** Preview player labelled.
- **Motion:** —
- **Deviation (0.16, #455):** the library is per User, not global (ADR 0018, Release 0.16). A Host sees and edits only their own games; an Event refers only to games of its own Host's library. Two Hosts having the same game each is intended, so the duplicate hint is no longer a check across Hosts.
- **Deviation (0.19, #689):** the Duplikat-Hinweis compares names only (case, spaces, punctuation, accents), names the match, and „Ist ein anderes Spiel, trotzdem anlegen“ is gone: saving is never blocked.

## AdminUserTable
**Scope:** [1.0] · **Ref:** App Bibliothek & Profil 26

User list, search, grant/revoke host right.

- **Props / variants:** `users[]`
- **States:** list · search · revoke confirm
- **Slots:** —
- **Desktop / mobile:** Desktop table; mobile cards.
- **Accessibility:** Table semantics.
- **Motion:** —

## Confetti
**Scope:** [1.0] · **Ref:** DS Scoring, AwardCeremony

Sticker confetti (white rim, hard shadow).

- **Props / variants:** `origin`, `count`
- **States:** —
- **Slots:** —
- **Desktop / mobile:** count halves on mobile.
- **Accessibility:** `aria-hidden`, `pointer-events:none`, `layer-confetti`.
- **Motion:** see 04-motion § Confetti; skipped on reduced motion.
- **Built (#80):** `confetti(layer, x, y, count)` in `app/utils/common/confetti.ts`, on the Web Animations API (the app ships no GSAP). First user: the „Neu“ stamp on Neuigkeiten, with its smaller burst (18 desktop, 10 mobile).

## ReleaseCard
**Scope:** [1.x] · **Ref:** Neuigkeiten · **Spec:** 09-neuigkeiten § ReleaseCard, § CopyLinkButton, § NewStamp

One Release from `CHANGELOG.md` on `/neuigkeiten`: version, name, date, copy-link button, intro, groups. CopyLinkButton and NewStamp are built into it, not as components of their own.

- **Props / variants:** `release: Release` (from `shared/changelog.ts`), `newest?: boolean`
- **States:** default · newest (NewStamp, version with the `primary` offset shadow) · newest first view (stamp lands once per device: `localStorage["compies.news.seen"]` through `useNewsSeen`)
- **Slots:** —
- **Desktop / mobile:** Surface card, `border-memphis`, radius 20, `shadow-card`; version 44 / 32, name 30 / 24.
- **Accessibility:** `<section id="1.2.0" aria-labelledby>`, `h2` with `tabindex="-1"`, version read as „Version 1.2.0“. Copy button: IconButton with „Link zu Version 1.2.0 kopieren“, toast „Link kopiert“ or the error toast with the link.
- **Motion:** NewStamp timeline on the Web Animations API. Compibert does not cheer yet: the CompibertBus (`reveal`) is still to come.

## ChangeGroup
**Scope:** [1.x] · **Ref:** Neuigkeiten · **Spec:** 09-neuigkeiten § ChangeGroup

`h3` label pill and list for one of the five groups, with one nested level. Colour, icon and bullet shape per group.

- **Props / variants:** `group: ChangeGroup` (`type: neu | geaendert | behoben | entfernt | sicherheit`)
- **States:** —
- **Slots:** —
- **Desktop / mobile:** Body 17 / 16.
- **Accessibility:** Real `h3`, `ul > li`; bullets and icon `aria-hidden`. The parser refuses unknown group names, so there is no fallback group.
- **Motion:** —

## ChangelogInline
**Scope:** [1.x] · **Ref:** Neuigkeiten · **Spec:** 09-neuigkeiten § ChangelogInline

Renders the parser's inline nodes: text, bold, code, links. A link named `#64` becomes the IssueChip; parentheses that only wrap Issue chips are dropped.

- **Props / variants:** `nodes: Inline[]`
- **States:** —
- **Slots:** —
- **Desktop / mobile:** Same.
- **Accessibility:** Links `target="_blank" rel="noopener noreferrer"`, title „Öffnet in neuem Tab“; IssueChip `aria-label` „Issue 64 auf GitHub, öffnet in neuem Tab“.
- **Motion:** colour `dur-fast`.

## ReleaseNav
**Scope:** [1.x] · **Ref:** Neuigkeiten · **Spec:** 09-neuigkeiten § ReleaseRail, § ReleaseJumpStrip

All Releases as links to `#<version>`. `variant="rail"`: the sticky card from `md` up, the Release in view marked with `aria-current`. `variant="strip"`: the „Springe zu“ pill row below `md`. The page does the scroll-spy and the jump (scroll, focus the `h2`, `history.replaceState`).

- **Props / variants:** `variant: rail | strip`, `current?: version`; emits `jump(version)`
- **States:** item default · hover · current (rail) · newest (mini „Neu“ chip in the rail, `primary` pill in the strip)
- **Slots:** —
- **Desktop / mobile:** Rail only from `md`, strip only below.
- **Accessibility:** `<nav aria-label="Versionen">`; link names „Version 1.2.0, Mehr Termine, 2. Nov. 2026, neu“.
- **Motion:** jump scroll smooth, `auto` under reduced motion; spy paused for 700 ms after a jump.

## PageFooter
**Scope:** [1.x] · **Ref:** Footer und Anmerkungen 1a–1f, 3a, 3b; PageFooter · **Spec:** 10-footer-und-anmerkungen § PageFooter

„Impressum ◆ Datenschutz ● Version 1.2.0“ in one band at the bottom of every page. The version is the newest Release in `CHANGELOG.md` (the changelog guard test keeps `package.json` at the same version); the version link opens `/neuigkeiten`, and there it scrolls to the top.

- **Props / variants:** `variant?: 'page' | 'menu'` (default `page`). Everything else is read inside: the route for `aria-current`, the signed-in User and `useNewsSeen` for the chip, `useHostDock` for the 96 px spacer.
- **States:** default (underline `line-soft`) · hover (highlighter grows from the left, underline `line`) · focus-visible (focus ring) · current page (`aria-current="page"`, marker full, 800, no underline) · unseen (NewChip after the number, name „Version 1.2.0, neu“) · dock (96 px spacer under the links)
- **Slots:** —
- **Desktop / mobile:** `page`: `surface` band, `border-top` line, padding 6 / 16, links 14 px, wraps when narrow. `menu`: inside UserMenu below md only, 13 px, left-aligned, no band. Signed in, the page variant has `max-md:hidden`, set by AppShell.
- **Accessibility:** `<footer>` with `<nav aria-label="Rechtliches und Version">`. The separators are `aria-hidden`. `menu` is a `role="group"` with `role="menuitem"` links; a click on a link closes the menu.
- **Motion:** highlighter `dur-base` `ease-out`, underline colour `dur-base`. Reduced motion: no transition.

## NewChip
**Scope:** [1.x] · **Ref:** Footer und Anmerkungen 2a · **Spec:** 10-footer-und-anmerkungen § NewChip

Small „Neu“ chip after the version number: the NewStamp's sibling, tilted −6°, `primary` fill, 12 / 800 uppercase. It shows for a signed-in User while this device has not opened Neuigkeiten since the newest Release (the `compies.news.seen` rule). Never signed out.

- **Props / variants:** —
- **States:** visible · gone
- **Slots:** —
- **Desktop / mobile:** identical.
- **Accessibility:** `aria-hidden="true"`; the link's name carries „neu“.
- **Motion:** one entrance per mount (scale .5 → 1, fade in, 360 ms delay). No loop. Reduced motion: no entrance.

## SettingsRow
**Scope:** [1.x] · **Ref:** `App Bibliothek & Profil ?s=profile`, Einstellungen

One setting on the Profil page's card „Einstellungen“ (#400): an icon tile, a title, a description and the control.

- **Props / variants:** `icon: Component`, `title: string`, `description?: string`
- **States:** — (the control carries its own)
- **Slots:** default, the control, with `{ titleId, descriptionId }` to name and describe it (ToggleSwitch without `label` takes them as `labelledby` and `describedby`)
- **Desktop / mobile:** one line: 40 px tile (radius 12, 2 px line, `paper-2`), title 15 px bold, description 12 px `ink-2`, control at the right. A control too wide for the text's 140 px minimum wraps to its own line, right-aligned. The card draws 1.5 px `line-soft` lines between rows.
- **Accessibility:** the icon is decorative; the control's name is the title and its description the description, by id.
- **Motion:** —

## Scrollbar
**Scope:** [0.19] (#706) · **Ref:** none, the browser draws it · **Spec:** #856 § Implementation Decisions „Scrollbars“

Not a component: one rule on the document's root, in `app/assets/css/compies-theme.css` (`@layer base`): `:root { scrollbar-color: var(--cp-ink) transparent; }`. The property is inherited, so the page's scrollbar and that of every sheet, dialog and list that scrolls on its own (the Chat, the Activity feed, the Date poll's matrix, the Award ceremony among them) take it without a rule of their own.

- **Props / variants:** —
- **States:** — (the browser's own states stay)
- **Slots:** —
- **Colours:** thumb `ink` (#151515 in Hell, #f7efe1 in Dunkel; System takes the Dunkel set), track transparent. Both follow the Appearance through the token.
- **Width:** the browser's. The rule sets no `scrollbar-width`, so a classic bar keeps its width and an overlay bar (phone, Mac) stays an overlay that takes no room.
- **Exceptions:** the notes editor keeps `scrollbar-width: thin`, the Changelog's version strip keeps `scrollbar-width: none`, and the scroll gutter of a locked page (`scroll-gutter`, #658) is untouched.
- **Not written:** a `::-webkit-scrollbar` rule (it would not reach Firefox, and on a Mac it replaces the overlay scrollbars with permanent ones), a choice of styles, a setting.
- **Accessibility:** the scrollbar stays the browser's control; the rule sets only its colours.
- **Motion:** —

