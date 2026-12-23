# 29 Memphis-Formen (the shapes in the margins)

Release 0.37 (#1138, #1112). Decided and drawn in the app itself, not in Claude Design. It replaces the smoke on the stage (19) and puts the same shapes, fewer and calmer, on every page with the standard dot grid. Its moments are 19's.

**The idea:** the paper is printed all the way to its edge. A few flat shapes with an ink edge and a hard ink shadow stand in the margins beside the cards and drift, slowly. No glow, no blur, nothing behind text.

## Four shapes

Each is a thing of the app, not a stock Memphis pattern.

| Shape | Is | Box at scale 1 |
|---|---|---|
| `ring` | the Glücksrad's rim with its eight bulbs | 103 × 103 |
| `zigzag` | the Zickzack of Team Orange's band | 114 × 71 |
| `hat` | Compibert's party hat, with two stripes | 104 × 86 |
| `dots` | the five of a die | 82 × 82 |

Edge 3 px `--cp-edge`, shadow 5/5 (dots 4/4) `--cp-shadow-ink`, both inside the box. Fill `--cp-mint`, `--cp-pop` or `--cp-primary`; the bulbs are #fffdf8. The drawings and colours are the same in Hell and Dunkel. The ring is never pop: in pink it reads as a doughnut. No orange: in Dunkel that is what is going on right now (28).

## Two sets

`STAGE_SHAPES` (Event page) and `CALM_SHAPES` (every other page) in `app/utils/shell/memphis-shapes.ts` hold place, size and speed of each shape.

| | Event page | Every other page |
|---|---|---|
| From md | 6 (5 below lg) | 4 |
| Below md | 3 | 2 |
| One leg of the drift | 18 to 34 s | 44 to 60 s |

`AppShell` shows the calm set, signed in or not; the Event page puts its own set into the `decor` slot. What has its own ground covers them or has no shell: the login's sunburst panel, the replay, the Award ceremony, the Share image, embeds, the boot splash and the offline page.

## Place

- The layer is fixed, under the header, left of the Event page's panel. It does not scroll and has no z-index: it comes before the page's column, and the column is positioned, so the page paints over it.
- A shape stands in the margin, the space beside the 1100 px column: whole where the margin is wide, and moving out over the page's edge where it is narrow, so that it ends 2 px before the column (`shapeCentre`). On a phone that leaves a sliver; only the ring and the dots still read as one, so they are the phone's.
- On the Event page the hat and the lower dots may reach under the column, on the right only: headings start on the left, and cards are opaque.
- The Event page's first ring and zigzag stand on the free ground beside the Head. The Head keeps clear of them (46 px below md, 116 from md, 252 from lg), so its title wraps before it meets one.
- **For a new part on the Event page:** text straight on the ground starts on the left. The last 54 px on the right of a phone's screen belong to the ring; that is why the Game board's „Gedrückt halten, dann ziehen“ follows its title instead of standing at the right edge.

## Drift

`cp-shape-drift-left` and `-right`: 26 % of its own height up, 6 % of its width towards its own edge, 7° of turn; `--cp-ease-io`, there and back, each with a negative delay. `transform` only.

## Moments (Event page)

`updatePlaybackRate(.5)` at the start, `1` at the end: it keeps the position, so there is no jump.

| Moment | Window | Shapes |
|---|---|---|
| Lucky Wheel spin | spin start → stop + 2.2 s | 0.5× |
| Clip | while it shows on this device | 0.5× and opacity .5 (in `--cp-dur-slower` `--cp-ease-out`, out `--cp-dur-slow` `--cp-ease-in`) |
| Veto reveal | end of the Veto window → + 1.2 s | 0.5× |
| Award ceremony | start → end | 0.5× |
| Coin flip | toss → landing | 0.5× |
| everything else | | 1× |

## Reduced motion

No animation: the shapes stand where they are drawn. The dim under a Clip stays, without its transition.

## Cost

At most six inline SVGs, three on a phone. No blur, filter, blend mode, canvas or image file, no rAF. In a hidden tab the drift is paused.

## Also in this release: the restyled screens of 28, looked at for the first time

- **Coin:** in Dunkel its scene is `paper-2` and its floor `surface-2`, the other way round than in Hell. The floor was near-black, so the coin's ink shadow did not show on it.
- **Replay:** in Dunkel its card is `surface` and the race track `paper-2`. The card had the page's own ground and only an ink edge, so it did not stand out.
- **Hold button in a bar:** its label takes a second line where the bar leaves it too little room; on a phone „Erst ein Spiel antippen“ was cut off.
- Pick & Ban, Loser's Ban and Pick, and the Countdown: as 28 describes them, nothing changed.
