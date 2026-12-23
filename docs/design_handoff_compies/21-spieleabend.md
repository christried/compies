# 21 Spieleabend (0.25)

Five new visual elements of the Event page and the Profil page. Same format as `02-components.md`. Ref: `Spieleabend (standalone).html` (source `Spieleabend.dc.html` with `SpFlyer`, `SpClip`, `SpVolume`, `SpCountdown`, `SpWheel`). Frame ids in brackets. `?sec=A|B|C|D|E` shows one section, `?sec=A4` one frame; `?theme=both|light|dark`; `?motion=reduced` for the live demo [A0].

Every name and picture in the reference is made up (initials on a tint). Nothing shows a real User (`docs/personal-data.md`).

**Decided after the hand-off (operator, 2026-11-28; on #1029).** Where the export and spec #1029 disagreed, these lines were changed: the Volume follows the spec (defaults 100 / 100 / 100; „Allgemein“ is the general level for everything, Emotes and Clip included; with Ton off the sliders can still be moved); the Emote cap and the stop under the YouTube player follow this hand-off, not the spec's „no cap“ and „over an open Clip“; the finished wheel's line no longer says „nach dem Event“, since the wheel may have been uncovered during the Session. The open questions are answered at the end.

**New token: `--cp-z-emote: 55`** (above `--cp-z-modal` 50, below `--cp-z-toast` 60 and `--cp-z-confetti` 70). Tailwind: `layer-emote`. Nothing else is new.

## Index
- [`EmoteSky`, `FlyingEmote`, `EmoteCorner`](#emotesky-flyingemote-emotecorner) new (replace `FloatingEmote`)
- [`EmoteBar`](#emotebar-change) changed (`placement: board | clip`, shared wait)
- [`ClipOverlay`](#clipoverlay-change) changed (Emote row)
- [`SoundPanel`, `VolumeSlider`](#soundpanel-volumeslider) new
- [`AppHeader`](#appheader-change) changed (Sound button opens the panel)
- [`SettingsCard`](#settingscard-change) changed (sliders under „Ton“)
- [`EventCountdown`](#eventcountdown-change) changed (title)
- [`CountdownSheet`](#countdownsheet-change) changed (field „Titel“)
- [`FinishedWheel`](#finishedwheel) new (block of the finished stage)
- [`HostDock`, Stage](#hostdock-and-stage-change) changed (finished layout, block order)
- [04-motion addition](#04-motion-addition)
- [Copy keys](#copy-keys)
- [Decisions](#decisions)
- [Open questions](#open-questions)

---

## EmoteSky, FlyingEmote, EmoteCorner
**Scope:** 0.25 · **Ref:** A0–A8

Every accepted Emote (`emote.sent {userId, emote, at}`, own ones as a local echo at the tap) flies across the whole Event page with its sender's Profile picture, like a streaming emote wall. Replaces the rise above the avatar (`FloatingEmote`, `emoteRise`).

- **Props / variants:**
  - `EmoteSky` (one per Event page, mounted in `AppShell` so it covers header, stage, SidePanel and every fixed layer): `emotes` stream, `clipBox: DOMRect | null` (the player's box while the Clip is open on this device), `floor: number` (the top of the highest fixed bar at the bottom: TabBar, Veto bar, Host crown / dock), `reduced: boolean`.
  - `FlyingEmote`: `emote: EmoteId`, `user: { id, name, image }`, `lane: number`, `stopAt: number | null` (y where the flight ends early, see Clip), emits `done`.
  - `EmoteCorner` (reduced only): the last ≤ 3 Emotes.
- **Elements:**
  - Flight: Emote picture **64** (≥ md) / **48** (< md) as today's `<img>` (`EMOTE_PICTURE`). Profile picture **28 / 22** (44 % / 46 %) at the bottom right, offset −22 % of its size (it sticks out), circle, 2 px `line` ring, `shadow-sm`. The picture is `UserAvatar`'s (uploaded image or initial on its tint); no name, no team mark.
  - Layer: `position: fixed; inset: 0; pointer-events: none; z-index: var(--cp-z-emote); contain: strict`, `aria-hidden="true"`.
- **Lanes and cap:**
  - Lane width 96 (≥ md) / 72 (< md); `lanes = floor((viewportWidth − 2 × 24 | 12) / laneWidth)` → 14 at 1440, 5 at 390. Lane centre `x = side + laneWidth × (i + .5)`, plus jitter ±12 px.
  - Pick: a random lane among those **not** used by the last `floor(lanes / 2)` flights (7 at 1440, 2 at 390).
  - Cap: **12** flights in the air (≥ md) / **8** (< md). A flight over the cap is **dropped** (not queued). The sound follows the room's own rule (3 per second) as today and is not tied to the drop.
  - At 3 per second that is ≈ 11 in the air on desktop (3.6 s each) and 8 on a phone (2.8 s each) [A2, A3].
- **States:**
  - **Fliegt** [A2, A3]: from `viewport bottom + 8` to `−(size + 40)`, over everything.
  - **Über offenem Clip** [A4, A5]: a flight never enters the YouTube player's box (`clipBox`; YouTube forbids covering the player, #509). A lane whose flight box (± size / 2 + picture overhang) crosses the box horizontally gets `stopAt = clipBox.bottom + 8`: it rises at the same speed and ends there, with the same fade over its last 30 %. At 1440 six lanes pass the player (3 left, 3 right), eight stop under it; on a phone the player spans the width, so all stop under it. Flights do cross the Clip's frame, progress bar and buttons, the Veto bar, the dock, sheets and modals; taps go through.
  - **Reduziert** [A7, A8]: no flight. `EmoteCorner` at `left: stage left edge` (24 ≥ md / 12 < md), `bottom: floor + 12` (24 when nothing is fixed at the bottom). Column, gap 10, newest at the bottom, **3** at most (a fourth removes the oldest at once, no animation). Emote 56 / 48 with the same picture badge. Never over the player: on a phone with an open Clip the corner sits above the Veto bar, which is below the Clip.
  - **Tab hidden**: nothing is added while `document.hidden`; on return only new Emotes fly (no catch-up).
- **Slots:** —
- **Desktop / mobile:** see lanes; 1440 and 390 frames in A2–A8, Hell and Dunkel. The picture's ring is `line` (cream in Dunkel), which keeps it readable on the dark player frame and on paper.
- **Accessibility:** decoration only (`aria-hidden`). The sender's avatar on the Game board gets a short pop (`scale 1 → 1.06 → 1`, `dur-base`, `ease-pop`; reduced: none), so the board still shows who sent it. No live region (an Emote wall read aloud is noise).
- **Motion:** see 04-motion § Emote flight.

## EmoteBar (change)
**Ref:** B1–B6

- **Props:** new `placement: "board" | "clip"`. The wait moves into `useEmoteWait()` (one per page): a tap in either bar starts the 2.15 s wait (`EMOTE_PAGE_WAIT_MS`) in **both**; the tapped Emote's ring drains in the bar that has that button, the other buttons are `aria-disabled`, dimmed to 60 % and described by „Kurz warten“ in both bars.
- **Narrow rule:** today the row becomes the Smile button below md (viewport). On the Clip the switch is a **container query on the Clip** at **560 px**: a phone held sideways (Clip beside the Veto bar's right column) gets the Smile button too [B6].
- **Sheet:** opened from the Clip, the Emote sheet uses `--cp-z-modal` (50), above the Clip (44) and the Veto bar (46) [B5]. A pick sends and closes it; focus returns to the Smile button.

## ClipOverlay (change)
**Ref:** B1–B6

- **Elements (bar row, left to right):** sound button (or „Ton aktivieren“) · 2 × 28 px divider `line-soft` · **EmoteBar `placement="clip"`** (4 × 44, gap 6, `img` 32, no outer pill; or the Smile button 44) · spacer · Host: Live dot + „Live“ · Host: „Clip überspringen“ · close (X). Gap 8, padding 10 12 as today.
- **Host below 560:** row 1 sound · Smile · spacer · Live · close; row 2 „Clip überspringen“ full width (52 px taller: `--clip-bar-h` 126 for the Host below 560, 74 otherwise) [B4].
- **Clear of the Veto controls:** the Emote buttons live inside the Clip's bar, the Veto bar is its own layer at the bottom (desktop) / above the TabBar (phone) / the right column (sideways); nothing moves into either. Minimum 8 px to mute, close and „Clip überspringen“.
- **States:** Member [B2a] · Member waiting [B2b] · Host [B2c] · sound blocked („Ton aktivieren“ replaces the sound button, the Emote row stays) [B2d] · phone [B3, B6] · sheet open [B5].
- **Accessibility:** the row is `role="toolbar" aria-label="Emotes"` (`emote.label`), buttons `emote.send` with the name, as on the board. Tab order: sound, Emotes, Skip, close.

- **Deviation (0.36.3, #1110):** the sound button is the header's Sound button (`SoundButton`, `placement="clip"`) and opens the same SoundPanel: Ton and the three levels, one state for the whole device, so Ton off there mutes the open Clip and every cue. There is no mute of the Clip alone any more; its level „Clip“ at 0 is that, and the button shows `volume-x` for it. The popover never opens over the player (YouTube forbids covering it, #509): it stands left of the Clip, gap 12, its bottom on the button's; where the window is too narrow for that, under the button; where neither fits, and below md, it is the sheet.

## SoundPanel, VolumeSlider
**Scope:** 0.25 · **Ref:** C1–C6

- **Props / variants:**
  - `SoundPanel`: `variant: "popover" | "sheet" | "card"`. Reads/writes `useSound()`: `enabled` (the switch, as today) and new `volumes: { general: number, emotes: number, clip: number }` (0–100, integer, per device in the same storage as `enabled`). Defaults **100 / 100 / 100**, which is today's loudness (spec #1029).
  - `VolumeSlider`: `label`, `help`, `modelValue`, `disabled`.
- **Elements:**
  - Switch row: title „Ton“ 15 / 800 + help 12 `ink-2` („Gilt nur auf diesem Gerät.“; in the card: `settings.soundHelp`) · ToggleSwitch right.
  - Off note (only when off): 13 / 700 `ink-2` on `paper-2`, 2 px dashed `ink-3`, radius 10, icon `volume-x` 16: „Ton ist aus. Die Regler gelten, sobald du ihn anmachst.“
  - Three slider rows, `role="group"` „Lautstärke“: **Allgemein** (help „Alles, was die App abspielt“: the general level, on the cue player's bus, so it scales every cue, the Emotes and the Clip), **Emotes** („Deine und die der anderen“: multiplies the four Emote cues under the general level; others' Emotes keep their ×0.6), **Clip** („Der Ausschnitt zum Spiel“: the player's `setVolume` is general × Clip, the duck lowers relative to it).
  - Row (popover / sheet / phone card): label 14 / 800 + help 12 left, value „100 %“ 14 / 800 tabular right (52 wide), slider under it. Row (card ≥ md): grid `190px minmax(0,1fr) 52px`.
  - Slider: 44 high hit area; track 10 high, pill, 2 px `line`, `paper-2`; fill `primary` with a 2 px `line` right edge (none at 0 / 100); thumb 26 circle, `surface`, `--cp-bw` `line`, `shadow-sm`; thumb and fill inset 13 px so the thumb never leaves the track.
- **States:**
  - At rest [C2a] · dragging (thumb `scale 1.12`, shadow gone = pressed) [C2b] · keyboard focus (3 px `focus` ring, offset 3, on the thumb) [C2c] · **Ton aus** [C2d, C5]: sliders keep their values and can still be moved (no `aria-disabled`; spec #1029), track and thumb dashed `ink-3`, thumb `paper-2`, fill hatched (`repeating-linear-gradient(-45deg, transparent 0 5px, var(--cp-line-soft) 5px 10px)`), labels and values `ink-2` · all at 0 [C2e] (allowed; the switch stays on).
  - Turning the switch on enables the sliders in place; nothing moves.
- **Variants:**
  - `popover` (≥ md) [C1]: 320 wide, under the Sound button, right edges aligned, 8 px gap; `surface`, `--cp-bw` `line`, radius 16, `shadow-card`; `role="dialog" aria-label="Ton"`, not modal. Focus to the switch on open; Esc, a click outside or the button close it and return focus to the button.
  - `sheet` (< md) [C4, C5]: AppSheet „Ton“ with the same content, full width.
  - `card` [C6]: inside SettingsCard, see below.
- **Preview sound:** on release (pointerup / key up) of „Allgemein“ one UI tick at the new level, of „Emotes“ one `emote-clap` at the new level; „Clip“ plays nothing (the Clip itself is the preview while it runs). Nothing plays while off or before the first gesture.
- **Accessibility:** native `<input type="range">` (or `role="slider"`) with `aria-valuetext="100 %"`; arrows ±5, PageUp/PageDown ±10, Home/End 0 / 100. With Ton off: the off look and the off note (`aria-describedby`), still focusable and movable.
- **Motion:** popover `animate-enter` (fade + 4 px, `dur-base` `ease-out`), sheet as AppSheet; reduced: fade only. Thumb `scale` `dur-fast` `ease-snap`.

## AppHeader (change)
**Ref:** C1, C3, C4

- The Sound button no longer toggles. It opens `SoundPanel` (popover ≥ md, sheet < md): `aria-haspopup="dialog"`, `aria-expanded`, accessible name „Ton an“ / „Ton aus“ (`common.soundOn` / `common.soundOff`, the state is in the name now that `aria-pressed` is gone).
- Looks [C3]: **an** `volume-2`, `surface`, `shadow-sm` · **an, offen** `primary` / `on-primary`, no shadow (pressed) · **aus** `volume-x` in `error-fg` on `paper-2`, no shadow · **aus, offen** `primary`, `volume-x` · focus 3 px `focus`, offset 3. 40 px in the 44 px hit area as today.
- `data-tour="sound"` stays on the button; the Tour step's copy changes (see Copy keys).

## SettingsCard (change)
**Ref:** C6

- The row „Ton“ (icon `volume-2`, `volume-x` while off) keeps its switch; under it, inside the same row block, the three sliders, indented to the text column (left 70 = 16 + 40 + 14, right 16, bottom 12). The next row („Weniger Bewegung“) starts after them, with the usual divider.
- Off: the off note under the switch row, sliders disabled, as in the panel.

## EventCountdown (change)
**Ref:** D1–D5

- **Props:** `countdown.title: string | null` (from the room state, set with the Countdown; trimmed, 1–40 graphemes, no line breaks, plain text; empty = null).
- **Elements:** the title **replaces the heading's text** („Pause“ instead of „Countdown“); the timer disc stays. Without a title the card is today's.
  - Desktop: one line, Lilita 28; 40 wide capitals need ≈ 730 px of ≈ 960, so it never truncates.
  - Phone: the heading has ≈ 286 px (no status pill since #802; with the pill of 13-countdown it would be ≈ 190, ≈ 13 characters). **The first step that fits on one line wins:** Lilita **24** → Lilita **18** → two lines Lilita **16 / 16 px** (`text-wrap: balance`, `line-clamp: 2`, `overflow-wrap: anywhere`). A typical 40-character title fits at 18; only wide capitals reach two lines. Every step fits the head row's 32 px, so **the card's height stays fixed per role and viewport** (13-countdown).
  - Fit is measured (`scrollWidth > clientWidth` on the `<h2>`) after mount, on title change and on resize. Server render guesses by length: ≤ 22 graphemes → 24, ≤ 31 → 18, else 16 / two lines.
  - `title` attribute on the `<h2>` = the full title (no truncation is designed in, but a clamp may cut a pathological string).
- **States:** every state with a title, Host and Member [D1–D4]: Bereit, Läuft, letzte zehn, Pausiert, Zeit ist um. Nothing else changes per state; the stamp stays „Zeit ist um“.
- **Accessibility:** the `<h2>` reads „Countdown: {title}“ (visually hidden prefix „Countdown: “) so the region's name says what it is. Live-region messages name the title (`*_titled` keys); „Noch 10 Sekunden.“ stays as is.

## CountdownSheet (change)
**Ref:** D6

- **Elements:** under Minuten / Sekunden a TextField **„Titel“** with the tag „optional“ (12 / 700 `ink-2` beside the label), placeholder **„z. B. Pause“**, help „Steht oben auf der Karte, für alle.“, counter „{n} / 40“ right (tabular). `maxlength` 40 (graphemes, counted with `Intl.Segmenter`), `autocomplete="off"`, `enterkeyhint="done"`; Enter submits like „Stellen“.
- **States:** empty (focus starts on Minuten, as today) · typing · 40 / 40 (counter `warning-fg`, help becomes „Mehr passt nicht.“) · a Countdown runs (fields and „Stellen“ `aria-disabled`, dashed; the existing notice). The field starts empty each time the sheet opens, like the time starts at 1:00.
- **Data:** `set` sends `{ seconds, title }`; the server trims, collapses whitespace, rejects > 40 graphemes and control characters, stores null for empty.

## FinishedWheel
**Scope:** 0.25 · **Ref:** E2, E4, E5

The Lucky Wheel of a finished Event, read-only, once the Host has uncovered it.

- **Props:** `wheel` (the games still on it, in wheel order), `drawnCount`, `uncoveredBy: { name }`, `isHost`.
- **Elements:** card as the stage cards (`surface`, `--cp-bw` `line`, radius 16, `shadow-card`, padding 16 18 18 / 14, gap 14).
  - Head row: disc 32 (`primary`, `ferris-wheel` 17) · `<h2>` „Das Rad“ Lilita 28 / 24 · badge „Aufgedeckt“ right (24 high, 2 px `line`, `surface`, `eye` 13, 12 / 800).
  - Meta 14 / 700 `ink-2`: „{host} hat das Rad aufgedeckt. Gedreht wird hier nicht mehr.“ (the same line for an uncover during the Session and after the Finish)
  - Body ≥ md: grid `300px minmax(0,1fr)`, gap 28. < md: column, wheel 240 centred, gap 14.
  - Wheel: `LuckyWheel` with `readOnly` (new prop): no pointer, no spin button, no Compibert, no hover; slices and labels as the live wheel (labels upright on the left half).
  - List „Noch auf dem Rad · {n}“ (14 / 800), rows 36 high: colour dot 14 (2 px `line`, slice colour) + name 15 / 700, one line, ellipsis. ≥ md: `repeat(auto-fill, minmax(180px, 1fr))`.
  - Footer 13 / 600 `ink-2`: „{n} Spiele wurden gezogen.“ + link „Zum Spielverlauf“ (jumps to the Spielverlauf's `<h2>`, as the Head's jump link).
- **States:** aufgedeckt [E5a] · Moment des Aufdeckens [E5b] (see Motion) · Telefon [E5c] · leer (every game drawn: dashed `ink-3` circle on `paper-2` with „Leer“, no list, footer „Alle {n} Spiele wurden gezogen.“) [E5d].
- **Accessibility:** `role="region"` + `aria-labelledby`. The wheel is `role="img"` with „Das Rad mit {n} Spielen: …“; the list carries the same names for reading. When it appears live: one polite „Das Rad ist aufgedeckt.“
- **Motion:** enters with `animate-enter` (no Flip: the finished stage never reorders). Labels: the slices first show the placeholder names, then flip to the real ones with 04-motion „Reveal transform“ (300 ms `ease-in` flipX to 90°, swap, 300 ms `ease-pop` back), staggered by `--cp-stagger` per slice. Reduced: crossfade 200 ms, all at once. A viewer who opens the page later sees the real names at once.

## HostDock and Stage (change)
**Ref:** E1, E3

- **Dock, finished:** `primary: ['ceremony'], secondary: ['uncover', 'invite'], more: ['delete']` while the uncover is open; `secondary: ['invite']` after. Pill: **Siegerehrung starten** · **Rad aufdecken** (`eye`, plain button, no hold, no confirm: it ends nothing) · **Einladen** · Mehr [E1]. Phone crown sheet: the same three as 52 px buttons, then Mehr [E3].
- **Uncover rule:** #957 opens the uncover for a Running Session with every Round played. It now also opens in a finished Event with a Hidden wheel not yet uncovered; the read carries `uncover.rejection` for `finished` too.
- **Stage, finished** (`event-stage.ts`): new block `finishedWheel`, `at: { finished: 6 }` (cards move to 7), `present`: the Event has a Hidden wheel that is uncovered, and the stage is not waiting for the Award ceremony (#445, like Standings and Spielverlauf). Order: Head · Reopen · Actions · Standings · Spielverlauf · **Das Rad** · Sessions / So wird gespielt [E2, E4].

---

## 04-motion addition

### Emote flight [0.25]
One WAAPI (or GSAP) timeline per flight; three nested elements so the tracks don't fight: `outer` (path, opacity), `sway` (x, rotation), `pop` (scale).

| Track | Element | t | Duration | Ease | Values |
|---|---|---|---|---|---|
| path | outer | 0 | 3600 (≥ md) / 2800 (< md) | `ease-linear` | `translateY(viewportH + 8)` → `translateY(−(size + 40))` |
| opacity | outer | 0 | same, keyframes | linear | 0 → 1 at 6 % → 1 at 70 % → 0 at 100 % |
| pop | pop | 0 | 240 | `ease-pop` | scale .6 → 1 |
| sway | sway | 0 | duration / 3 × 3, alternate | `ease-io` | x −10 → 10 px, rotate −6° → 6° (random start side) |
| sound | — | 0 | — | — | as today (room rule) |

- Shortened flights (`stopAt`, Clip open): end `translateY(stopAt)`, duration = full duration × (path length / full path length), so the speed is the same; same opacity keyframes.
- A Clip that opens mid-flight: flights already in the air keep their path but end at `stopAt` if they would enter the box (cut the timeline at that y with a 140 ms fade). A Clip that closes: nothing changes for flights in the air.
- `will-change: transform, opacity` while flying; nothing animates layout. Removed on `finish`.
- **Reduced:** `EmoteCorner`: opacity 0 → 1 `dur-fast` (140) linear, hold 1600, 1 → 0 200 linear; no scale, no sway, no path. Sound unchanged.

### Countdown title [0.25]
No motion of its own. A title change only happens with a new Countdown, so it arrives with the card.

---

## Copy keys
```
emote.label                      Emotes                                   (existing; Clip toolbar + sheet)
emote.send                       Emote senden: {name}                     (existing)
emote.wait                       Kurz warten                              (existing)

common.sound                     Ton                                      (existing; panel title, switch)
common.soundOn                   Ton an                                   (existing; header button name)
common.soundOff                  Ton aus                                  (existing; header button name)
sound.panel.device               Gilt nur auf diesem Gerät.
sound.panel.off                  Ton ist aus. Die Regler gelten, sobald du ihn anmachst.
sound.volume.label               Lautstärke
sound.volume.general             Allgemein
sound.volume.generalHelp         Alles, was die App abspielt
sound.volume.emotes              Emotes
sound.volume.emotesHelp          Deine und die der anderen
sound.volume.clip                Clip
sound.volume.clipHelp            Der Ausschnitt zum Spiel
sound.volume.value               {n} %
settings.soundHelp               Rad, Fanfare, Emotes und Clip auf diesem Gerät.   (changed, was „Clips und Geräusche mit Ton“)
tour.sound.body                  Hier machst du den Ton an oder aus und stellst ein, wie laut Rad, Emotes und Clip sind.   (changed: the button no longer toggles)

countdown.titleField             Titel
countdown.titleOptional          optional
countdown.titlePlaceholder       z. B. Pause
countdown.titleHelp              Steht oben auf der Karte, für alle.
countdown.titleCount             {n} / 40
countdown.titleFull              Mehr passt nicht.
countdown.titled                 Countdown: {title}
countdown.live.set_titled        Countdown „{title}“ gestellt: {duration}.
countdown.live.running_titled    Countdown „{title}“ läuft. Noch {duration}.
countdown.live.paused_titled     Countdown „{title}“ pausiert. Noch {duration}.
countdown.live.done_titled       Zeit ist um: {title}.
countdown.live.reset_titled      Countdown „{title}“ zurückgesetzt: {duration}.
countdown.sr.timer_ready_titled  {title}: Countdown gestellt auf {duration}

dock.uncover                     Rad aufdecken                            (existing, #957)
wheel.finished.title             Das Rad
wheel.finished.badge             Aufgedeckt
wheel.finished.meta              {host} hat das Rad aufgedeckt. Gedreht wird hier nicht mehr.
wheel.finished.metaEmpty         {host} hat das Rad aufgedeckt. Es ist leer: Jedes Spiel wurde gezogen.
wheel.finished.left              Noch auf dem Rad · {n}
wheel.finished.drawn             Ein Spiel wurde gezogen. | {n} Spiele wurden gezogen.
wheel.finished.drawnAll          Alle {n} Spiele wurden gezogen.
wheel.finished.toHistory         Zum Spielverlauf
wheel.finished.aria              Das Rad mit {n} Spielen: {games}.
wheel.finished.ariaEmpty         Das Rad ist leer.
wheel.finished.empty             Leer
wheel.finished.live              Das Rad ist aufgedeckt.
```
`{host}` falls back to `countdown.hostFallback` („Der Host“). `{games}` is the list joined with „, “.

## Decisions
1. **Over everything, except the player.** The brief asks for flights over an open Clip; the Clip's code (#509) keeps everything off the YouTube player, because YouTube forbids covering it. Flights cross the Clip's frame, bar and buttons and stop under the picture. Same rule on every width.
2. **Lanes + cap, drop not queue.** Lanes keep three a second apart; the cap keeps it readable. A queued Emote that flies 2 s late reads as a bug.
3. **No names in the flight.** The Profile picture is enough at 28 px; a name would triple the width and halve the lanes.
4. **The Emote corner** is where reduced motion puts an Emote: bottom left of the stage, above the fixed bars, three at most. Not the sender's avatar: it can be off-screen or under the Clip.
5. **One wait for both bars.** The room's rule is per User, so the Clip's row and the board's share the ring.
6. **Ton opens a panel; the switch stays the on/off.** „Allgemein“ is the general level for everything, and Emotes and Clip sit under it (spec #1029; the export had independent buses). Off = silence, the sliders keep their values, show the off look and the reason, and can still be moved.
7. **The Countdown title is the heading.** Sizes step down to fit; the card never grows.
8. **„Titel“** is the field's word: short, plain, and the hint „z. B. Pause“ explains it. „Wofür?“ was the alternative.
9. **Das Rad after the Spielverlauf.** The history says what was played, the wheel what was left. Never spinnable, no pointer.
10. **One new token**, `--cp-z-emote`.

## Open questions
Answered here: flight over the Clip (1), reduced place (4), shared wait (5), panel vs. master (6), field word (8), block place (9), the Countdown pill (it is gone since #802; the fit rule works with or without it), what the old `FloatingEmote` becomes (replaced; the board avatar pops).

Answered by the operator on 2026-11-28, nothing left to file:
- 1: it is ticket 0.25-2 (#1028). 2: only after an uncover; a visible wheel or Host pick keeps today's finished page (spec #1029, story 5). 3: no edit, out of scope (spec § Out of Scope). 4: the Activity feed has no Countdown entry, so there is nothing to name. 5: per device (spec § Out of Scope).

The questions as the export raised them:
1. **Rad aufdecken: server rule for finished Events.** #957 opens the uncover only in a Running Session. Extend `uncover.rejection` to `finished` (Hidden wheel, not yet uncovered) and add the stage block `finishedWheel`. Label: 0.25.
2. **FinishedWheel for a wheel that was never hidden?** An open wheel is uncovered by nature. Show „Das Rad“ on every finished Lucky Wheel Event (without the badge), or only after an uncover? This hand-off assumes only after an uncover. Label: question.
3. **Rename a running Countdown.** The title is set with the Countdown only; changing it means resetting. Is an edit while it runs wanted? Label: post-0.25.
4. **Activity feed for a titled Countdown.** If the feed gets a Countdown entry, it should name the title („{name} hat den Countdown „Pause“ gestellt“). Label: question.
5. **Volume per User or per device?** This hand-off keeps them per device like „Ton“. If the Profil card should sync them across devices, they move to the User. Label: question.
