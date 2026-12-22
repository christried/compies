# 28 Gedrucktes Dunkel, and Gabarito

Release 0.37 (#1136, #1139). Decided and drawn in the app itself, not in Claude Design. It replaces the dark look 3b „Bühne“ (aubergine ground, spotlight, orange shadows, cream outlines everywhere) and the UI font. Hell keeps its colours; it only changes font.

**The idea:** Dunkel is the same print as Hell on black paper. Ink edges, ink shadows, the dot grid, full Memphis colours. Nothing glows. One thing per page is orange: what is going on right now.

## UI font: Gabarito

Gabarito (variable, 400–900, SIL OFL) replaces Bricolage Grotesque for UI and body. Lilita One, Bungee and JetBrains Mono stay. Checked: weights 500–800, latin and latin-ext (Ä Ö Ü ß ẞ ğ ł ő ș), real tabular digits (`tnum`), 12–14 px in both looks. It has no optical sizing and no italic. Its x-height is a little lower than Bricolage's (.488 to .528 em) and it runs narrower, so nothing breaks a line that did not before.

- Self-hosted by @nuxt/fonts from `@fontsource-variable/gabarito`. The latin file is preloaded, so the first paint is already set in it; latin-ext loads when a page needs it.
- Until the file is there, a font of the device stands in at Gabarito's width and line box: „Gabarito Fallback“ (Arial or Liberation Sans) and „Gabarito Fallback Android“ (Roboto), each with a face for text and one for bold (`compies-theme.css`). They are written by hand, since @nuxt/fonts makes no fallback for a `global` family. A new version of the font with other metrics needs new numbers; `test/unit/font-fallback.test.ts` holds the line box.
- Share image: static WOFF files 700 and 800, latin and latin-ext, in `server/assets/share/fonts/`.
- Where 14, 18, 05 and 26 say „Bricolage“, read Gabarito at the same size and weight.
- The labels on the wheel's slices are sized with .6 em per glyph (was .66), so a long name is a step larger.

## Colour, Dunkel

| Token | Dunkel | Was | Note |
|---|---|---|---|
| `--cp-paper` | #1c1b19 | #17121d | neutral near-black |
| `--cp-paper-2` | #131210 | #120e17 | wells |
| `--cp-surface` | #37342f | #221b2b | light enough that an ink edge and an ink shadow show against it |
| `--cp-surface-2` | #434039 | #2d2438 | nested, hover |
| `--cp-ink` | #f7efe1 | same | 15.1:1 on paper, 10.9:1 on surface |
| `--cp-ink-2` | #c6bbac | #b9ad9f | 6.6:1 on surface, 4.8:1 on the palest tint |
| `--cp-ink-3`, `--cp-offline` | #8d857a | #75697f, #6f6478 | disabled only |
| `--cp-edge`, `--cp-shadow-ink` | #050505 | none, #0b0810 | the printed ink |
| `--cp-line` | #f7efe1 | same | see „Two outlines“ |
| every `--cp-on-*` | #151515 | #17121d | |
| `--cp-error-fg` / `--cp-info-fg` | #ff9a80 / #a9c0ff | #ff8466 / #9bb6ff | 4.5:1 on the lighter surface |
| `--cp-overlay` | rgba(5,5,5,.66) | rgba(8,5,12,.66) | `--cp-backdrop` stays |
| `tex-paper` | cream dots, 15 %, 22 px | spotlight | the same grid as Hell; the spotlight is gone |

Fills (primary, hot, tones), focus, Team colours, motion, radius and border widths stay. `test/unit/printed-dark.test.ts` holds the AA pairs of both looks. Text for reading is `ink-2` in Hell too, never `ink-3`.

## Two outlines

The rule of the dark Share image (26: *Linie* and *Fuge*) now holds in the app. In Hell both are the same ink, so this only shows in Dunkel.

| | Utility | Dunkel | For |
|---|---|---|---|
| **Edge** | `border-edge`, `outline-slab` | ink | what lies on the page: cards, panels, sheets, popovers, bars, rows, pictures, pills |
| **Line** | `border-line`, `outline-memphis` | cream | what has to be found: buttons, fields, switches, a TeamMark's ring, what is mine or picked |

- On a colour the ink shows, so a colour fill (`bg-primary`, `bg-hot`, the tones, decor, brands) turns `--cp-line` into the edge for itself and what sits on it; a neutral ground inside it (`bg-surface`, `bg-paper` …) turns it back. Nobody writes this at the call site. A fill that is no class (a Team colour's band) takes `on-fill`.
- Test for a new part: would it still be found with an ink outline? Then `border-edge`.

## Shadows

All shadows are ink in both looks, with one exception in Dunkel.

| Utility | Dunkel | For |
|---|---|---|
| `shadow-sm`, `btn`, `card`, `lift` | ink | as before |
| `shadow-float` | ink 10/10 | menus and popovers (they had `shadow-modal`) |
| `shadow-now` | **orange** 6/6 | the one card in focus |
| `shadow-modal` | **orange** 10/10 | a dialog or sheet over a scrim, and the Tour's bubble |

The card in focus is, on the Event page, what is going on right now (`stageFocus`, `app/utils/event/event-stage.ts`). While a Party's turn runs that is the turn's card, wherever it stands and for everyone who watches: the ban or pick of the Loser's rules, the turn of Pick & Ban. A Result lifts the Standings above that card, but the page waits for the turn. Otherwise it is the block on top of the stage under the Head and the notices, when that block is a card: the wheel while it spins, a pick's Veto window, the Standings after a Result, the Countdown. When a group is on top (Game board, open Rounds, Date poll), nothing is orange. The stage's cards use `shadow-stage` (rests on `card`) or `shadow-spot` (rests on none), and `EventStage` names the one. In the Award ceremony it is a Winner's card. Everywhere else: none.

## What follows along

- **Share image:** Papier #1c1b19, Fläche #37342f, Tinte 2 #c6bbac, Fuge and Kopfzeile #050505, Trenner #8d857a, Weiche Linie #43413d, Auf Primär #151515. The edge rule of 26 stays.
- **Award ceremony:** the winner's stamp stands on `paper` in Dunkel, so the orange reads (5.5:1).
- **Theme reveal:** the rim is still Dunkel's cream line with Hell's ink shadow (20), now over the new ground.
- **Browser bar, PWA and the offline page:** #1c1b19, with the dot grid and an ink edge on the button.
- **Not here:** the shapes that replace the smoke on the stage (29), the icon set and the type scale have tickets of their own.
