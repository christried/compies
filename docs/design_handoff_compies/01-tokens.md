# 01 Tokens

> **Superseded in parts by [28-gedrucktes-dunkel.md](28-gedrucktes-dunkel.md) (0.37):** the UI font (Gabarito), every value of the Dark column below, the dark signature, the dark paper texture, the outlines and the dark shadows. The places are marked „→ 28“. The Light column and all else stand.

Files: `tokens/compies-tokens.css` (all CSS variables, framework-agnostic) and `tokens/compies-theme.css` (Tailwind v4 `@theme`, imports Tailwind + tokens). Copy both into `assets/css/` and import the theme once:

```css
/* assets/css/main.css */
@import "./compies-theme.css";
```
```html
<html lang="de" data-theme="light|dark|system" data-motion="full|reduced">
```
- **Mode:** `data-theme` on `<html>`: `light` (or none) draws the light set, `dark` the dark set, `system` the dark set only under `@media (prefers-color-scheme: dark)`, with no script (#402). Every `[data-theme=dark]` rule has a `[data-theme=system]` twin under that media query, the dark token block included; `test/unit/system-appearance.test.ts` keeps the copies equal. The server renders the attribute from the User's Appearance (Hell / Dunkel / System, #398).
- **Cookie:** `compies-appearance` mirrors the signed-in User's Appearance for the signed-out pages and exists only for Dunkel and System (`dark` or `system`, never `light`): the server sets it from the Appearance route and `GET /api/me`, removes it for Hell, and a page without a User renders it (#403).
- **Motion:** `data-motion="reduced"` from the in-app toggle; the OS setting is covered by `@media (prefers-reduced-motion)` inside the token file. JS reads `getComputedStyle(document.documentElement).getPropertyValue('--cp-motion')` → `full | reduced`. Tailwind variant: `reduced:`.
- **Fonts** (self-host in production): Lilita One 400 (display + timers), ~~Bricolage Grotesque 400–800 with optical sizing~~ Gabarito 400–900 (UI, → 28), Bungee 400 (scores), JetBrains Mono 500/700 (codes, links).

## Colour (light / dark)

The Dark column is the look before 0.37: → 28 for paper, surfaces, inks, offline and every `on-*`; line, fills and focus still hold.

| Token | Utility | Light | Dark | Use |
|---|---|---|---|---|
| `--cp-paper` | `bg-paper` | #fff3df | #17121d | app background (+ `tex-paper` dot texture) |
| `--cp-paper-2` | `bg-paper-2` | #fbe9cc | #120e17 | wells, empty slots, construction zones |
| `--cp-surface` | `bg-surface` | #fffdf8 | #221b2b | cards, panels |
| `--cp-surface-2` | `bg-surface-2` | #fff9ef | #2d2438 | nested, hover |
| `--cp-ink` | `text-ink` | #151515 | #f7efe1 | text, lines |
| `--cp-ink-2` | `text-ink-2` | #5d5650 | #b9ad9f | secondary text (≥ 6.4:1) |
| `--cp-ink-3` | `text-ink-3` | #8f857a | #75697f | disabled only, never for reading |
| `--cp-line` / `--cp-line-soft` | `border-line` | #151515 / 16 % | #f7efe1 / 18 % | Memphis outline / dividers |
| `--cp-primary` + `--cp-on-primary` | `bg-primary text-on-primary` | #ffd23f / #151515 | #ffd23f / #17121d | the one primary action |
| `--cp-hot` + `--cp-on-hot` | `bg-hot` | #ff4f4f | #ff5a36 | danger, veto, live, active tab bar |
| `--cp-mint` `--cp-pop` `--cp-cobalt` | | #2ec4b6 #ff70c3 #3a86ff | #3fd6c6 #ff7fc0 #6b93ff | decor, wheel slices, Compibert only |
| `--cp-focus` | | #1f5fe0 | #8fb3ff | focus ring |
| success / warning / error / info | `bg-success`, `text-success-fg` … | fill + on-* + fg per tone | | states (always with an icon) |
| `--cp-online` / `--cp-offline` | | #06b46b / #a39a90 | #45d483 / #6f6478 | presence dot, fence feet |

~~Dark mode has one signature: `--cp-shadow-card` and `--cp-shadow-modal` are **orange** (#ff5a36) instead of ink.~~ → 28: shadows are ink in both looks; orange are only the card in focus (`shadow-now`) and a dialog (`shadow-modal`).

## Team colours, symbols, patterns (identical in both modes)

| # | Name (de) | Colour | Ink on colour | Symbol | Pattern |
|---|---|---|---|---|---|
| 1 | Rot | #e4572e | #151515 | ● | Punkte |
| 2 | Orange | #f0a202 | #151515 | ▲ | Zickzack |
| 3 | Gelb | #f3e04a | #151515 | ■ | Karo |
| 4 | Himmel | #56b4e9 | #151515 | ◆ | Rauten |
| 5 | Grün | #009e73 | #151515 | ✚ | Kreuze |
| 6 | Blau | #0072b2 | #fffdf8 | ▬ | Streifen |
| 7 | Pink | #cc79a7 | #151515 | ◗ | Bögen |
| 8 | Nacht | #3d2d8f | #fffdf8 | ✦ | Sterne |

Utilities: `bg-team-N`, `text-team-N-ink`, `pattern-team-N` (16 px tile). Assigned in join order of teams, never reused within an Event. Before any team word exists, a team is named after its colour („Team Rot“). Never put text directly on a pattern.

## Type scale

One scale, and nothing beside it (0.37, #1140): a size, a line height and a radius come from here. The rule `look/on-the-scale` (`eslint/on-the-scale.mjs`) refuses `text-[13px]`, `leading-[1.3]`, `rounded-[16px]` and Tailwind's own `text-sm` or `rounded-2xl` in any string under `app/`; a one-off goes on its allow list with its reason. The floor is 12 px.

| Token | Utility | Size | Font |
|---|---|---|---|
| display-xl / display / title | `text-display-xl` … | clamp 56–96 / 40–60 / 32–44 | Lilita One |
| h2 / h3 / h4 | `text-h2` … | clamp 24–28 / 20–22 / 18 | Lilita One |
| body-lg / body / ui / small / caption | `text-body-lg` … | 17 / 15 / 14 / 13 / 12 | Gabarito 500 (floor 12 px, → 28) |
| label | `label` | 12, 700, caps, +0.08em | Gabarito (→ 28) |
| num-hero … num-xs | `text-num-*` + `num` | clamp 96–160 / 68–96 / 48–64, then 32 / 20 / 15 | Bungee, fixed digit slots (`num-slot` .74em, `num-sep` .34em) |
| timer | `timer` | | Lilita One, slots .6em / .3em |

A clamp is at its small end on a phone and at its large end from 980 px (`md`), so a heading needs no `md:` size. `body` is for reading, `ui` for controls, list rows and names, `small` for a second line, `caption` for chips and tabs. A field is `body-lg`: iOS zooms into one below 16 px.

**Line height:** headings (display-xl to h3), label and numbers bring their own. The reading sizes (h4 to caption) inherit: the page's 1.5, or the group's `leading-tight` 1.25, `leading-snug` 1.375, `leading-none` 1. A fixed one is a step of the 4 px base (`leading-4.5` = 18 px).

**What the old values became:**

| Was | Is |
|---|---|
| 10, 11, 12 px | caption |
| 13 · 14 · 15 px | small · ui · body |
| 16, 17 px | body-lg |
| 18, 19 px | h4 |
| 20 to 23 px | h3 |
| 24 to 32 px | h2 |
| 34 to 46 px, and a page's title | title |
| 44/64 · 56/104 px | display · display-xl |
| numbers 48/52 · 68 to 96 px | num-lg · num-xl |
| line height 1.15 to 1.3 · 1.35, 1.4 · 1.45 | tight · snug · normal |
| radius 1, 2 · 3, 4 · 5, 6 px | none · xs · chip |
| radius 7 to 10 · 12 · 14 px | sm (the inside of `md` 9: md-in) · md · lg (the inside of `lg` 11: lg-in) |
| radius 16, 18 · 20 to 24 px | card · xl |

**Section heading (one style):** „Wer kann wann?“ and „Deine Events“ are h2 in Lilita One, 28 px (24 px on phones). Inside sheets the sub-heading is one step smaller: h3 in Lilita One („Vorgeschlagene Termine“). Headings keep their levels.

No „·“ separators in kickers, headers or timers.

## Space, size, radius, elevation, layers

- Space: 4 px base (`--spacing: 4px` → `p-4` = 16 px). Gutter 24 (mobile 16). Header 64 (mobile 56). Side panel 340. Max shell 1440. Touch 44. Controls 36 / 44 / 52.
- Controls on the tokens (#1140): `AppButton`'s `card` and `xl` are both 52 px high (were 48 and 56), and so are the hold button and the fields that stand next to them.
- Radius: xs 4 · chip 6 · sm 8 · md 12 · lg 14 · bubble 14 (chat, with one xs corner) · card 16 (cards and panels) · xl 20 · pill 999.
- **Nested radii follow their parent:** inner = outer minus the gap between them, on the nearest named step (a card 16 with a 4 px gap holds md 12, with 8 px sm 8). A fill that lies directly inside a Memphis outline takes `rounded-md-in` or `rounded-lg-in`: the radius minus the outline's own width, in Hell and Dunkel.
- Borders: `border-memphis` 3 px light / 2.5 px dark, thin 2 px. Two outlines, edge and line: → 28.
- Shadows (hard, no blur): sm 3/3 · btn 4/4 · card 6/6 · now 6/6, float 10/10 (→ 28) · modal 10/10 · lift 9/13 (dragged avatar) · soft (tooltips, toasts only) · sticker (confetti, emotes).
- Layers (`layer-*`, never raw z-index): decor 1 · content 2 · sticky 10 · header 20 · backdrop 25 · dock 30 · sheet 40 · clip 44 · veto 46 · modal 50 · popover 55 · toast 60 · confetti 70. **The veto bar always sits above the clip.**
- **Deviation (0.14, #621):** the Clip's backdrop (#587) has its own colour token, `--cp-backdrop` (`bg-backdrop`), `rgba(8,5,12,.85)`, about 85 % black, the same in Hell, Dunkel and System. The sheets' scrim `--cp-overlay` stays as it is.
- Breakpoints: `sm` 600 (tablet), `md` 980 (desktop shell: side panel + floating dock; below = tab bar + crown button), `lg` 1280 (reference), `xl` 1440 (shell stops growing). Inside stage and panel use **container queries**.

## Motion tokens

| Token | Value | Use |
|---|---|---|
| `dur-instant` | 80 ms | press feedback |
| `dur-fast` | 140 ms | hover, fades, reduced-motion fallback |
| `dur-base` | 220 ms | UI enter/leave, toasts |
| `dur-slow` | 360 ms | sheets, pop-ins |
| `dur-slower` | 600 ms | bounce-back, wheel slice remove |
| `dur-scene` | 1200 ms | reduced-motion wheel spin, scene beats |
| `dur-epic` | 2400 ms | ceremony beats |
| `dur-hold` | 1000 ms | hold-to-confirm |
| `ease-snap` | cubic-bezier(.2,0,0,1) | UI default |
| `ease-out` | cubic-bezier(.16,1,.3,1) | enters |
| `ease-in` | cubic-bezier(.7,0,.84,0) | exits |
| `ease-io` | cubic-bezier(.65,0,.35,1) | camera moves, wiggles |
| `ease-pop` | cubic-bezier(.34,1.56,.64,1) | **physical only**: landings, stickers, coin, emotes |
| `ease-spring` | cubic-bezier(.5,1.8,.4,.8) | bounce-back |
| `--cp-stagger` / `--cp-stagger-max` | 40 / 400 ms | list staggers, capped |

GSAP equivalents (register once): `CustomEase.create('snap','.2,0,0,1')` etc., or use the closest built-ins: snap ≈ `power3.out`, out ≈ `expo.out`, pop ≈ `back.out(1.7)`, spring ≈ `back.out(2.4)`. Keep the token names in code (`ease: EASE.pop`).

## MVP construction utilities (new in Phase 5)

In `compies-theme.css`:
- `tape`: red/white 45° stripes (#ff4f4f / #fffdf8, 14 px) with 2.5 px ink edges. Physical object → same colours in light and dark.
- `tape-chip`: the 16 × 10 px tape marker next to nav items that lead to a construction page.
- `fence-mesh`: 12 px grid in `--cp-line` at 38 %, theme-aware.

Static SVGs for the same objects are in `reference/assets/baustelle/` (see 05-assets).
