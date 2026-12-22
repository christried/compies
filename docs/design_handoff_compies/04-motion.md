# 04 Motion

GSAP 3 is the only animation engine (CSS transitions only for hover/press/focus). Register once:

```ts
gsap.registerPlugin(Flip, CustomEase)
gsap.defaults({ overwrite: 'auto' })
export const EASE = {
  snap: CustomEase.create('snap', '.2,0,0,1'),   out: CustomEase.create('out', '.16,1,.3,1'),
  in: CustomEase.create('in', '.7,0,.84,0'),     io: CustomEase.create('io', '.65,0,.35,1'),
  pop: CustomEase.create('pop', '.34,1.56,.64,1'), spring: CustomEase.create('spring', '.5,1.8,.4,.8'),
}
export const reduced = () => getComputedStyle(document.documentElement).getPropertyValue('--cp-motion').trim() === 'reduced'
```

Reduced motion is the device's (#680, GLOSSARY: Reduced motion): the cookie `compies-motion` holds `reduced` only while the switch of „Weniger Bewegung“ on the Profil page is on (the server alone writes it); `app/plugins/motion.ts` puts `<html data-motion="reduced">` from it, signed in or out, and the tokens read it as `--cp-motion`; script reads it through `useReducedMotion` (`app/composables/shell/useReducedMotion.ts`), which shows a choice at once, before the save.

Use `gsap.matchMedia()` with a custom condition fed by `reduced()` (re-evaluate when the in-app toggle changes) so every timeline below has its reduced twin in the same place.

Rules: physical moments may overshoot (`pop`, `spring`, `back.out`); UI (toasts, sheets, badges, banners) never does. Max one full-body Compibert animating at a time. Pause timelines of off-screen elements (IntersectionObserver, rootMargin 120 px).

---

## Synchronised moments

Wheel stop, clip start, coin flip, veto countdown, veto reveal, Pick & Ban turn changes and the ceremony start run on **all devices at the same moment**, based on server timestamps. Animations must be able to run **toward a fixed target time**, not only from a click.

### 1. Clock sync
```ts
// composables/event/useServerClock.ts
let offset = 0                       // serverTime − Date.now()
async function sync() {
  const samples = []
  for (let i = 0; i < 5; i++) {
    const t0 = performance.now(), wall0 = Date.now()
    const { serverTime } = await room.request('ping')        // → clock.pong
    const rtt = performance.now() - t0
    samples.push({ rtt, offset: serverTime + rtt / 2 - (wall0 + rtt) })
  }
  samples.sort((a, b) => a.rtt - b.rtt)
  offset = median(samples.slice(0, 3).map(s => s.offset))  // lowest-RTT three
}
export const serverNow = () => Date.now() + offset
```
Sync on connect, every 30 s, on `visibilitychange → visible` and after reconnect. Target spread between clients ≤ 50 ms.

### 2. Play a timeline toward a target time
```ts
// startAt = server ms when the timeline's time 0 happens (endAt = startAt + tl.duration()*1000)
export function playAt(tl: gsap.core.Timeline, startAt: number) {
  const lead = (startAt - serverNow()) / 1000
  if (lead > 0) { tl.pause(0); gsap.delayedCall(lead, () => tl.play(0)) }   // early: wait
  else if (-lead < tl.duration()) tl.play(-lead)                             // late: seek in
  else tl.progress(1).pause()                                                // very late: end frame
}
```
- Build the timeline **deterministically from server data** (result, offsets, durations). No random values on the client for synced moments; the server sends a `seed` or the final values.
- **Never trust local ticks for the end.** After `playAt`, schedule a correction at `endAt`: `tl.progress(1)`. If the tab was hidden (rAF throttled), on `visible` call `playAt` again with the same `startAt` (it seeks).
- **Countdowns** render `ceil((endsAt − serverNow()) / 1000)` every frame; never decrement a counter.
- **Sound** for synced moments is scheduled with Web Audio: `source.start(ctx.currentTime + (cueAt − serverNow()) / 1000)`. Skip cues whose time has passed by > 150 ms.
- **Clip:** YouTube IFrame API. At `clip.startAt`: `loadVideoById({ videoId, startSeconds: start + max(0, elapsed) })`. Late joiners seek. If drift > 1 s after 3 s of playback, `seekTo` once.
- **Reduced motion** keeps the same start/end times; only the in-between changes (see each animation).

---

## Animations

Each entry: trigger · targets · timeline · reduced twin. Durations in seconds.

### Boot „Reinsprinten“ (3b) [1.0]
- Trigger: app start, first visit per 24 h. Any tap/key → `tl.progress(1)`.
- Targets: `.cb-wrap` (full body), `.letter` ×7 („COMPIES“), `.speedline` ×n, `.dust` ×4.
- Timeline (T = 0.9):
  - 0: Compibert → `run`; speedlines `opacity 0→1, scaleX .4→1`, 0.2, stagger 0.05; wrap `x −620 → 0`, T, `none`.
  - each letter at the moment Compibert passes it: `y 46→0, opacity 0→1, scaleY .3→1` (origin bottom), 0.45, `back.out(3)`.
  - T−0.05: speedlines out 0.15. T: → `idle`; skid `x 0→16` 0.16 `power2.out`, then `x→0` 0.3 `back.out(3)`; dust `opacity 1→0, scale .3→1.7, x −18−i·16, y −4−i·5`, 0.65, stagger 0.04.
  - T+0.5: → `wave`; T+2.8: → `idle`. Labels: `run`, `skid`, `wave`.
- Reduced: logo + Compibert fade in 0.2.
- **Deviation (0.23, #674):** the numbers above are built as `bootTimeline` (`app/utils/shell/boot-motion.ts`) with these differences. The run-in starts only if GSAP and the rig are ready 400 ms after the mount (`Promise.race`, no retry): a slow phone gets the still frame, which fades away over `--cp-dur-base`, and the run never plays even if the rig becomes ready later. The splash does not wait for `T+2.8`: the layer fades out (`opacity 1→0`, `--cp-dur-base`, `none`) from `T+0.5+0.3` = 1.7 s, so it ends at about 1.92 s with Compibert still in `wave`; the label `fade` is new. The wrap's start is `x −D` with `D = max(620, wrapper's left + width)` in px, so he always starts outside the viewport (620 only fits a 160 px figure on a phone). A letter springs when his snout (at 0.9 of his width) passes its centre, clamped to `0…T` (the upper clamp is new: he stands at the word's right end, the Lab's word lay left of him). Four puffs, as this entry says; the Lab has three, the fourth continues the series. The word stands above him and he at its right end, not on its row. Reduced (the device's setting or `compies-motion`): no GSAP and no rig work; the still frame (the whole layer, not only logo and Compibert) fades in 0.2, holds about 0.6 s counted from the mount, then fades away over `--cp-dur-base`. No sound: `boot-steps` and `boot-skid` stay unbuilt (05-assets).

### Avatar drag, drop, bounce-back [1.0]
- Lift (pointerdown + 0/300 ms long-press on touch): avatar `scale 1→1.08`, shadow → `shadow-lift`, 0.14 `EASE.out`; sound `drag-pick`.
- Drop accepted (`member.moved` for me or others): Flip from old to new slot, 0.36 `EASE.pop`; landing `scale .6→1.12→1` 0.34; `drag-snap`.
- Drop rejected (`member.moveRejected`): `x/y → origin`, 0.6 `EASE.spring`; toast „X war schneller“; `drag-reject`.
- Others moving: same Flip, no sound.
- Reduced: no lift scale; position changes with a 0.14 fade.
- **Deviation (0.17, #742):** the sounds. `drag-pick` at the pick-up of the User's own drag: a mouse after 4 px (`DRAG_DISTANCE`), a finger when the long press arms (300 ms, `LONG_PRESS_MS`), so not at pointerdown. `drag-snap` when the server takes the User's own move (a drop, or the menu's pick), `drag-reject` when it refuses it and on a release over no place, Escape, a cancelled pointer or a drop on the own place. The "for me or others" of the drop line above is the User's own moves only: another Member's move is silent, as the line "Others moving" says. A Host's move of somebody else is the Host's own act. `drag-over` and `drag-longpress` are not built. Under reduced motion the three play. Source: `GameBoard.vue` (`requestMove`, `release`, `pickedUp`), `app/composables/board/useBoardDrag.ts`.

### Emote rise [1.0]
- Trigger: `emote.sent`. Target: sticker above sender avatar.
- `0→.15`: `y 10→−6, scale .4→1.15, opacity 0→1` (pop); `.15→.8`: `y −6→−44`, `scale 1`; `.8→1.4`: `y −64, opacity 0`. Total 1.4. Sender's own: plus Compibert reaction (clap/laugh/angry/roar) if in view.
- Reduced: pop in place (`scale .8→1`, 0.2), hold 0.8, fade 0.3.
- **Deviation (0.18, #668):** the keyframes as built (`emoteRise`, `app/utils/common/motion.ts`): the times above are seconds, so the offsets are their fractions of 1.4 s (0, 0.15/1.4, 0.8/1.4, 1). The pop runs on `--cp-ease-pop`, the climb and the fade on `--cp-ease-out` (04-motion names no curve for them). No Compibert reaction (#673). Reduced motion totals 1.3 s and moves nothing: the picture stays on the avatar's top edge.

### UI enters (sheet, modal, toast, banner) [MVP]
- Sheet: `x 100%→0` (bottom: `y`), 0.36 `EASE.out`; out 0.22 `EASE.in`; overlay `opacity` 0.14.
- Modal: `scale .96→1, opacity 0→1`, 0.22 `EASE.out`.
- Toast: `y 20→0, opacity`, 0.22; out 0.14.
- Reduced: opacity only, 0.14.
- **Deviation (0.12, #425, #439):** the Team name in the TeamNameBuilder (02-components § TeamNameBuilder) folds and unfolds with the field in `dur-fast` on `ease-out` (opacity); a new or changed word pops in `dur-slow` on `ease-pop`. Reduced: no motion.
- **Deviation (0.23, #931):** the Theme reveal. A new Appearance (Hell, Dunkel, System) spreads as a circle from the centre of the tapped option over the old picture, `dur-slower` on `ease-io` (a View Transition, `app/utils/shell/theme-reveal.ts`). Under Reduced motion, without View Transitions or with no tapped option (the switch back after a failed save) the colours cross-fade in `dur-fast` on `ease-out`. Nothing moves when the look shown does not change (System on a device that already shows that look), nor for a device's own switch under System or another device's change. The circle's edge is note 20's „Kartenkante“ (#933). No sound.

### Hold to confirm [MVP]
- Fill `scaleX 0→1` (origin left), 1.0 `none`. Release early: `scaleX → 0`, 0.2 `power2.out`. Confirm: button `scale 1→.96→1`, 0.18; icon swap.
- Reduced: identical fill (it is information), no scale.

### Poll [MVP]
- New vote (own or others): bar segments `width` tween 0.36 `EASE.out`; matrix cell `scale .6→1` 0.22 `EASE.pop`.
- Best slot changes: chip `scale 0→1` 0.3 `EASE.pop` on the new card; old chip fades 0.14. Card border colour 0.22.
- Date confirmed: DateSetCard calendar tile `y −20→0, rotation −4→0`, 0.45 `back.out(2)`; text fades in 0.22 after 0.15.
- Reduced: instant values; tile fades.

### Lucky Wheel [1.0]
Server sends `{startAt, durationMs (3–10 s host setting; reduced clients still use the same stopAt), resultIndex, offset ∈ (−0.3, 0.3)}`.
- Final angle: `slice = 360 / n`; `target = −((resultIndex + 0.5 + offset) · slice)`; `final = target + 360 · ceil((current + 1800 − target) / 360)`.
- **Idle:** bulbs alternate (`i % 2`) every 0.6 s.
- **Spin timeline** (labels `spin`, `brake`, `stop`, `reveal`, `remove`):
  - `spin` @0: wheel `rotation current → final`, duration = durationMs/1000, ease `cubic-bezier(.15,.75,.25,1.035)` (`CustomEase 'wheel'`); bulbs chase (every 4th lit, step 0.08). Compibert (the bust behind the wheel, Deviation (0.13.2, #526)) comes in along the radius 0.45 `back.out(1.8)` → `excited`. Sound `wheel-windup` at 0.
  - per pin crossing (computed from the rotation in `onUpdate`): flapper `rotation −30→0`, 0.13 `EASE.snap`; `wheel-tick` (rate-limited by speed).
  - `brake` @60 % of duration: Compibert → `suspense`; `cb-gulp`.
  - `stop` @duration: all bulbs flash (on/off ×3, 0.12); winner slice outline 3 px + label `scaleY 0→1.25→1` 0.42 `EASE.pop`; Compibert → `cheer` (1.6 s); `wheel-stop`.
  - `card` @stop + 1.5 (0.18.1, #959): the result card `scale .6→1.08→1, opacity` 0.42, at the Clip's start, once every device shows the drawn game's name.
  - `reveal` (hidden mode) @stop + 0.5: slice label scrambles (random letters, 6 frames × 0.05) then real label `scaleY 0→1`; `wheel-morph`.
  - `remove` @stop + 2.2 (hidden: +2.8): drawn slice `scale 1→0` toward centre 0.3; remaining slices redistribute (tween each slice's start/end angle) 0.6 `EASE.io`; `wheel-slice-out`. Compibert leaves the way he came, 0.4 `power2.in`.
- **Put back / refill:** slices redistribute 0.6 `EASE.io`, new slice `scale 0→1` 0.3 pop.
- **Reduced:** spin = calm 1.2 s `EASE.snap` placed so it **ends at the same stopAt** (start at stopAt − 1.2 s); no bulbs chase, no flapper; reveal = crossfade 0.2; remove = fade 0.2 then redistribute instantly.
- **Deviation (0.13):** `durationMs` is no Host setting: the server draws it evenly between 6 and 10 s for each spin, and the wheel makes more turns the longer it spins (5 at 6 s up to 8 at 10 s), not a fixed 1800°. Compibert's part is Deviation (0.13.2, #526) below; the wheel's five cues come with 0.13.3, scheduled ahead on the audio clock from the spin's data, so a hidden tab plays them too where the browser lets it.
- **Deviation (0.13.2, #522):** the wheel turns counter-clockwise, so the flapper kicks the other way (+30° to 0, SVG sense); a pin that comes while the kick still falls holds the flapper up; a pin crossed back at the end of the overshoot kicks too. The crossings are worked out ahead from the spin's instants (`app/utils/rounds/wheel-pins.ts`), not in an `onUpdate`.
- **Deviation (0.13.2, #521):** the bulbs light all 24 steadily under reduced motion (the Reduced line says only "no bulbs chase"). The stop's flash is lit 0.12 s and dark 0.12 s, three times, 0.72 s in all (one constant, `FLASH_TOTAL_MS`). At rest the blink is 0.6 s per phase (`i % 2`) on the server's clock, not the reference's 0.72 s.
- **Deviation (0.13.2, #523):** the two pops are functions of the server time since their moment, not CSS animations: the drawn label (`scaleY 0→1.25→1`) from the stop, and the result card (`scale .6→1.08→1` with its opacity) from the Clip's start, 1.5 s after the stop (0.18.1, #959). Each runs once over 0.42 s on one `EASE.pop` across three keyframes at the eased progress 0, 0.5 and 1, as the reference's Web Animation does, so the peak comes about 54 ms after its moment and the value dips a little under 1 in the overshoot. Once the run is over the card carries no style. Reduced: both crossfade over 0.2 s.
- **Deviation (0.13.2, #523, #527; ended in 0.18.1, #959):** a Member's result card had no pop: the Member's Event read carries the drawn game only from the stop on, so the card arrived after the 0.42 s pop had run out. Since the card comes at the Clip's start, 1.5 s after the stop, the read with the game is there before it, and a Member sees the card's pop as the Host does. The drawn slice's label pops for everyone at the stop.
- **Deviation (0.13.2, #524):** put back and refill run on the page's own clock from the moment the new data arrives (`performance.now()`), not on server time: they answer a change of data, not a moment the server sets. Never during a spin or its removal (a change that arrives then shows at once after the removal), and a page opened after the change and a tab out of view see no replay. A Member under a Hidden wheel has only the count, so the slices are keyed by slot and named from the copy's placeholder list (`wheel.placeholders`, in its order, one per slice; `???` only past its end, #949): a change of the count plays as a slot added or dropped at the end, and no name of the pool reaches the plan. Slices that stay move 0.6 s on `EASE.io`; a new slice grows over 0.3 s on `EASE.pop` about its slot's centre and may overshoot its neighbours by a tenth; reduced: the new layout fades in over 0.2 s.
- **Uncover (0.18.1, #957):** when the Host uncovers a Hidden wheel, every slice plays the stop's `reveal` at once: its placeholder name scrambles into its real name, 6 frames × 0.05 s (0.3 s, `SCRAMBLE_MS`, `SCRAMBLE_FRAME_MS` in `app/utils/rounds/wheel.ts`), the letters stepping linearly with the progress and no ease (`morphStage`, `morphLength`), each slice with letters of its own (`LuckyWheel.vue` `morphed`, seeded per slice). No slice moves and no refill plays: the names take the placeholders' places slot for slot. Like the refill it runs on the page's own clock from the moment the read with the names arrives (`uncoverStage`, `performance.now()`), not on server time, never during a spin; a tab out of view shows the names on return, with no replay. No sound. Reduced: each real name fades in over 0.2 s (`CROSSFADE_MS`, opacity linear 0→1).
- **Deviation (0.13.2, #526):** Compibert at the wheel is the bust behind the disc (hand-off 16, option 1b "Hinterm Rad"), not the full figure rising: in along the radius `x −130→0, y 100→0` (sm: `x −100, y 80`), 0.45 `back.out(1.8)` with the opacity over the first 0.14; out the way he came, 0.4 `power2.in`, with the drawn slice (@stop + 2.2 s, Hidden +2.8 s). `excited` from the spin's start, `suspense` at 0.6·D, `cheer` at the stop for 1.6 s (under a Hidden wheel at stop + 0.5 s, reduced motion too), then `idle`. He is told the spin's two instants `{spinStartAt, stopAt}`, `hidden`, `reduced` and the width, never `{startAt, durationMs, hidden}`; his state is a function of the server time (`app/utils/rounds/wheel-mascot.ts`) and his travel is one paused GSAP timeline that the wheel's clock moves. Reduced: opacity only, 0.22 s. The reference's eye-follow is not built.
- **Deviation (0.13.2, #584):** reduced motion's spin carries one turn where the full spin carries 5 to 8: the calm 1.2 s `EASE.snap` run ends at the same stop and sweeps 360 to 720 degrees (one turn plus the way to the drawn slice; peak 3.4 to 6.7 turns a second), not up to 8 turns (peak up to 30 turns a second).
- **Deviation (0.13.3, #530, #536):** `wheel-tick` is capped in time, not „rate-limited by speed“: of the pin crossings the sound keeps the first and each one at least `TICK_MIN_GAP_MS` = 40 ms after the last kept (at most 25 ticks a second; the sample is 28 ms), and the flapper still kicks at every crossing. The operator kept the 40 ms by ear in the listening session (#535, 2026-11-15).
- **Deviation (0.17, #671):** Compibert's voice, at his own beats (`mascotMoments`, `app/utils/rounds/wheel-mascot.ts`): `cb-hype` at the spin's start (`spinStartAt`), `cb-gulp` at `brakeAt` (`spinStartAt` + 3/5 of the spin, the same instant as the brake at 60 % of `D` above), `cb-yay` at `cheerAt` (`stopAt`; under a Hidden wheel `stopAt` + `REVEAL_AFTER_MS`, 500 ms, for every viewer). The three are the wheel's group's files. Reduced motion: `cb-yay` alone, at the cheer. Source: `wheelVoicePlan`, `app/utils/sound/sound-cues.ts`.

### Clip overlay [1.0]
- Open at `clip.startAt`: `scale .96→1, opacity`, 0.36 `EASE.out`. Auto-close at startAt + 30 s: 0.22 `EASE.in` + `veto-clip-close`.
- Reduced: fade.
- **Deviation (0.14, #621):** the Clip's backdrop (#587) fades in with the Clip over 0.36 `EASE.out` (opacity only, no scale: a full-viewport layer scaled to .96 would show a strip of page at its edge) and out over 0.22 `EASE.in`. Reduced: `cp-fade-in` in `dur-fast`, the fade the Clip already uses. It has no instant of its own: it starts with the read that carries the Clip, ends with the Clip's ticker, ends with the next read after a skip, and goes at once on „Für mich schließen“. On a hard load there is no fade: it is in the server's HTML (#699).

### Veto window [1.0]
Times from `round.determined`: `determinedAt`, `vetoEndsAt = determinedAt + 60 s`.
- Open @determinedAt: bar `y 100%→0` 0.36 `EASE.out`; `veto-open`.
- Timer: render from `vetoEndsAt − serverNow()`. Last 10 s: each second `scale 1.12→1` 0.26 `EASE.snap`; `veto-clock` (faster from 5 s).
- Own party vetoed (`veto.cast`): seal stamp `scale 2→1, rotation −8`, 0.3 `back.out(2.4)`; button → locked; `veto-seal`.
- From vetoEndsAt − 1.2: `veto-drumroll`.
- **Reveal** @vetoEndsAt (`veto.revealed`): per party tile `rotationY 90→0` (perspective 600), 0.42 `EASE.out`, stagger 0.08; stamps „VETO“ `scale 2.2→.9→1, rotation −8`, 0.52, delay 0.3; `veto-reveal`; if any veto: Compibert `angry`, feed entry; outcome `respin` → wheel removes the game, host can spin again.
- Reduced: tiles and stamps appear with 0.2 fade at the same time; timer pulse off.
- **Deviation (0.13):** `vetoEndsAt` is `determinedAt` plus the game's clip length plus 30 s (30 s without a Clip), and a skipped Clip moves it to 30 s after the skip if that is sooner. The Clip overlay closes at the Clip's own end, not at 30 s. No Compibert `angry` at the reveal.
- **Deviation (0.13.3, #532):** the stamps of the reveal (one `veto-seal` per revealed Veto, 80 ms apart) and a set game's `veto-open` play when the read that carries them arrives, not at an instant planned ahead: a set game's window opens at its commit and a Party's Vetoes are revealed only to the read after the window's end, so no time is known before. A page opened after the moment (a reload, a late join) plays none, and one that arrives more than 2 s late plays no opening and no stamp (`vetoArrivalCues`, `app/utils/sound/sound-cues.ts`). The own Party's `veto-seal` has no such limit: it plays when the read that holds its cast arrives.
- **Deviation (0.13.3, #532):** under reduced motion the `veto-drumroll` is left out and the `veto-reveal` at the window's end is the one hit (`compibert-sound.md`: „loops become single hits“); whether that hit wants a shorter sample of its own is for the listening session (#535).

### Coin flip „Zeitlupe“ (Pick & Ban) [1.0]
- Server: `{startAt, durationMs: 3600, result}`. Coin = 13 stacked edge discs + 2 faces (CSS 3D, `preserve-3d`), camera wrapper, ground shadow. Final face: `rotateX = (result === 'tail' ? −90 : 90) + 1440`, `rotateZ = tail ? 0 : 180`.
- Keyframes over 3.6 s (progress → value):
  - camera: 0 `(0, 8°, 0)` → .18 `(40, 18°, 0)` → .62 `(60, 22°, 360° orbit)` `EASE.io` → .72 hold → 1 `(150, 90° top view, 360)` `EASE.out`.
  - position y: 0 stand → .18 −130 (`cubic-bezier(.2,0,.4,1)`) → .62 −150 (near-freeze at apex) → .74 ground (`cubic-bezier(.6,0,1,.5)`) → .79 ground −16 → .84 ground.
  - rotation: 0 → .18 540° → .62 700° (slow) → .74 final → 1 final, linear.
  - shadow: scale .4/.12 opacity .22 → .3/.08 in the air → 1/.35 on landing.
- Result banner `scale .4→1.1→1, rotate −4`, 0.38 `EASE.pop`. Sounds `coin-toss` 0, `coin-spin` .18, `coin-land` .74, `coin-result` 1.0.
- Reduced: coin fades out/in with the final face (0.5), banner appears.
- **Deviation (0.17, #669):** what plays. `coin-toss` at `startedAt` (the flight's start, progress 0; the commit is `COIN_LEAD_MS`, 1500 ms, before it), `coin-spin` at `startedAt` + 0.18 × 3600 ms (+648 ms), `coin-land` at `startedAt` + 0.74 × 3600 ms (+2664 ms), `coin-result` at `landsAt` (`startedAt` + 3600 ms). The four are the same for Kopf and Schwanz. Reduced motion: `coin-land` and `coin-result` at the same instants; `coin-toss` and `coin-spin` are left out. Source: `coinCuePlan`, `app/utils/sound/sound-cues.ts`; `COIN_SPIN_AT`, `COIN_LAND_AT`, `shared/coin.ts`.

### Pick & Ban [1.0]
- Turn change: banner slides `x −24→0` 0.3 `EASE.out` in the acting team's colour; `pb-turn`.
- Ban: game card stamp „GEBANNT“ `scale 2.2→1, rotation −8` 0.4 `back.out(2)`, card desaturates 0.3; team mark pops on the card; `pb-ban`.
- Pick: card Flip into the play-order strip 0.5 `EASE.out`, number chip pops; `pb-pick`.
- Reduced: state changes with 0.2 fades.

### Leaderboard [1.0]
- Trigger: `result.saved` / `result.corrected`.
- **Deviation (0.12, #425):** on the stage the Standings first rise to the top (11-event-seite § EventPage, 0.12 deviation), and the sequence below starts once the block has arrived; when it is already on top, after the same 0.5 s pause. The side panel's and the phone's Tabelle tab play it as before. Until then the stage's table shows the Standings the page saw before the Result; two Results inside the wait play as one sequence.
- Rows: Flip reorder, 0.62 `EASE.spring`, stagger 0.04 (`lb-swap`). Points: CpNum count-up 0.6 `power2.out` (`lb-count`, max 15 ticks/s). Delta pill `scale .3→1.15→1` 0.42 pop, delay 0.3. Winner stamp `scale 2→.9→1, rotation 8` 0.48, delay 0.52. Mini celebration: 18 sticker confetti from the winner row + Compibert bust `cheer` beside it (4 s); last place → `sad`. `lb-winner`.
- Reduced: rows reorder instantly with a 0.2 highlight; numbers jump; no confetti.
- **Deviation (0.17, #741):** what plays, where the Releases' specs said „No Compibert, no sound“ (#272). At the sequence's start `lb-swap` plays when some Party's rank changed. The counter's ticks (`lb-count`: one at each step of `COUNT_TICK_MS`, 1000/15 ms, at which the counter shows another number, so at most 15 a second, over the 0.6 s count; a gain of 3 gives 3 ticks) follow the one Party whose points change most, up or down (a Correction can lower them); the other counters count silently. `lb-winner` plays 520 ms after the start (`STAMP_DELAY_MS`), only where the stage block draws the stamp. Reduced motion: `lb-swap` and `lb-winner` (at once), no ticks. Source: `standingsCues`, `app/utils/sound/sound-cues.ts`; `countTicks`, `app/utils/common/count-up.ts`; `STAMP_DELAY_MS`, `app/utils/common/motion.ts`.

### Tiebreaker [1.0]
- „Gleichstand!“ slam: `scale 2→1, rotation −6`, 0.4 `back.out(2.4)`, screen shake `x ±6` ×3 0.05; `tie-alarm`; `tie-drum` loop until spin. Then the wheel as above.
- Reduced: fade in, no shake.

### Award ceremony „Pokal-Lauf“ (6b) [1.0]
Started by `ceremony.started {startAt, gag}` and played with `playAt`. Labels `banner`, `rows`, `run`, `land`, `stamp`, `members`, `dance`, `share`.
- 0: banner `y −140→0`, 0.55 `back.out(2.2)` (`cer-drop`).
- 0.6: standings rows from last to 2nd: `x 60→0, opacity`, 0.45 `power3.out`, stagger 0.45 (`cer-row`, pitch rises).
- after rows: winner card `scale .9→1, opacity` 0.4 `back.out(2)`.
- run: Compibert (full) `x −260 → stopX`, linear, trophy follows hand with bob `y ±7` every 0.15 (`boot-steps` + rattle).
- gag „trip“: → `suspense`; body `rotation 78, x +46` 0.38 `power2.in`; trophy flies to the card (x 0.75 `power1.out`, y arc up 0.45 / down 0.3, rotation 720). gag „bonk“: → `cheer`, trophy up 170 and down on Compibert's head (→ `confused`), then to the card. `cer-trip` / `cer-bonk`.
- land (+0.8): card bump `y 6` yoyo; card front→back swap 0.15; stamp „SIEGER“ `opacity, scale 2.4→1` 0.3 `back.out(2.4)` (`cer-stamp`) + confetti burst.
- members (+0.45): winner avatars `scale 0→1, y 18→0`, 0.4 `back.out(2)`, stagger 0.08 (80 px, 64 mobile; max 6 cells, then „+N“; FFA: one 120 px).
- dance: Compibert gets up (`rotation→0` 0.45 `back.out(2)`) → `laugh` then `dance` synced to the fanfare (120 bpm), `cer-fanfare` + `cer-crowd`.
- share (+1.4): share card `y 16→0, opacity` 0.35 `back.out(2)`.
- Skip / reduced: end frame (everything set), no run, no confetti; winner announced via live region.
- **Deviation (0.17, #743, #744, #745, #746):** what plays, at the instants of `ceremonyTimeline` (`shared/ceremony.ts`), counted from `startsAt`. `cer-drop` at 0. `cer-row` for each place below the Winners at 600 ms, then every 450 ms (every 200 ms from three Winners on, as chips), the last Place first, each next one a semitone higher (playback rate 2^(n/12)). `cer-run` is one 0.7 s file (`CEREMONY_RUN_MS`) for the run, in place of `boot-steps` and the rattle. The gag's sound at the end of the run: `cer-trip`, or `cer-bonk` 920 ms after it (`CEREMONY_BONK_MS`). `cer-stamp`, `cer-fanfare` and `cer-crowd` all at `stampAtMs`, 150 ms after the landing (the plate, in a Tie; `STAMP_AFTER_LAND_MS`), not at the dance. `cb-laugh` at `getUpAtMs`, 300 ms after the landing, when the rig turns to `laugh`. Reduced motion: `cer-fanfare` alone, at `startsAt`, the instant the end frame shows. A skip, a close, a new start or Ton switched off cuts everything of the plan that is pending or sounding, the fanfare and the crowd included. An animation chunk that fails to load cuts the plan too: the static end frame is silent (the operator, 2026-11-19). Source: `ceremonyCuePlan`, `app/utils/sound/sound-cues.ts`.

### Countdown [1.4]
- Its motion is specified in `13-countdown.md` § „04-motion addition“ (state changes `dur-fast` `ease-snap`, the tick and the zero burst, the entrance, reduced motion). § Motion citations of a Countdown animation resolve there.

### Aufholjagd [0.30]
- Its motion is specified in `24-aufholjagd.md` § „04-motion addition“ (the mark of a chip or a card, a ban or „Kein Ban“ that lands, a pick that lands, the „Veto“ stamp of a vetoed pick, the block's title swap, the Standings' catch-up pill, the phone's action bar rising, reduced motion), and what 0.30 built differently in its „Deviations“ (§ Screens). § Motion citations of a catch-up animation resolve there; the helpers are `app/utils/rounds/catchup-motion.ts`, the bar's rise `animate-bar-in`.

### Confetti [1.0]
- Sticker pieces (white rim, hard shadow) from an origin: phase 1 `x rnd(−200,200), y rnd(−200,−70), rotation rnd(−360,360)` 0.5 `power2.out`; phase 2 `y += rnd(300,460), x += rnd(−50,50), rotation += 420` rnd(1.3,2) `power1.in`; fade last 0.35. 40 pieces desktop, 20 mobile. `layer-confetti`, no pointer events.
- Reduced: none.

### Compibert moment slots (4a) [1.0]
- Rise in beside the wheel (the bust, see § Lucky Wheel, Deviation (0.13.2, #526)) / winner row: `y 180→0` 0.45 `back.out(1.8)`; leave `y 0→180` 0.4 `power2.in`. Header head-logo is always there and reacts (idle · cheer · confused).
- **Deviation (0.17, #671, #746, #747):** Compibert has a voice, wordless, at three moments: the wheel (`cb-hype`, `cb-gulp`, `cb-yay`, see § Lucky Wheel), the Award ceremony (`cb-laugh`, see § Award ceremony) and the Tour (`cb-hi` when the greeting step shows, `cb-yay` when the end step shows). No speech bubble, no text. Source: `wheelVoicePlan`, `ceremonyCuePlan`, `tourStepCue`, `app/utils/sound/sound-cues.ts`.

### Construction page [MVP]
- No motion except Compibert idle (breath, blink, eye-follow) in full motion. The tape does not scroll. Reduced: still pose.

### Battle replay (9a) [1.0 – last ticket]
See 05-assets § Battle replay storyboard; built as one GSAP timeline with labels `g0 … gN`, `end`.
- **Deviation (0.32, #684):** the numbers as built (`buildRace`, `app/utils/replay/race-timeline.ts`) are `reference/BattleReplay.dc.html`'s where they and the storyboard's table differ: the intro is 0.8 s, the lanes draw in (`scaleX 0→1`) 0.5 `power2.out`, staggered over 0.3; a game's cut-in pops in 0.2 `back.out(2.5)` and goes 0.18 `power2.in` at +1.15; the quip at +0.1; the tokens and their points move 0.5 `power2.inOut` at +0.35, staggered 0.03; the game's winner hops `y −10`, 0.12 yoyo 4 times `power1.out` at +0.4; the „+N“ chips at +0.75; the FÜHRUNG stamp at +1.0 on the first leader that was not in the front before (the one that took the lead or drew level), on the first leader when the front only shrank. The end: every Winner (a Tie crowns them all, spec #1073) scales 1.25 0.35 `back.out(3)` with its points at the right end, a crown drops on each (`y −40→0`, 0.4 `back.out(2)`, at +0.1), the others dim to 60 % in 0.35, the final line fades in at +0.3; the end holds 1.6 s. „Nächstes Spiel“ from the last game goes to the end as the race lands it. The calm variant (05-assets) also plays when the GSAP chunk fails to load. Its frames cross-fade in 0.2 s, linear: a still copy of the track fades out over the new frame (`crossfadeFrame`, `app/utils/common/motion.ts`). No sound: the `br-*` cues are not built (05-assets § Sounds, Deviation (0.17)).

---

## Compibert

Inline SVG rig (`reference/assets/compibert/compibert-{full,bust,head}.svg`), reference implementation `reference/compibert-options.js` (builder, mount, all states, eye-follow, outline filters). Source of truth for timings: `reference/Compibert Rig.dc.html`. Full developer notes: `reference/docs/compibert-handoff.md`.

### Vue API
```ts
<Compibert variant="head|bust|full|emote|tail" :size="120" state="idle" still? accessory="hardhat" | "partyhat"? />
const bus = useCompibertBus()   // emit('spin' | 'brake' | 'stop' | 'win' | 'lose' | 'join' | 'emote:clap' | 'load' | 'error' | 'ok' | 'empty' | 'award' | 'boot')
```
Components never set states directly; they emit events. Each `<Compibert>` subscribes to the bus (or gets a local `state` prop for scenes).

### Variants and crops
| Variant | viewBox | Hidden parts | Outline |
|---|---|---|---|
| full | `0 36 404 344` | none | light: hard shadow 7/8 px ink · dark: sticker (cream rim + shadow) |
| bust | `150 36 254 254` | shadow | same |
| head | `212 40 192 192` | body, limbs, tail, neck, shadow | none |
| emote | `184 4 250 250` (sticker: `158 −10 296 296`) | as head + clap mitts | none |
Below 40 px: no filter. Below 24 px: no blink, no fx.

### Parts (IDs and pivots)

Every part is a `<g>` with `id="compibert-<part>"`, class of the same name and `data-pivot="x y"` in SVG user units (viewBox of the full rig `0 36 404 344`). Mount: `gsap.set(el, { svgOrigin: el.dataset.pivot })` for every `[data-pivot]`. Prefix ids per instance (clipPath/filter).

| Part id | What it does |
|---|---|
| `compibert-root` | Whole figure: jumps, squash and stretch from the feet |
| `compibert-shadow` | Ground shadow, shrinks when he leaves the ground |
| `compibert-tail-1` | Tail base, sways ±4° |
| `compibert-tail-2` | Mid tail, ±7°, .22 s later |
| `compibert-tail-3` | Tail tip, ±11°, .44 s later |
| `compibert-leg-right` | Far thigh, rotates at the hip |
| `compibert-shin-right` | Far shin and foot, rotates at the knee |
| `compibert-torso` | Upper body lean: sad, angry, dance |
| `compibert-arm-right` | Far arm at the shoulder, negative = up |
| `compibert-neck` | Cursor head turn ±6° |
| `compibert-head` | Nods, tilts, shakes, laughs back |
| `compibert-eye-left`, `-right` | Eye group: eyeball, pupil, lid, happy arc |
| `compibert-jaw` | Holds the mouth shapes |
| `compibert-brow-left`, `-right` | Rotates around its centre: angry, sad, curious |
| `compibert-body` | Breathing scale from the belly bottom |
| `compibert-arm-left` | Near arm: waves, pumps, taps the chin |
| `compibert-leg-left` | Near thigh at the hip |
| `compibert-shin-left` | Near shin and foot at the knee |
| `compibert-pupil-left`, `-right` | translate only, clipped by the eye; cursor follow |
| `compibert-lid-left`, `-right` | translate only: `y = −(2·ry + 10)·(1 − closed)`, ry = 24 |
| `compibert-mouth-*` | smile, grin, frown, flat, wobble, o, roar; crossfade 0.1 s |
| `compibert-fx-*` | z ×3, tear, anger, sweat, question, dots ×3; hidden at rest |
| `compibert-hat` **[MVP, new]** | hard hat accessory, child of `compibert-head` (moves with it). Art: `assets/baustelle/bauhelm.svg`, placed with `transform="translate(229 22) scale(.92) rotate(-5 80 66)"` in rig units. Shown only when `accessory="hardhat"`. |
| `compibert-hat` (party hat, #38) | party hat accessory, the same slot as the hard hat (one accessory at a time), child of `compibert-head`. Art: `assets/compibert/partyhut.svg`, placed with `transform="translate(284 38) scale(.56) rotate(10 40 86)"` in rig units, the art in an inner `compibert-hat-art` group. Shown only when `accessory="partyhat"`, on the Event page's header head only (05-assets). |

Hierarchy (outer → inner): root › torso › neck › head › (eye-left, brow-left, jaw, fx, hat). Legs, shins, arms, tail-1…3, body, shadow hang off root/torso as in `compibert-full.svg`. The face is drawn in three quarters (0.41, #1159): `-left` is the near eye, brow, pupil and lid, `-right` the far one („left“ = screen-left/near side), and both sides move.

**Party hat entrance** (#38): `.compibert-hat-art` in a translate sandwich (`translate(40 86)` around it, `translate(-40 -86)` inside), so its origin is the hat base (hat units `40 86`, the design's `svgOrigin`). Scale 0 → 1 and rotation −12° → 0 from there, `--cp-dur-base` (0.22 s), `--cp-ease-pop`, overshoot allowed (a physical object). It plays only when the hat appears while the page is open (the flag flips false → true); none on load, hydration or a route change, none under reduced motion (the hat is set at once). Built with the Web Animations API in `motion.ts` (`hatPop`), not GSAP: the head crop is a still v-html string (ADR 0015).

### State table (event → state)

| Situation | State | Layer | Then |
|---|---|---|---|
| App-Start, nichts los | `idle` | Basis | bleibt |
| Anmeldung, neue Person in der Lobby | `wave` | Reaktion 1, 2.2 s | Basis |
| 20 s keine Eingabe | `look` | Basis | idle bei Eingabe |
| Lobby leer | `sleep` | Basis | wave, sobald jemand kommt |
| Rad dreht | `excited` | Basis | suspense beim Bremsen |
| Rad bremst (letzte 40 %) | `suspense` | Basis | cheer beim Stopp |
| Rad stoppt, Ergebnis | `cheer` | Reaktion 3, 1.6 s | idle |
| Sieg (Spiel oder Event) | `cheer` | Reaktion 3, 4 s | Basis |
| Emote Tränen vor Lachen | `laugh` | Reaktion 2, 2.4 s | Basis |
| Emote Wütend, Veto aufgedeckt | `angry` | Reaktion 2, 2.6 s | Basis |
| Letzter Platz, Niederlage | `sad` | Reaktion 3, 4 s | Basis |
| Siegerehrung | `dance` | Basis | idle am Ende |
| Laden > 400 ms | `think` | Basis | vorherige Basis |
| Verbindung wird wiederhergestellt (2 s) oder verloren | `confused` | Basis, Prio 4 | wave, dann idle |
| App-Start, erster Besuch in 24 h | `run` | Boot, 0.9 s | wave, dann idle |
| Emote Klatschen (eigenes) | `clap` | Reaktion 2, 2 s | Basis |
| Emote Brüllen (eigenes) | `roar` | Reaktion 2, 2.4 s | Basis |
| Siegerehrung: Pokal-Lauf | `run → suspense` | Szene | laugh, dann dance |

### App events the bus accepts

| Event id | Meaning | State | Type | Duration | Prio |
|---|---|---|---|---|---|
| `boot` | App-Start | `run` | react | 1.2 s | 1 |
| `join` | Anmeldung, neue Person | `wave` | react | 2.2 s | 1 |
| `clap` | Emote Klatschen | `clap` | react | 2 s | 2 |
| `roar` | Emote Brüllen | `roar` | react | 2.4 s | 2 |
| `inactive` | 20 s keine Eingabe | `look` | base | — | — |
| `empty` | Lobby leer | `sleep` | base | — | — |
| `spin` | Rad dreht | `excited` | base | — | — |
| `brake` | Rad bremst | `suspense` | base | — | — |
| `reveal` | Rad stoppt | `cheer` | react | 1.6 s | 3 |
| `win` | Sieg | `cheer` | react | 4 s | 3 |
| `lol` | Emote Tränen vor Lachen | `laugh` | react | 2.4 s | 2 |
| `mad` | Emote Wütend, Veto aufgedeckt | `angry` | react | 2.6 s | 2 |
| `lose` | Letzter Platz | `sad` | react | 4 s | 3 |
| `award` | Siegerehrung | `dance` | base | — | — |
| `load` | Laden | `think` | base | — | — |
| `error` | Verbindung verloren | `confused` | base | — | — |
| `ok` | Alles wieder gut | `idle` | base | — | — |

### State timelines (GSAP)

Each state is a looping GSAP timeline on the parts listed. „rnd(a,b)“ = random per cycle.

#### `idle` (Ruhe) · Basis
Trigger: Default, when nothing else is going on. Returns: stays. Stands, breathes, blinks and watches the cursor. Small random actions keep him from looking like a loop.

| Target | Properties | Duration / ease / repeat |
|---|---|---|
| `head` | micro tilt to rnd(−8, 6), hold .5–1.4 s | .35–.6 s, sine.inOut, yoyo 1, every 2.2–5.5 s |
| `arm-left` | twitch to −22 | .14 s, sine.inOut, yoyo 3 |
| `root` | small hop y −10 | .14 s, power2.out, yoyo 1 |

#### `wave` (Winken) · Reaktion 1
Trigger: Sign-in, a new person joins the lobby. Returns: base after 2.2 s. Arm up, a quick triple wave, head tilted, big grin.

| Target | Properties | Duration / ease / repeat |
|---|---|---|
| `arm-left` | rotation 0 → −140 | .35 s, back.out(2) |
| `arm-left` | wave −140 ↔ −108 | .17 s, sine.inOut, yoyo 5, repeatDelay .9, ∞ |
| `head` | rotation −6, brow-left y −6 | .4 s, sine.out |
| `jaw` | mouth → grin | .1 s crossfade; tail timeScale 1.8 |

#### `look` (Umschauen) · Basis
Trigger: 20 s without pointer or key input. Returns: idle on any input. Looks behind, up, then forward with a raised brow, like he is checking if anyone is still there.

| Target | Properties | Duration / ease / repeat |
|---|---|---|
| `pupil-left` | x −max, then (−.6, −1)·max, then (1, −.3)·max, then 0 | .35–.45 s each, power2.inOut, holds .6–.8 s |
| `head` | rotation −4 → −10 → 3 → 0 | .5–.6 s, sine.inOut |
| `brow-left` | y −4 on the forward look | .3 s |
| `timeline` | repeat ∞, repeatDelay .6 | eye-follow paused |

#### `excited` (Mitfiebern) · Basis
Trigger: The wheel is spinning. Returns: suspense when it starts braking. Pumps his arms in turns and bounces along, eyes wide open, tail going wild.

| Target | Properties | Duration / ease / repeat |
|---|---|---|
| `arm-left, arm-right` | alternate −130 / −60 | .2 s, power2.out, .42 s cycle, ∞ |
| `root` | y 0 → −12 → 0 | .2 s power2.out, .2 s power2.in |
| `head` | rotation −5 ↔ 2 | .2 s |
| `lid, brow` | lids open, brow y −7, mouth grin | tail timeScale 2.6 |

#### `suspense` (Spannung) · Basis
Trigger: The wheel slows down (last 40 % of the spin). Returns: cheer (1.6 s) at the stop. Holds his breath: hands up, mouth a small o, eye fixed on the wheel, trembling, one bead of sweat.

| Target | Properties | Duration / ease / repeat |
|---|---|---|
| `pupil-left` | fixed x .7·max | .25 s; eye-follow paused |
| `arm-left, arm-right` | rotation −80 / −90 | .4 s, power2.out |
| `root` | tremble x ±1.6 | .05 s, none, yoyo ∞ |
| `fx sweat` | y 0 → 30, opacity 1 → 0 | 1.1 s, power1.in, repeatDelay .4, ∞; breath and tail timeScale .2 |

#### `cheer` (Jubeln) · Reaktion 3
Trigger: Game or Event win; wheel result. Returns: base after 4 s (1.6 s after a wheel stop). Happy eyes, both arms up and jumping with squash on every landing.

| Target | Properties | Duration / ease / repeat |
|---|---|---|
| `eye-left` | eyeball opacity 0, happy arc 1 | .1 s |
| `arm-left, arm-right` | rotation −150 / −140 | .3 s, back.out(2), stagger .04 |
| `root` | y 0 → −38 → 0, then scaleY .9 scaleX 1.07 | .26 s power2.out, .2 s power2.in, squash .07 yoyo 1; repeatDelay .1, ∞ |
| `shadow` | scale .6, opacity .06 in the air | synced with root |

#### `laugh` (Lachen) · Reaktion 2
Trigger: Emote „Tränen vor Lachen“, funny moments. Returns: base after 2.4 s. Head thrown back, holding his belly, shaking with laughter while tears fly off.

| Target | Properties | Duration / ease / repeat |
|---|---|---|
| `head` | rotation −12 | .25 s, power2.out |
| `arm-left, arm-right` | rotation 24 / 18 (on the belly) | .25 s |
| `torso, root` | rotation ±5, y −4 | .09 s, sine.inOut, yoyo 7, repeatDelay .35, ∞ |
| `fx tear` | arcs back x −28, y −8 → 28, fades | .9 s, repeatDelay .2, ∞ |

#### `angry` (Wütend) · Reaktion 2
Trigger: Emote „Wütend“, a veto is revealed. Returns: base after 2.6 s. Brow down, fists up, a throbbing anger mark and a short roar every second.

| Target | Properties | Duration / ease / repeat |
|---|---|---|
| `brow-left` | rotation 16, y 5; lids .3 | .15 s |
| `torso, head` | rotation 6 / 4; arms −48 / −56 | .2–.3 s |
| `fx anger` | scale 1 ↔ 1.2 | .22 s, sine.inOut, yoyo ∞ |
| `roar loop` | mouth → roar, head −10 then shake x ±3 ×9, back to frown | .12 s + .04 s steps, repeatDelay 1.1, ∞ |

#### `sad` (Traurig) · Reaktion 3
Trigger: Last place, defeat. Returns: base after 4 s. Slumps forward, head down, brow up in the middle, a slow tear.

| Target | Properties | Duration / ease / repeat |
|---|---|---|
| `brow-left` | rotation −14, y −2; lids .38 | .3 s |
| `head, torso` | rotation 12 / 5 | .6 s, sine.inOut |
| `arm-left, arm-right` | rotation 12 (hanging) | .5 s |
| `fx tear` | y 0 → 46, opacity 1 → 0, scale .6 → 1 | 1.3 s, power1.in, repeatDelay .5, ∞; breath and tail .4 |

#### `dance` (Tanzen) · Basis
Trigger: Award ceremony. Returns: idle when the ceremony ends. Two-beat dance at 120 bpm: sway, alternate arms, stepping legs, bounce on every beat. Sync the beat to the fanfare.

| Target | Properties | Duration / ease / repeat |
|---|---|---|
| `torso, head` | rotation ±8 / ∓6 | .5 s per beat, sine.inOut |
| `arm-left, arm-right` | alternate −150 / −40 | .4 s, back.out(1.6) |
| `leg-left, leg-right` | rotation ±10 / ∓6 | .25 s, sine.inOut |
| `root` | y 0 → −14 → 0 on every beat | .25 s power2.out, .25 s power2.in; 1 s cycle, ∞ |

#### `sleep` (Schläft) · Basis
Trigger: Lobby is empty. Returns: wave when someone joins. Eye closed, head nodded off, slow deep breaths and rising Zs.

| Target | Properties | Duration / ease / repeat |
|---|---|---|
| `lid-left` | closed (y 0) | .5 s; blink off, eye-follow off |
| `head, torso` | rotation 14 / 4 | .9 s, sine.inOut |
| `jaw` | mouth → o | .2 s; breath and tail timeScale .3 |
| `fx z ×3` | opacity 0 → 1, x 30, y −60, scale .5 → 1.1 | 2 s, sine.out, fade from 1.6 s, stagger .75, ∞ |

#### `think` (Nachdenken) · Basis
Trigger: Loading longer than 400 ms. Returns: previous base when loaded. Looks up, hand on the chin tapping, three thinking dots pop up in turn.

| Target | Properties | Duration / ease / repeat |
|---|---|---|
| `pupil-left` | x .4·max, y −max; brow y −8, rotation −8 | .35 s, power2.inOut |
| `arm-left` | rotation −100, then tap −100 ↔ −108 | .45 s power2.out; .35 s sine.inOut, yoyo ∞ |
| `head` | rotation −7; mouth flat | .5 s, sine.inOut |
| `fx dots ×3` | scale .4 → 1, all fade after .5 s | .2 s, back.out(2), stagger .3, repeatDelay .3, ∞ |

#### `run` (Rennen) · Szene
Trigger: Boot (3b), Pokal-Lauf (6b), battle replay. Returns: set by the scene. Sprint cycle: legs and shins swing in counter-phase, arms pump against the legs, a bob on every step, body leaning into the run.

| Target | Properties | Duration / ease / repeat |
|---|---|---|
| `torso, head` | rotation 8 / −8 (lean, head level) | .2 s |
| `leg-left, leg-right` | −42 ↔ 34, counter-phase | .15 s per half step, sine.inOut, ∞ |
| `shin-left, shin-right` | back leg kicks to 40, front −8 | .15 s |
| `arm-left, arm-right; root` | arms 30 ↔ −40 against the legs; root y −9 per step | .075 s yoyo; tail timeScale 3 |

#### `clap` (Klatschen) · Reaktion 2
Trigger: Own emote „Klatschen“, places 2 and 3 in the ceremony. Returns: base after 2 s. Happy eyes, big grin, quick claps with a tiny bounce. In head and emote crops two floating mitts clap under the chin instead.

| Target | Properties | Duration / ease / repeat |
|---|---|---|
| `arm-left, arm-right` | set to −96 / −70 | .2 s |
| `arm-left, arm-right` | clap: −74 / −92 and back | .09 s power2.in, .11 s power2.out, repeatDelay .04, ∞ |
| `root` | y −3 on each clap | synced |
| `fx mitts (emote crop)` | x ±9, rotation ±10, yellow impact lines | same .2 s cycle |

#### `roar` (Brüllen) · Reaktion 2
Trigger: Own emote „Brüllen“. Returns: base after 2.4 s. Inhales and leans back with a small o, then lunges forward into a full roar with a head shake.

| Target | Properties | Duration / ease / repeat |
|---|---|---|
| `head, torso` | inhale: −14 / −5, torso scale 1.04, mouth o | .4 s, power2.out |
| `head, torso` | roar: 9 / 6, mouth roar, arms −70 / −78 | .12 s, power3.out |
| `head` | shake x ±2.5 ×22 | .03 s, none |
| `loop` | back to frown, rest, repeat | repeatDelay .7, ∞ |

#### `confused` (Verwirrt) · Basis, Prio 4
Trigger: Connection „wird wiederhergestellt“ (2 s) or lost (15 s); errors. Returns: one wave on reconnect, then idle. Shrugs, tilts his head from side to side, wobbly mouth, a question mark swinging above him.

| Target | Properties | Duration / ease / repeat |
|---|---|---|
| `arm-left, arm-right` | rotation −55 / −65 (shrug) | .3 s, back.out(2) |
| `head` | tilt −12 ↔ 8 | .6 s, sine.inOut, yoyo ∞, repeatDelay .8 |
| `brow-left` | rotation 14, y −6; mouth wobble | .25 s |
| `fx ?` | scale .2 → 1, then rotation ±12 | .35 s back.out(2.4); .6 s sine.inOut yoyo ∞ |


### Transition rules (state machine)
- **Two layers:** a **base** state (long-running: idle, look, excited, suspense, dance, sleep, think, confused) and an optional **reaction** on top (timed: wave, cheer, laugh, angry, sad, clap, roar). The visible state is the reaction if present, else the base.
- **Priority:** Verwirrt 4 > Jubeln / Traurig 3 > Lachen / Wütend / Klatschen / Brüllen 2 > Winken / Rennen 1. A reaction with **equal or higher** priority replaces the running one; lower is dropped.
- **Landing:** if the root is in the air (`y < −3`) when a new state comes, wait for the landing (max 320 ms) before switching.
- **Errors block:** while the base is `confused` (connection lost, errors), all reactions are dropped. On `ok`: one `wave` (2.2 s), then `idle`.
- `sleep` → `wave` when someone joins, then `idle`. `look` → `idle` on any pointer/key input.
- Wheel stop sets base back to `idle` while `cheer` plays.
- **Switching:** kill the previous state timeline, tween all touched parts back to rest over 0.18 s `power2.out`, then start the new timeline. Mouth shapes crossfade 0.1 s.
- **Deviation (0.23, #928):** the return from a reaction to the base is the component's own timer, not the bus: `CompibertRig` takes a `reaction` prop (`{ state, seconds? }`, a new object per reaction) over its base `state`, shows it for `seconds` (the table's length by default, `reactionSeconds`) and then enters the base as it is at that moment, in reduced motion too. The priority and the errors block are `admitReaction` (`app/utils/compibert/rig-reaction.ts`): an equal or higher reaction replaces the running one, a lower one and every reaction over a `confused` base are dropped, and a base turning `confused` ends the running reaction at once. `angry`, `sad`, `clap` and `roar` are built; the clap's mitts exist on the head crop only. Under reduced motion `roar` holds its peak (mouth open, head thrown back), the other three their entry pose.

### Idle behaviour
- **Breathing:** `compibert-body` `scaleY 1→1.035, scaleX 1→.99` (pivot = belly bottom), rnd(1.6, 2.1) s per half cycle per instance, `sine.inOut`, yoyo ∞. Not in head/emote crops.
- **Tail:** tail-1 ±4°, tail-2 ±7° (delay 0.22), tail-3 ±11° (delay 0.44), 1.5 s per half cycle, `sine.inOut`, yoyo ∞; state changes set `timeScale` on all loops over 0.4 s (wave 1.8, excited 2.6, suspense .2, sleep .3, sad .4, run 3).
- **Blinking:** `gsap.delayedCall(rnd(1.6, 5.2))` loop (first after rnd(0.3, 3)): lid `y → 0` 0.07 `power2.in`, back 0.11 `power2.out`; 18 % chance of a second blink (0.06 / 0.1). Off in `sleep`; kept in reduced motion.
- **Eyes follow the cursor:** one global `pointermove` (rAF-throttled) for all instances. Per rig: `d` = distance from eyeball centre to cursor, `k = min(1, d / 220)`; pupil `x = dx/d · k · rx·0.42`, `y = dy/d · k · ry·0.36` via `gsap.quickTo(…, {duration: .4, ease: 'power3'})`; neck `rotation = clamp(dy/d · k · 6, −6, 6)` via quickTo 0.7 `power2`. Paused in look, suspense, sleep, think. Touch: pupils return to centre after 2 s.
- **Idle extras:** every 2.2–5.5 s one random micro action (head tilt, arm twitch, small hop) as in the `idle` table.
- **Inactivity:** 20 s without input → `look`. Lobby empty → `sleep`.
- **Poke (5a):** tap = random reaction (laugh, hop, wave, squash, shrug); 5 taps in 2 s = `angry`. Mouse/touch only; never functional.

### Reduced motion
Same state machine; states become held poses (loops paused at frame 0) with a 0.2 s crossfade; blink stays; boot = fade; ceremony = end frame; emotes pop in place; replay = still frames with „Weiter“.
