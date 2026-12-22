# Handoff: COMPIES

> Phase 5 package for Claude Code. English text, German UI copy. Read this file first, then follow the links.

## ⚠ Priority change: the MVP ships first

We already have a group waiting to use COMPIES for a real gaming night. So the **first release is an MVP where only date coordination works** (sign-in, create an Event with date proposals, invite link, poll, confirm, .ics). Every other area of the app is visible but shows a **construction site** (Bauzaun, Absperrband, Compibert with a hard hat).

- Designs: `App MVP Terminfindung.dc.html` (screens M1–M4) and the reusable `BaustelleZone.dc.html`.
- Ticket order: [07-scope-and-tickets.md](07-scope-and-tickets.md) puts the MVP cut (**T1, T2a, T5a, T7a**) before everything else. The rest of the 1.0 order stays as planned.
- The MVP is not throwaway: it uses the real data model, the real tokens and the real components. 1.0 tickets extend the same screens.

## Overview

COMPIES (from *competitiveness*) organises game nights for groups of friends: finding a date, forming teams, picking games (lucky wheel, pick & ban, …), recording results, a live leaderboard and a big award ceremony. Games are played outside the app. Everyone is live on the same page at the same time; one Host runs the Event. Primary device: desktop. Mobile is fully functional. Shipped as a PWA. UI language 1.0: German (i18n from day one).

## About the design files

The files in `reference/` are **design references built in HTML** ("Design Components", `*.dc.html`). They show the intended look, states and behaviour. They are **not production code**. Recreate them as Vue components in the Nuxt app. Open any `reference/*.dc.html` directly in a browser (they load `support.js` next to them). Start with `reference/App Screens.dc.html` (index of all screens) or `reference/App Flows.dc.html` (5 click-through flows).

Every screen page reads URL params, so tickets can link straight to a state:
`?s=<screen>&st=<state>&vp=desk|mob&theme=light|dark`. Example: `App MVP Terminfindung.dc.html?s=poll&st=host&vp=mob&theme=dark`.

## Fidelity

**High fidelity.** Colours, type, spacing, radii, shadows, states and motion are final. Recreate pixel-close. All values come from the tokens; no raw values in components.

## Stack (to be confirmed in the first Claude Code session)

Planned: Nuxt (Vue) + Tailwind CSS v4 · Neon + Drizzle · Better Auth (Discord, Twitch) · Vercel · Cloudflare Durable Objects + PartyServer (realtime) · Cloudflare R2 · PWA · nuxt-og-image (Satori) · GSAP · TresJS (optional, ceremony only).

**Design verdict: Nuxt + Tailwind is a good fit, no push-back.** The design is framework-agnostic: tokens are CSS variables with a ready Tailwind v4 `@theme`, Compibert is an inline SVG rig driven by GSAP, all components are plain DOM + CSS. Nothing in the design needs React or a specific UI kit.

Notes for the stack decision (leave the final call to the Claude Code session):
1. **MVP needs only:** Nuxt + Tailwind + Better Auth + Neon/Drizzle + Vercel. No Durable Objects, R2, push or OG images yet. The poll refreshes by polling every 15 s while the tab is visible (the UI already says „Aktualisiert sich von selbst“). Swap to realtime events in T6 without UI changes.
2. **Two platforms (Vercel + Cloudflare)** means cross-origin websockets: the Durable Object must verify who connects. Suggested: Nuxt mints a short-lived signed room token (JWT, 60 s, contains userId + eventId + role); the DO verifies it on connect. Alternative worth evaluating: run Nuxt on Cloudflare too (Nitro `cloudflare` preset) to keep one platform and same-origin sockets. Neon works from Workers via its HTTP driver.
3. **Server time is the clock** for every synchronised moment (wheel stop, clip start, countdowns, reveals). See [04-motion.md § Synchronised moments](04-motion.md#synchronised-moments). This is the one hard requirement the design puts on realtime.
4. **iOS web push** only works for installed PWAs (iOS 16.4+). The design already has an iOS install sheet (screen 29) and a soft push ask (28).
5. **GSAP**: all plugins used (Flip, optional MotionPath) are free in current GSAP 3.x. No Rive, no Lottie (brief).
6. **Satori** (share image): flexbox only, no conic gradients, no filters, fonts as buffers. The share image is designed for this already.

## Contents

| File | What |
|---|---|
| [01-tokens.md](01-tokens.md) + `tokens/` | Tailwind v4 theme, light/dark, 8 team colours + patterns + symbols, motion tokens, MVP construction utilities |
| [02-components.md](02-components.md) | Every Vue component: purpose, props/variants, states, slots, desktop vs mobile, a11y, motion, scope |
| [03-screens.md](03-screens.md) | Every screen (M1–M4, 01–36): layout + breakpoints, components, data, host vs player, states, **realtime events**; event catalogue |
| [04-motion.md](04-motion.md) | GSAP timeline per animation + reduced-motion twin, Compibert rig + state machine, synchronised moments |
| [05-assets.md](05-assets.md) | Compibert, coin, emotes, icons, construction assets, sound cues, share image, battle replay storyboard |
| [06-copy.md](06-copy.md) + `i18n/locales/de.json` (repo root) | All German UI copy as i18n keys (vue-i18n), incl. info sheet copy, hidden-wheel names, errors, empty states, push |
| [07-scope-and-tickets.md](07-scope-and-tickets.md) | Scope labels, MVP cut, 1.0 ticket order, Post-1.0 issues, data model notes |
| [08-open-questions.md](08-open-questions.md) | Everything still unclear or assumed |
| [09-neuigkeiten.md](09-neuigkeiten.md) | The „Neuigkeiten“ page (Changelog, 1.2): its new elements, motion and states |
| [10-footer-und-anmerkungen.md](10-footer-und-anmerkungen.md) | Page footer, „NEU“ chip, slimmer profile menu, the Note popover/dialog in „Wer kann wann?“ and the Note editor (1.2) |
| [11-event-seite.md](11-event-seite.md) | The Event page with Game board, Activity feed and Host dock per state, desktop and mobile (1.4); ref `reference/App Event-Seite.dc.html` |
| [12-siegerehrung-unentschieden.md](12-siegerehrung-unentschieden.md) | The Tie variant of the Award ceremony and the Share image: several Winners, the „gleichauf“ game chip (0.9, #310); ref `reference/Siegerehrung Unentschieden.dc.html` |
| [13-countdown.md](13-countdown.md) | The Countdown card (0.10, #340): four states, the last ten seconds, the zero burst, Host controls, phone and desktop, reduced motion; § 04-motion addition; ref `reference/Countdown.dc.html` |
| [14-share-image-redesign.md](14-share-image-redesign.md) | The Share image redesign 1b „Anzeigetafel“ (#357): layout trees for 1200 × 630 and 1080 × 1080, sizes, fonts, hex colours, Winner and Tie states, overflow rules, Satori check; replaces 05-assets § Share image and 12 § ShareImage (tie); ref `reference/ShareImage.dc.html` |
| [15-header-eventseite.md](15-header-eventseite.md) | The header on the Event page with the HubNav from md up (#428, for #426): „Events“ current with the Event name and PhasePill `sm` as a line under it, HubNav tab padding at 768–1023, phones unchanged; adds to 02-components (AppHeader, HubNav, PhasePill); ref `reference/Header auf der Eventseite.dc.html` |
| [16-compibert-gluecksrad.md](16-compibert-gluecksrad.md) | Compibert at the Lucky Wheel, option 1b „Hinterm Rad“ (#525, for #526): the `LuckyWheelMascot` beside the wheel from md up and on a phone, enter and leave, his states over a spin, reduced motion; additions to 02-components and 04-motion; ref `reference/Compibert am Glücksrad.dc.html` and the frame `reference/WheelStage.dc.html` |
| [17-rundgang.md](17-rundgang.md) | The Rundgang on the Event page, option B „Bewegt“ (#645, for #460 and #648): EventTour, TourSpotlight, TourBubble, TourFace, the placement rules per width, the step change, reduced motion; additions to 02-components and 04-motion; ref `reference/Rundgang.dc.html`, the frame and placement logic `reference/RundgangStage.dc.html` and the face `reference/RundgangFace.dc.html` |
| [18-notizen.md](18-notizen.md) | The Notizen editor and formatted notes (#720, for #454, #729, #464): NoteEditor, NoteToolbar, NoteLinkControl, NoteCounter, NoteContent, NoteBlock, the changes to GameCard, RoundCard, GameDialog and the library page, Event notes above Game notes, the finished-Event state; additions to 02-components and 04-motion; storage per ADR 0019, not the note's HTML; ref `reference/Notizen.dc.html` with `NotizEditor`, `NotizText` + `notizen.js`, `NotizBlock`, `NotizScreen` |
| [21-spieleabend.md](21-spieleabend.md) | Release 0.25 „Spieleabend“ (#1030, for #1029): the Emote's flight (EmoteSky, FlyingEmote, EmoteCorner), the Emote buttons on the Clip, the volume panel (SoundPanel, VolumeSlider) and the sliders in Profil, the Countdown card with a title and the field „Titel“, the read-only wheel on the finished page (FinishedWheel) and the finished dock; additions to 02-components and 04-motion; new token `--cp-z-emote`; ref `reference/Spieleabend.dc.html` with `SpFlyer`, `SpClip`, `SpVolume`, `SpCountdown`, `SpWheel` |
| [22-breadcrumbs.md](22-breadcrumbs.md) | Release 0.26 „Feinschliff“ (#1038, for #1037): the breadcrumb (PageBreadcrumb) on a game's page, its form, „Neues Spiel“ and an Event's settings, the trail from md and the back link below it, truncation, states, the page heads without kicker; ref `reference/Breadcrumbs.dc.html` with `BreadcrumbTrail` |
| [23-alle-gegen-alle.md](23-alle-gegen-alle.md) | Release 0.29 „Free-for-all“ (#1054, for #1053): the Format „Alle gegen alle“, in which every Player is their own Party: the Game board (SeatZone, Seat, StandsZone, MoveToMenu), the Party's row (PartyRow), Result entry, Veto, Award ceremony, Share image and the setup's Format step; where the app differs from the export is said near the top; ref `reference/Alle gegen alle.dc.html` |
| [25-pick-und-ban.md](25-pick-und-ban.md) | Release 0.31 „Pick & Ban“ (#1067, for #1066): the Selection mode in which all Parties ban and pick at once, in turns the Host starts: PickBanBoard (calm, turn, reveal, draw, „Letztes Spiel“), PickBanTile, WaitingPicks, the Host dock, the setup with „Zeit pro Zug“ and „Veto-Zeit“, Activity feed entries; replaces screen 13 and what 02-components says about Pick & Ban; where the app differs from the export is said near the top; ref `reference/Pick und Ban.dc.html` |
| [26-ergebnis-bild-dunkel.md](26-ergebnis-bild-dunkel.md) | Release 0.32 „Nach dem Finish“ (#1074, for #1073): the Share image in Dunkel: the dark palette for both shapes, the edge rule (Linie and Fuge), Team colours unchanged, the „Darstellung“ choice in the share dialog and its copy keys; adds to 14-share-image-redesign and replaces its „Always light“; ref `reference/Ergebnis-Bild Dunkel.dc.html` with `ErgebnisBildFrame` |
| [27-rundgang-2.md](27-rundgang-2.md) | Release 0.36 „Rundgang 2“ (#1096, for #1095): the Rundgang's second chapter, a demo Round with made-up data: DemoOfferCard, the `demo` variant of AppHeader, the changes to EventTour, TourSpotlight and TourBubble (the steps in which the User takes a Seat and holds the Veto), the demo cast, placement per width, reduced motion and copy keys; additions to 02-components and 04-motion, everything else as in 17-rundgang; ref `reference/Rundgang 2.dc.html` and the frame and placement logic `reference/Rundgang2Stage.dc.html` |
| [28-gedrucktes-dunkel.md](28-gedrucktes-dunkel.md) | Release 0.37 (#1136, #1139): the new dark look (neutral near-black paper, cream dot grid, ink edges and shadows, one orange shadow), the two outlines Edge and Line, the shadows `now` and `float`, and Gabarito as the UI font; supersedes the Dark column and the UI font of 01-tokens and the dark values of 26 |
| [29-memphis-formen.md](29-memphis-formen.md) | Release 0.37 (#1138, #1112): the flat Memphis shapes in the margins (ring, zigzag, hat, dots), the lively set on the Event page and the calm one on every other page, their place, drift, moments and reduced motion; the coin's and the replay's grounds in Dunkel; supersedes 19 |
| [30-eigene-icons.md](30-eigene-icons.md) | Release 0.37 (#1135): the own icons of the nav, the tab bar, the Host dock and the main buttons, how one is built, its colours on paper, on a colour, off and as the current tab, and the stroke every Lucide icon has now; supersedes 02 § AppIcon and the Lucide line of 07 |
| [31-turnierbaum-und-liga.md](31-turnierbaum-und-liga.md) | Release 0.39 (#693) and 0.40 (#694): the rules of the Tournament bracket and the League, and the bracket's screens as built: Byes, seeding, Walkovers, Selection modes, Vetoes, Corrections, Standings and the end; ref `reference/App Post-1.0.dc.html` `?s=bracket`, `?s=league` |
| `reference/` | The HTML design files, tokens, assets and earlier docs (handoff.md, compibert-handoff.md, Spec Changes.md) |
| `brief/00-product-brief.md` | The product brief (single source of truth for scope) |

Exploration pages kept only for history (not build targets): `COMPIES Stilrichtungen`, `Motion Lab`, `Lobby`, `Lobby2`, `MobileLobby`, `Wheel`, `StyleTile`, `MascotCard`, `Compibert` (Phase 2 placeholder), `Compibert Directions`, `DS Typography Options`, `Share Image Options`, `Battle Replay Options`, `Game Options` (except coin take 1i).

## Ground rules (short)

1. Tokens only. Missing value → add a token.
2. Colour is never alone: teams = colour + symbol + pattern; states = colour + icon/line style.
3. Team colours are identity only, never UI state.
4. Ink lines (2.5–3 px) + hard offset shadows on interactive surfaces. Press = move into the shadow.
5. One primary (yellow) action per view. Destructive and irreversible actions are **held 1 s** (HoldToConfirmButton).
6. Live numbers use `CpNum` (fixed digit slots), plus a hidden full value for screen readers.
7. Every animation has a reduced-motion twin. Physical things may overshoot; UI never does.
8. Disabled = `aria-disabled` + visible reason. Never a dead grey button.
9. Hit targets ≥ 44 px. Focus ring 3 px `focus` colour, 3 px offset.
10. Server-timed moments animate toward a server timestamp, never from the click.

## Length limits

Design and test every place that shows a name at its limit. Lengths count characters as a User sees them: an emoji is one.

- **Game name:** 1 to 60 (`GAME_NAME_MAX`, `shared/game.ts`).
- **Event name:** 1 to 60 (`EVENT_NAME_MAX`, `shared/event.ts`).

A name may be 60 wide letters without a space, so it is cut with „…“ and shown in full in the tooltip, or it wraps anywhere; it never widens its box.
