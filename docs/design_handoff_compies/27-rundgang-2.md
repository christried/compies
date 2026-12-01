# 27 Rundgang 2 (Demo-Runde)

The second chapter of the tour: a demo. The real Event page's components with made-up data, in which Compibert walks the User through one Round. Twice the User acts (takes a Seat, holds the Veto). Offered on the Event page once a Session has a Date. Ref: `Rundgang 2.dc.html` (sections 1–4), `Rundgang2Stage.dc.html` (frame and placement logic for every picture), chapter 1 in `17-rundgang.md` / `Rundgang.dc.html`, `RundgangFace`, `CompibertRig`, 11-event-seite, `VetoWindow`, DS People.

**New tokens: none. New Compibert art: none. New rig state: none.** Everything not listed here is chapter 1 unchanged: `TourSpotlight` (scrim `--cp-overlay`, ring `--cp-primary`, layer `--cp-z-modal`), `TourBubble` box, tail and shadow, `TourFace` (head crop, Hallo / Zeigt / Freut sich), the placement rules and the step-change motion.

Every name, picture and game in the demo is made up (initials on a tint, initial covers). The only real data is the User's own name and picture, shown as „Du“.

---

## As built (0.36, #1095)

Where the build differs from this note. The spec is #1095; its decisions hold over the note where they differ.

- **Deviation (0.36, #624):** the demo's cast is **two teams of two**, not four (the spec: „always Teams with two teams“): Nudel (Pit and the User's free Seat) and Socken Sturm (Frieda, Bodo); Mo and the Host on the Tribüne. Points are linear for two teams (1 · 0); the reveal shows Socken Sturm's Veto, and the User's beside it once they cast it. The team colours are positions 1 and 2, as every Event's.
- **Deviation (0.36, #624):** the Host is **Kim**, an invented name, not Compibert, and the Event is „Probe-Abend“: Compibert is never named in UI copy (GLOSSARY), and a Member name shows wherever the page prints the Host. Nobody has a picture: every person but the User shows their initial, every game its initial cover. The spec's „pictures from the app's own assets“ is not built (review 0.36: it stands; the note draws initials too, and no request leaves the app for a picture).
- **Deviation (0.36, #624):** the fixture is a typed module (`app/utils/tour/demo-round.ts`), not `app/fixtures/demo-round.json`: its read is an `EventView`, so a change of the Event read breaks the build until the demo follows, and its instants are relative to the moment the demo opens (the Session's Date is the next quarter hour at least half an hour ahead).
- **Deviation (0.36, #624):** the Round has a **Clip** state: the drawn game has no video, so the page shows its card as the Clip, as it does for every such game (the spec's story 10; the note skips the Clip). The Veto window is held after the Clip, 23 s before its end, so the Clip's backdrop covers nothing a later step points at.
- **Deviation (0.36, #624):** the demo's states are `teamChoice`, `spin`, `clip`, `veto`, `reveal`, `play` and `result`; a step names one (`useDemoEvent().moveTo`). The second spin (Kartoffel Kart) is not played on screen: `play` shows it stopped and set.
- **Deviation (0.36, #624):** the side panel shows „Tabelle“ only, and the phone's TabBar „Event“ and „Tabelle“: the Chat and the Aktivität read the real server.
- **Deviation (0.36, #624):** the route is `/e/<slug>?demo=1`, rendered on the device only; the real Event's read is still followed, and a Session of it that starts ends the demo (spec story 16). A demo opened from Profil runs on no real Event.
- **Deviation (0.36, #1097):** the chapter has **9 steps**, not 8: `demoHello`, `demoSeat`, `demoSpin`, `demoClip`, `demoVeto`, `demoReveal`, `demoPlay`, `demoPoints`, `demoEnd` (`DEMO_TOUR` in `shared/tour.ts`, texts `tour.<id>.*`), each naming the demo state it needs; the Clip is a step of its own (D4). The step ids are camelCase, not the note's `demo.hallo` keys.
- **Deviation (0.36, #1097):** in this ticket **every step only points**: `demoSeat` (on the Game board, anchor the User on the Tribüne) and `demoVeto` (on the Veto bar, anchor its button) keep the places of the acting steps, which #691 builds. `demoSeat` points at the whole board (D5), not at TeamZone „Nudel“; the demo seats the User itself when it moves on to the spin.
- **Deviation (0.36, #1097):** the things are `data-tour` values `board`, `wheel` (the Lucky Wheel), `clip` (the Clip's card), `veto-bar`, `veto-window` (the inline Veto window, for the reveal), `rounds` (the set Round) and `standings` (the stage's Standings): `demoSpin` points at the wheel, not at a Round card, and `demoPoints` at the whole Standings, without an anchor on the User's row.
- **Deviation (0.36, #1097):** the demo's mark is the header in its `demo` look as drawn, with these differences: the title is „Probe-Abend“ at every width (D9), the step count uses the shipped `tour.countLabel`, the document title is the Event's name „Probe-Abend“, and the header's colour change has no crossfade (no enter/leave motion for the demo yet). The step count also stays in the bubble.
- **Deviation (0.36, #1097):** the scrim starts under the header by a `clip-path` on the Tour's layer (no `top` prop on TourSpotlight); the header is not inert, so „Demo beenden“ takes a click. The bubble still traps Tab, so from the keyboard the way out is Esc, not Tab to the header.
- **As built (0.36, #1097):** the chapter's first and last steps sound by their faces, as every Tour's do (`tourStepCue`, review 0.35): `demoHello` chirps (`cb-hi`), `demoEnd` cheers (`cb-yay`). The chapter opens once the Tour's files are loaded (`useCuePlayer().tourLoaded`, at most 1.5 s, at once with Ton off), so the greeting is heard (review 0.36).
- **As built (0.36, #1097):** „Fertig“ on the last step, „Demo beenden“, Esc and the browser's Back end the demo, back on the Event page. `DemoEventPage` says how once (`ended`: `finished`, `left`, or `interrupted` when a real Session starts) before `leave`; the offer's „seen“ (#1098) listens to it. A demo left early is not „unchanged“ (D3: leaving counts as seen) — #1098 decides with `ended`.
- **As built (0.36, #691):** `demoSeat` and `demoVeto` are acting steps (`act: 'seat' | 'veto'` on the step, not `kind`/`action`/`done()`): what counts as done (`tourActDone`: a Seat in Nudel, the Party's Veto cast), whether „Weiter“ goes on (`tourMayGoOn`) and what „Überspringen“ does (`tourSkip`: the demo does the action) are pure rules in `shared/tour.ts`, read from the demo's facts.
- **Deviation (0.36, #691, D5):** the Seat is taken with the board's real gestures, dragging oneself from the Tribüne onto Nudel or tapping oneself and picking „Nach Nudel“ in the MoveToMenu; there is no clickable „Hier rein“ slot. The hole and the live cut-out are the whole board (Tribüne and teams), not TeamZone „Nudel“, and the focus goes to the User on the Tribüne. One task line for pointer and touch („Zieh dich zu Nudel, oder tipp auf dich und wähl „Nach Nudel““), no `(pointer: coarse)` pair; texts are `tour.demoSeat.*` / `tour.demoVeto.*` (`task`, `doneTitle`, `doneText`, `doneTextSkipped`, `doneTask`), not `demo.seat.*`.
- **Deviation (0.36, #691):** the acting bubble has two moments, **ask** and **done**; no **wait** moment: the task row does not mirror the hold's fill or time left (HoldToConfirmButton has no progress event), there is no „Zu früh losgelassen“ line (an early release just leaves the step asking), and no idle nudge, no 6 s / 12 s spotlight pulse, no face nod or hop on done. The task row swaps its colours over `dur-base` (none under Reduced motion); „Weiter“ has no tick when it turns on.
- **Deviation (0.36, #691):** the live cut-out is the step's whole hole (a shield with an even-odd `clip-path` hole), not a `data-tour-target` inside it; while the step asks, the page behind is not inert, the shield keeps the rest out of reach, and Tab goes round the thing's focusables and the bubble's buttons (the bubble stays `aria-modal="true"`). Esc from the thing or the bubble leaves the demo; a menu or sheet the board opened keeps its own keys. Once done, the page is inert again and the focus moves to „Weiter“.
- **As built (0.36, #691):** „Überspringen“ shows on an acting step while it asks (the chapter's other steps keep none) and never ends the demo. Going back to the Seat step after the spin finds it done (the demo seated the User at the spin), so it shows its confirmation.
- **Deviation (0.36, #1098):** the card is for a **Member who does not host** the Event (the spec), not „Members and host alike“. It is the Stage module's piece `offer`, pinned right under the Head in the page kinds `teams`, `between` and `done`; it does not wait for a sheet or a synced moment. So it also shows between Sessions, after real Sessions have been played, as long as the User has not seen the demo (the spec's rule, review 0.36: it stands; the title „Erster Spieleabend? Kurz erklärt“ stays).
- **Deviation (0.36, #1098):** „seen“ is **one number per chapter** on the User (`users.demo_seen_version`, `AuthUser.demoSeen`, the routes' `tour: 'demo'`), not the tri-state `tour.demo.offer`. Finishing the demo, **leaving it early** and dismissing the card set it; a real Session that interrupts the demo does not. The card waits until the first chapter is seen or skipped and never shows in the visit that showed it.
- **Deviation (0.36, #1098):** dismissing has **no „Rückgängig“**: the toast „Ausgeblendet. Die Proberunde findest du in deinem Profil.“ has no action, and Profil offers the demo at any time. The card leaves with the stage's own leave motion, not a collapse of its own; focus goes to the next block's heading.
- **Deviation (0.36, #1098):** the card's sentence is „Spiel eine Proberunde mit erfundenen Leuten: …“ without „mit Compibert“ (D9). The title is one `<h2>` at both widths (a grid: face and title side by side below 600, the button and „Ausblenden“ beside the text from 600 up). The face waves once as the rig's `wave` reaction, then idles.
- **Deviation (0.36, review fixes):** the copy follows the glossary and says only what the screen does not show: a Seat is „Slot“ (`tour.demoSeat.title` „Such dir einen Slot“, not „Such dir einen Platz“; „Platz“ is a Place in a Result), and the card's and Profil's sentence say „ins Team setzen“ for „Platz nehmen“. `tour.demoHello.text` is „Ich zeige dir eine ganze Runde, vom Glücksrad bis zu den Punkten. Zweimal bist du selbst dran.“ (the header already says it is made up), and `tour.demoEnd.text` is „So läuft jedes Spiel. Im echten Event spielst du mit deinen eigenen Leuten.“, true from Profil too, where there may be no Event waiting.
- **Deviation (0.36, #1098):** Profil has a **row of its own, „Proberunde“**, right under „Rundgang“, with „Proberunde starten“ (the Host's two Tour buttons keep their row). It opens the demo on its own page, `/proberunde` (no real Event behind it); leaving it goes back to Profil. The demo's „seen“ number has no reset (the reset route refuses `tour: 'demo'`): the row runs the demo itself at any time.

---

## Steps

| # | Key | Kind | Thing (`data-tour`) | Anchor | Face |
|---|---|---|---|---|---|
| 1 | `demo.hallo` | look | — (bubble centred) | — | Hallo |
| 2 | `demo.seat` | **act: seat** | TeamZone „Nudel“ | its free slot „Hier rein“ | Zeigt → Freut sich |
| 3 | `demo.wheel` | look | Round card (drawn game + pool) | the drawn GameCard | Zeigt |
| 4 | `demo.veto` | **act: veto** | VetoWindow bar (desktop bar / mobile action bar) | HoldToConfirmButton „Veto halten“ | Zeigt → Freut sich |
| 5 | `demo.reveal` | look | VetoWindow party tiles | the User's own party tile | Zeigt |
| 6 | `demo.play` | look | Round card (now „Kartoffel Kart“, Wird gespielt) | the GameCard | Zeigt |
| 7 | `demo.points` | look | Leaderboard | the User's team row | Zeigt |
| 8 | `demo.ende` | look | — (bubble centred) | — | Freut sich |

- Always 8 steps, nothing is skipped (the data is fixed).
- Between steps the demo plays the other parties' moves itself (Compibert spins, Socken Sturm vetoes, results are entered) with the real components' own motion, then the next bubble lands.
- Never starts while a synced moment or a sheet is open on the real page; it waits (as chapter 1).

---

## Additions to 02-components.md

## DemoOfferCard
**Scope:** [1.4] · **Ref:** Rundgang 2 § 1

- **Props:** `state: 'shown' | 'hiding'`, emits `start`, `dismiss`
- **Shown when:** a Session of this Event has a Date (EventPage states `teams`, `between`, `done`), `tour.demo.offer` on the account is not `hidden` / `done`, chapter 1 is done or skipped (never in the same visit as chapter 1), no Session is `running`, no synced moment / sheet open. Members and host alike.
- **Place:** directly under `EventPageHead`, above any NoticeBanner and the GameBoard; full stage width.
  - **≥ 600:** one row, align centre, gap 18, padding 14 16 14 18: TourFace 64 (Hallo, held after its wave) · title + sentence (flex 1, sentence max 560) · button · dismiss.
  - **< 600:** column, gap 10, padding 14: [TourFace 52 · title (balance), padding-right 36] · sentence · button `block` · dismiss absolute top 4 / right 4.
- **Box:** `surface`, border `--cp-bw` `line`, radius 16 (as HowWePlayCard). No shadow (it must not out-shout the board).
- **Title:** display, 23 / 20 px, lh 1.05. **Sentence:** 15 px, lh 1.45, pretty.
- **Button:** AppButton `secondary` md, icon `play`, „Proberunde starten“. The page's one primary stays where it is (dock / board).
- **Dismiss:** IconButton `ghost` 40 (36 < 600), icon `x`, hit 44, `aria-label` „Ausblenden“, ring `line-soft`.
- **Face:** `RundgangFace` (TourFace) on the card: dark = Sticker rim, as on the bubble. It waves once on first paint, then idle without micro-actions; no eye follow.
- **States:** shown · hover/focus (button only) · hiding (collapse) · gone (toast with undo).
- **Dismiss flow:** sets `tour.demo.offer = hidden` (account) → card collapses → ToastStack: „Ausgeblendet. Die Proberunde findest du in deinem Profil.“ + text button „Rückgängig“ (5 s, restores the card and the flag). Profil → Rundgang section gets „Proberunde starten“ next to „Rundgang starten“.
- **After the demo:** finished → `tour.demo.offer = done`, card gone. Left early → unchanged.
- **Accessibility:** `<section aria-labelledby>` its `<h2>`. Face `aria-hidden`. After dismiss focus moves to the next block's `<h2>` (`tabindex="-1"`); after „Rückgängig“ back to the card's button.

## AppHeader (change: variant `demo`)
**Scope:** [1.4] · **Ref:** Rundgang 2 § 2

The demo's mark. Replaces the header while the demo is open; the page underneath is the real EventPage with the demo fixture.

- **Props:** `variant: 'default' | 'demo'`, `step`, `total`, emits `exitDemo`
- **Visual:** height as the header (64 / 56). Fill `--cp-ink`, text `--cp-paper` (the light/dark swap of the existing pair; in Dunkel the bar is cream with dark type). No bottom border (it would be the same colour).
  - Stamp „DEMO“: `--cp-primary` fill, `--cp-on-primary` text, 2 px `--cp-paper` border, radius 8 (7), display 21 / 17 px, uppercase, letter-spacing .04em, `rotate(-3deg)`, height 34 / 28.
  - **≥ 600:** stamp · [„Probe-Abend mit Compibert“ 16 / 800 + „Alles hier ist erfunden. Nichts davon landet in deinem Event.“ 13 / 600] (flex 1) · „Schritt n von 8“ 13 / 700 tabular · exit button.
  - **< 600:** stamp · [„Probe-Abend“ 15 / 800 + „Alles erfunden · Schritt n von 8“ 12 / 600] · exit button „Beenden“.
  - Exit button: 44 high, pill, 2 px `--cp-paper` border, transparent, `--cp-paper` text 15 / 800 (14 < 600), icon `x` 18 / 16. Hover: fill `--cp-paper`, text `--cp-ink`.
- **Hidden in demo:** hub nav, SoundToggle, header avatar, the logo (the stamp takes its place).
- **Layer:** the header is never under the scrim in chapter 2 (see TourSpotlight); it stays interactive and is **not** `inert`.
- **Exit:** „Demo beenden“, `Esc`, browser Back. No confirm. Returns to the real Event page, restores its scroll position, focus on DemoOfferCard's button.
- **Accessibility:** `<header role="banner">` with `aria-label="Demo: Probe-Abend"`; exit button `aria-label="Demo beenden"` on both widths. Document title „Demo · Probe-Abend · COMPIES“.

## EventTour (change: chapter 2)
- **New props:** `chapter: 1 | 2`, `fixture` (the demo cast, below). Chapter 2 mounts EventPage with `demo: true` + fixture in place of the live Event (route `/e/:id?demo=1`). Client-only: no request leaves the page, no Activity, no sound unless the User's sound is on.
- **Steps** get `kind: 'look' | 'act'` and for `act`: `{action: 'seat' | 'veto', target, done: () => boolean}`.
- **Non-acting steps in chapter 2 have no „Überspringen“** (the way out is in the header). Esc = Demo beenden.
- **Synced moments in the demo** (wheel, veto window, reveal) run locally on a fake clock; the veto clock **stands** while an act step waits, so time never runs out on the User.
- `done({finished, at})` sets `tour.demo.offer = done` when finished.

## TourSpotlight (change)
- **New prop:** `top = 0` (px). Chapter 2: `top = header height` (64 / 56). The layer (scrim, hole, shield) starts there; a hole running above it is cut there (ring open), as with the sticky header in chapter 1.
- **New prop:** `live = false`. Act steps: the shield gets a cut-out exactly the thing's `data-tour-target` (the „Hier rein“ slot, the HoldToConfirmButton), so only that receives pointer events. Everything else in the hole stays inert.
- **New state:** `pulse` — one ring pulse: a second outline that starts at offset 0, opacity 1 and goes to offset 8, opacity 0. Fired by TourBubble at 6 s and 12 s of waiting, then never again.

## TourBubble (change: `act`)
**Ref:** Rundgang 2 § 3

- **New prop:** `act?: { action: 'seat' | 'veto', moment: 'ask' | 'wait' | 'done', progress?: 0–1, remaining?: string, skipped?: boolean }`
- **Size, box, tail, face, title row, body:** unchanged (400 / 100vw − 24).
- **New row „task“** (between body and buttons, margin-top 14): min-height 48, padding 8 12, radius 12, gap 10, icon 20 + text 15 / 14 px 800, lh 1.3 + aside 13 / 700 tabular (right). `role="status"`, `id` used as „Weiter“'s reason.
  - **ask:** border 2 px **dashed** `line`, transparent. Icon `mouse-pointer-click` (seat) / `hand` (veto).
  - **wait:** border 2 px solid `line`, fill `surface-2`. Veto: an inner fill bar from the left (`--cp-ink` at .2, exactly the HoldToConfirmButton fill) at the hold's progress, aside = time left („0,4 s“). Idle (no input for 6 s): text changes to the plainer nudge.
  - **done:** border 2 px solid `line`, fill `--cp-success`, text `--cp-on-success`, icon `circle-check`.
- **Buttons:**
  - ask / wait: „Überspringen“ (ghost, as ch. 1) · spacer · „Zurück“ · „Weiter“ **off**: AppButton disabled look (dashed `ink-3`, `paper-2`, `ink-2`, no shadow), `aria-disabled="true"`, `aria-describedby` = task row. Never hidden, so nothing moves when it turns on.
  - done: spacer · „Zurück“ · „Weiter“ primary (focus moves here).
- **„Überspringen“ in an act step** does the action for the User (Seat taken / Veto cast by the demo) and goes to **done** with the `_skipped` body. It never ends the demo.
- **Title / body:** ask and wait use the step's; done swaps to the done title and body (content swap at the same height rule: placement re-measures, bubble does not move if the height is within 24 px, otherwise it slides there in 0.22 `EASE.out`).
- **Face:** ask: Zeigt + nod. wait: Zeigt, pupils hold on the anchor; nod again with each pulse. done: Freut sich, **one** hop (cheer hop loop stopped after 0.58 s, then lands as in ch. 1).
- **Accessibility:** act steps use `aria-modal="false"`: focus goes to the **thing** (the „Hier rein“ button / the HoldToConfirmButton), Tab cycles thing → bubble buttons → thing. Space / Enter take the Seat; Space / Enter **held** 1 s casts the Veto (HoldToConfirmButton as is). Live region (polite): ask „Schritt 2 von 8: Such dir einen Platz. Klick auf Hier rein.“, done „Du sitzt. Du bist in Nudel.“

### Per action

| | Seat (step 2) | Veto (step 4) |
|---|---|---|
| Thing | TeamZone „Nudel“ (radius 14 → hole 22) | VetoWindow bar (runs past the window bottom / sits on the TabBar) |
| Live target | the free slot „Hier rein“ (Sonne, 44 / 36 circle, + icon) | HoldToConfirmButton `hot`, „Veto halten“, aside „1 übrig“, help „1 Sekunde halten“ (`common.holdToConfirm` rule: always visible on first use) |
| Desktop alternative | drag own avatar from Bench onto the slot also counts | — |
| wait = | no input 6 s (nudge + pulse); or a drag in progress | button held (fill + progress); released early → back to ask with „Zu früh losgelassen. Nochmal, bis er voll ist.“ |
| done = | „Du“ in the slot (UserAvatar drop pop), zone border 3 px (mine), count 2/2, Bench loses „Du“ | button locked („Veto eingelegt“, `lock`, `surface-2`), seal stamp „VETO“, help „Wird nach Ablauf aufgedeckt.“ (short form of `veto.sealed`) |

---

## Demo fixture (the cast)

Shipped as a static JSON (`app/fixtures/demo-round.json`), never generated from the User's contacts or Events.

- **Event:** „Probe-Abend“, 1 Session „heute, 20:00“, format 4 Teams à 2, 6 games, Glücksrad + 1 Veto per team and game, points 4 · 3 · 2 · 1.
- **Host:** Compibert. Picture = `assets/compibert/compibert-head.svg` on `--cp-primary`, crown, on the Tribüne.
- **Teams** (team colours 3, 5, 6, 7 so the demo never looks like a real Event's 1, 2, 4, 8; names built by TeamNameBuilder, one word per member):
  - 3 „Nudel“: Pit (Nudel) + one free seat → the User
  - 5 „Socken Sturm“: Frieda (Socken), Bodo (Sturm)
  - 6 „Toaster Bande“: Ulli (Toaster), Hanne (Bande)
  - 7 „Pixel Pudel“: Ronja (Pixel), Edda (Pudel)
- **Bench:** Mo; the User („Du“) starts here.
- **People pictures:** UserAvatar fallback (initial on its tint). No photos.
- **Games** (GameCard initial covers on the accent from the title hash, no cover images, no clips): Socken Golf (2–8, Teams) · Kartoffel Kart (2–8, Alle gegen alle) · Toast Royale (4–16, Teams) · Turm Tumult (2–8, Teams) · Nudel Derby (2–12, Alle gegen alle) · Pixel Pogo (2–8, Teams).
- **The Round:** wheel draws Socken Golf → Veto by Nudel (the User) and Socken Sturm → reveal: two vetos, Socken Golf off the wheel → wheel draws Kartoffel Kart → played (ClipPlayer skipped: no clip) → result: Nudel 1., Pixel Pudel 2., Toaster Bande 3., Socken Sturm 4.

---

## Placement per width

Chapter 1's rules and constants apply unchanged, with two changes:

- **Usable area starts under the header:** `minY = header + margin + |faceTop|` (≥ 600: 64 + 24 + 20 = 108; < 600: 56 + 12 + 16 = 84), so the face never overlaps the demo mark.
- **Hole near the window bottom** (Veto bar): the fit tests use the visible part of the hole (clipped to the window); the bubble goes **above**, tail at the bottom on the button.

| Step | ≥ 600 (1440) | < 600 (390) |
|---|---|---|
| 2 Seat | scroll the board under the header (+24); bubble **below** the TeamZone, tail up at „Hier rein“, left edge at 24 (face corner rule) | scroll the TeamZone to header + 16; bubble below, full width − 12 |
| 3 Wheel | Round card; bubble **below**, tail at the drawn GameCard | Round card taller than half the window → anchor on the GameCard; bubble below or docked |
| 4 Veto | Veto bar at the stage bottom (left of the SidePanel); bubble **above**, centred on the button, clamped right to 24 + 10 shadow | Veto action bar above the TabBar; bubble above, full width − 12 |
| 1, 8 | centred, as ch. 1 | centred |

DemoOfferCard: see its section; it is part of the page flow, not a layer.

---

## Additions to 04-motion.md

### Rundgang 2 [1.4]
All GSAP, eases = token beziers (`EASE.*`).

| Moment | Values |
|---|---|
| Offer card in (state becomes `teams`) | part of the EventPage Flip: `dur-slow` `ease-out`; face waves once (`wave` 1 loop, then idle) |
| Offer card dismiss | card `opacity 1→0` `dur-fast` `ease-in`, then `height → 0`, padding/margin → 0, `dur-base` `ease-in`; blocks below Flip `dur-slow` `ease-out`; toast in `y 20→0, opacity` `dur-base` `ease-out` |
| Undo | reverse: height `dur-base` `ease-out`, then opacity `dur-fast` |
| Enter demo | stage `opacity 1→0` `dur-fast` `ease-in`; swap to fixture; header fill/text crossfade to the demo variant `dur-base` `ease-io`; stage `opacity 0→1` `dur-base` `ease-out`; then ch. 1 „Start“ |
| Leave demo | ch. 1 „End“ (no avatar tick); header crossfade back `dur-base`; real stage `opacity 0→1` `dur-base`; scroll restored (no smooth scroll) |
| Act: ask | ch. 1 bubble in; task row has no own motion |
| Act: wait (veto) | task fill mirrors the button fill: `scaleX` 0→1, `dur-hold` (1 s) `linear`; release early: → 0, 0.2 `power2.out` (HoldToConfirmButton values) |
| Act: wait (idle 6 s / 12 s) | spotlight pulse: outline-offset 0→8, opacity 1→0, `dur-slower` (0.6 s) `ease-out`, twice max; face `nod` (ch. 1) |
| Act: done | task row: border/fill colour `dur-base` `ease-out`; check icon `scale .6→1.12→1` 0.34 (UserAvatar drop pop); title/body crossfade `dur-fast`; „Weiter“ off → on: style swap `dur-fast` + `animate-tick` (`scale 1→1.14→1`, `dur-base`); face `cheer`, hop loop cut at 0.58 s, land 0.2 `power2.in` |
| Seat taken | the page's own: UserAvatar drop `scale .6→1.12→1` 0.34; Flip from the Bench |
| Veto cast | the page's own: seal stamp `scale 2→1, rotation −8`, 0.3 `back.out(2.4)` |

### Reduced
- Offer card: dismiss = cut (no collapse), toast fades `dur-fast`. Face held.
- Enter / leave: opacity only, `dur-fast`.
- Act: no pulse (the nudge text alone), task row colour swaps instantly, no tick; hold fill kept (it is information). Face: held pose, blink kept.

---

## Copy (de, placeholder, reviewed separately)
```
demo.offer.title             Erster Spieleabend? Kurz erklärt
demo.offer.body              Spiel mit Compibert eine Proberunde mit erfundenen Leuten: Platz nehmen, Glücksrad, Veto. Dauert etwa zwei Minuten.
demo.offer.start             Proberunde starten
demo.offer.hide              Ausblenden
demo.offer.hidden_toast      Ausgeblendet. Die Proberunde findest du in deinem Profil.
demo.offer.undo              Rückgängig
profile.demo.start           Proberunde starten

demo.mark.stamp              Demo
demo.mark.title              Probe-Abend mit Compibert
demo.mark.title_short        Probe-Abend
demo.mark.line               Alles hier ist erfunden. Nichts davon landet in deinem Event.
demo.mark.line_short         Alles erfunden
demo.mark.count              Schritt {n} von {total}
demo.mark.exit               Demo beenden
demo.mark.exit_short         Beenden
demo.mark.aria               Demo: Probe-Abend
demo.doc_title               Demo · Probe-Abend · COMPIES
demo.head.kicker_teams       Demo · Session 1: heute, 20:00 · Teamwahl offen
demo.head.kicker_running     Demo · Session 1 läuft seit 20:00
demo.head.title              Probe-Abend

demo.hallo.title             Eine Runde zum Üben
demo.hallo.body              Das hier ist ein Probe-Abend mit erfundenen Leuten. Ich bin heute der Host, und du kannst nichts kaputt machen.
demo.seat.title              Such dir einen Platz
demo.seat.body               Steht der Termin, setzt sich jeder in ein Team. Bei Nudel ist noch ein Platz frei.
demo.seat.task_pointer       Klick auf „Hier rein“.
demo.seat.task_touch         Tipp auf „Hier rein“.
demo.seat.nudge_pointer      Der gelbe Platz bei Nudel. Ein Klick reicht.
demo.seat.nudge_touch        Der gelbe Platz bei Nudel. Einmal antippen reicht.
demo.seat.drag               Lass dich über dem gelben Platz los.
demo.seat.done_title         Du sitzt!
demo.seat.done_body          Du spielst mit Pit im Team Nudel. Im echten Event bleibt dein Team den ganzen Abend.
demo.seat.done_body_skipped  Ich hab dich zu Pit ins Team Nudel gesetzt. Im echten Event suchst du selbst aus.
demo.seat.done_task          Du bist in Nudel
demo.wheel.title             Das Glücksrad
demo.wheel.body              Der Host dreht, das Rad zieht ein Spiel aus eurem Pool. Alle sehen es im selben Moment.
demo.veto.title              Kein Bock? Veto!
demo.veto.body               Das Rad hat Socken Golf gezogen. Will dein Team das nicht spielen, legt ihr ein Veto ein: eins pro Team und Spiel.
demo.veto.task               Halt den Veto-Knopf gedrückt, bis er voll ist.
demo.veto.holding            Weiter halten …
demo.veto.remaining          {s} s
demo.veto.early              Zu früh losgelassen. Nochmal, bis er voll ist.
demo.veto.done_title         Veto eingelegt
demo.veto.done_body          Die anderen sehen es erst, wenn die Zeit um ist. Dann wird für alle gleichzeitig aufgedeckt.
demo.veto.done_body_skipped  Ich hab das Veto für euch eingelegt. Im echten Spiel hältst du selbst.
demo.veto.done_task          Euer Veto ist drin
demo.reveal.title            Aufgedeckt
demo.reveal.body             Zwei Teams waren dagegen. Socken Golf fliegt raus, das Rad dreht nochmal.
demo.play.title              Jetzt wird gezockt
demo.play.body               Kartoffel Kart steht. Ihr spielt, wo ihr wollt, COMPIES zählt nur die Punkte.
demo.points.title            Punkte
demo.points.body             Nach dem Spiel trägt der Host die Plätze ein. Die Tabelle läuft über den ganzen Abend.
demo.ende.title              Das war eine Runde
demo.ende.body               So läuft jedes Spiel. Jetzt mit deinen Leuten: dein Event wartet.
demo.ende.done               Zum Event
demo.live.ask                Schritt {n} von {total}: {title}. {task}
demo.live.done               {done_title}. {done_task}.
```
Reused unchanged (docs/de.json + 17): `tour.count`, `tour.count_a11y`, `tour.next`, `tour.back`, `tour.skip`, `board.dropHere` („Hier rein“), `board.free` („Frei“), `veto.hold` (button label), `veto.sealed` („Veto abgegeben. Wird nach Ablauf aufgedeckt.“, help line once cast), `common.holdToConfirm`. The frames show the VetoWindow ref labels („Veto halten“, „1 übrig“); the build uses the shipped keys. Fixture names (people, teams, games) are data, not copy keys, and never translated.
Pointer vs touch copy is chosen by `(pointer: coarse)`, not by width.

## Checks
- Every frame: the demo mark is never dimmed and never covers the thing; the face never overlaps the header.
- Act steps: „Weiter“ is in the same place in all three moments; the task row holds the longest German string (seat nudge, touch) on two lines at 390.
- Light and dark: demo header inverts (ink ↔ cream); stamp Sonne on both; task row done = Erfolg with `on-success` text (AA); ring Sonne on both scrims.
- Keyboard only: Seat by Enter, Veto by held Space, „Demo beenden“ reachable at all times (Tab from the bubble's last button reaches the header).
- Nothing from the demo is written to the server, the Activity feed, the archive or the User's stats.
