# 26 Share image Dunkel (1b „Anzeigetafel“), Satori-compatible

Adds a dark version to 14-share-image-redesign. Reference: `Ergebnis-Bild Dunkel.dc.html` (palette, Team colours, Dunkel ↔ Hell in five cases, share dialog; `?teil=1…5` shows one case, `?teil=dialog` only the dialog). Single image: `ErgebnisBildFrame.dc.html?st=one|tie|eight|ffa|long&fmt=wide|square&bild=hell|dunkel`.

**Unchanged from 14:** structure, sizes, fonts, type tiers, overflow rules, alt text, the free-for-all rules of 23 § F, assets. Rendered by Satori at **1200 × 630** and **1080 × 1080**. Replaces only „Always light“ in 14: the image now has `bild = hell | dunkel`, default `hell`.

## The rule
- **Linie** = every edge that sits on the paper. In Dunkel it turns cream.
- **Fuge** = every edge between two colour fields (bands, tie bar, stripe segments, the ring of a mark on a Team colour). In Dunkel it stays dark.
- In Hell, Linie and Fuge are both `#151515`, so the light image does not change.

## Colours (both shapes)
| Role | Where | Hell | Dunkel | Pair (Dunkel) |
|---|---|---|---|---|
| Papier | root bg | `#fff3df` | `#17121d` | |
| Fläche | „+N weitere“ band bg | `#fffdf8` | `#221b2b` | Tinte on it 14.6:1 |
| Tinte | root colour: places, names, points, heads | `#151515` | `#f7efe1` | 16.1:1 on Papier |
| Tinte 2 | „{n} Parteien / Leute“, more rows, „+{n} weitere“, „gleichauf“ | `#5d5650` | `#b9ad9f` | 8.4:1 on Papier |
| Linie | root border 6 / 8 · panel border-right 6 (wide) / border-bottom 8 (square) · head rules 3 · TeamMark ring in rows · stripe and legend outline 2 | `#151515` | `#f7efe1` | 16.1:1 against Papier |
| Fuge | band border-top 3 / 3.5 · stripe segment border-top 2 · ring of TeamMark on colour | `#151515` | `#0b0810` | 5.4–14.7:1 against Team 1–7, 13.8:1 against Primär |
| Kopfzeile | header bg | `#151515` | `#0b0810` | tone step to Papier (1.1:1), nothing read across it |
| Kopfzeile · Event | event name | `#fff3df` | `#f7efe1` | 17.4:1 |
| Kopfzeile · sekundär | dates | `#b9ad9f` | `#b9ad9f` | 9.0:1 |
| Kopfzeile · Trenner | divider 3 × 44 (wide) | `#5d5650` | `#75697f` | decoration |
| Weiche Linie | row rules 2 | `#dacfbf` | `#3f3a40` | decoration (= `line-soft` 18 % on Papier) |
| Primär | „COMPIES“, tie bar bg | `#ffd23f` | `#ffd23f` | 13.8:1 on Kopfzeile |
| Auf Primär | tie bar text (now set explicitly, was inherited) | `#151515` | `#17121d` | 12.8:1 |
| Marke auf Farbe · Scheibe | TeamMark in panel and bands | `#fffdf8` | `#221b2b` | |
| Marke auf Farbe · Symbol | its path fill | `#151515` | `#f7efe1` | 14.6:1 on Scheibe |
| Marke auf Farbe · Ring | its border | `#151515` | `#0b0810` (Fuge) | |

**Team 1–8** `#e4572e #f0a202 #f3e04a #56b4e9 #009e73 #0072b2 #cc79a7 #3d2d8f` and **team ink** (`#fffdf8` on 6 and 8, `#151515` otherwise) are **unchanged** in Dunkel.

## Team colours: keep them
- The DS has them the same in both modes. A Team keeps its colour from the app into the post, and the Hell and Dunkel image of one Event match.
- Text on a Team colour stays the same: 4.96:1 (Rot) up to 13.5:1 (Gelb). AA or better everywhere.
- Fill against Dunkel Papier: 5.0 · 8.7 · 13.7 · 8.0 · 5.4 · 3.55 · 6.0 · **1.73** (Nacht). This mirrors Gelb in Hell (1.2:1 on `#fff3df`). Nothing depends on the fill alone: every mark and stripe on the paper has a cream Linie ring (16.1:1), and the symbol tells Teams apart. A Nacht panel or band is bordered by Linie (panel edge) and the frame.
- No dark variants: they would add eight more hex values, break the link to the app, and Nacht would have to get so light that it moves towards Blau and Himmel.

## What changes against Hell, part by part
- **Root:** bg Papier, colour Tinte, border Linie.
- **Header:** bg Kopfzeile, event Kopfzeile · Event, dates Kopfzeile · sekundär, divider Kopfzeile · Trenner. „COMPIES“ unchanged.
- **Winner panel k = 1:** bg and text unchanged (Team colour + team ink). Mark on colour: Scheibe / Symbol / Ring from the table. Panel edge Linie.
- **Tie (k ≥ 2):** tie bar Primär + Auf Primär. Bands keep Team colour + team ink, `border-top` Fuge. Band „+{n} weitere“ bg Fläche, text Tinte.
- **Standings, games:** heads Tinte, rule Linie 3. Rows rule Weiche Linie 2, more rows Tinte 2. TeamMark ring Linie, fill and symbol unchanged. Game stripe and legend outline Linie, segment seams Fuge.
- **Compibert, sunburst, head:** same files in both modes. They sit only on Team colours or the header, never on Papier. Do not use the DS „Sticker“ treatment for dark here.

## Satori check
Unchanged from 14: flexbox only, px / %, solid borders, no gradients, filters, transforms or text-shadow, `position: absolute` only for Compibert and the sunburst, one-path inline SVG for symbols, Lilita One / Bungee / Bricolage 700·800, ellipsis via `nowrap + hidden + ellipsis`. New: **all colours are literal hex values picked per render** from two fixed objects (`PAL.hell`, `PAL.dunkel`). No CSS variables, no `rgba` (Weiche Linie is the pre-mixed `#3f3a40`). Route: `/og/event/{id}.png?fmt=wide|square&bild=hell|dunkel`. Cache key includes `bild`.

## Share dialog (ShareDialog, App Ende & Archiv 19)
- New radiogroup **„Darstellung“** with „Hell“ (Icon `sun` 16) and „Dunkel“ (`moon` 16). Same segmented style as „Format“: 2 px `line`, radius 999, selected `ink` bg / `paper` text.
- **≥ md:** in one row with „Format“ (gap 10, both `align-self: flex-start`). **< md:** under „Format“, both full width, segments `flex: 1`.
- Both controls are **44** high (Format was 38), as Touch 44 requires. Padding 0 16, Bricolage 700 14.
- Starts on the app's current appearance (resolved, so System → Hell or Dunkel). The preview swaps at once (no animation). `aria-checked` per radio, the image's alt text does not change.
- „Bild herunterladen“ and „Link kopieren“ use the choice. The link carries `?bild=hell|dunkel`, so the unfurl (Discord, WhatsApp) shows the same picture. Download name: `compies-{event-slug}-{quer|quadrat}-{hell|dunkel}.png`.
- Preview box, buttons, note, toast: unchanged.

### Copy keys
```
share.format        Format            (new, aria-label of the existing group)
share.appearance    Darstellung       (new, aria-label of the new group)
share.light         Hell              (new)
share.dark          Dunkel            (new)
```
Existing `share.title`, `share.landscape`, `share.square`, `share.download`, `share.copyLink`, `share.copied` stay as they are.

## Open questions → issues to file
1. **Remember the choice?** This hand-off starts from the app appearance every time. A per-device memory („zuletzt Dunkel“) is not designed. Label: question.
2. **Archive tab „Endstand + Bild“** shows the image in the app's appearance. It has no switch: sharing goes through the dialog. Label: next.
