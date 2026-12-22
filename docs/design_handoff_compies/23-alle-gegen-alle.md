# 23 Alle gegen alle (free-for-all)

The look of the Format in which every Player is their own Party (2 to 8). Same format as `02-components.md`. Ref: `reference/Alle gegen alle.dc.html` (it uses `Icon` and the tokens only). Frame ids in brackets. `?sec=A…G` shows one section, `?sec=A4` one frame; `?theme=both|light|dark`; `?n=2|5|8` filters by Player count.

Every name and picture in the reference is made up (Kiki, Bo, „Maximiliane Sonnenschein-Kuckuck“ as the long Display name, initials on a tint). Nothing shows a real User (`docs/personal-data.md`).

**No new token.** Seat colours are `--cp-team-{n}` / `-ink` / `-pattern` and the TeamMark symbols; every size is a component constant.

## Where the app differs from this export (2026-11-30)

The export below is as it was handed over. Where it and this section differ, this section holds.

**Decided by the operator:**

- A Seat is a **„Slot“** in the UI, never „Platz“, wherever the export writes „Platz“ for a Seat („Slot Gelb“, „Slots“, „Auf Slot {color}“, „Jede Person bekommt einen Slot“), with the grammar adjusted („der Slot“). Team choice in this Format is **„Slotwahl“**. „Platz“ stays the word for a Place in a Result.
- The Share image shows Display names and no Profile pictures. The Datenschutzerklärung changes with it, in wording the operator approved.
- The setup's Format step gets the preview „So sieht das Spielbrett aus“ (G). All other setup texts stay as the app already has them (0.29-3).

**Settled from the spec, glossary, coding standards and code:**

- ~~A Seat takeover stays two moves, as in Teams. A taken Seat is no drop target.~~ Superseded by „The Host's swap“ below (0.38, #1120).
- Every Seat must be taken before a start, so Result entry never has an empty Seat to skip.
- Veto texts use the app's counted forms (the allowance is set per Event, 0 to 9, with Handicap and Bonus Vetoes): never a fixed „1 Veto“ or „Session“. No text tells the Player on a Seat that they did something earlier, since a Seat can change hands.
- The word for a game of the Session stays „Spiel“, not „Runde“.
- While Team choice is closed there is no status chip, and the Stands get no sub line; both were removed earlier (#800). The Game board stays a plain stage block, not a card.
- There is no Round card listing every Party: the places belong in the opened Round of the Spielverlauf.
- Where a copy key of the export clashes with an existing one, a free-for-all sibling (suffix `Ffa`) is added and the Teams text stays as it is.
- Gender-neutral words („Jede Person“, „alle“) replace „jede:r“ where one fits.
- The Format's name stays „Alle gegen alle (FFA)“.
- The Activity feed stores who sat on the Seat at that moment as an optional `partyPlayers` (position → user id) beside `teamNames`, written by the same helper; no migration.
- A finished Teams Event, and everything a Teams Event shows, stays as it is.

## Index
- [The Party in this Format](#the-party-in-this-format) (rule for every element)
- [A · Game board](#a--game-board) `GameBoard`, `SeatZone` (new), `Seat` (new), `StandsZone`, `MoveToMenu`, `EmoteBar` (place)
- [B · The Party's row](#b--the-partys-row) `PartyRow` (new): Standings, Round card, Spielverlauf
- [C · Result entry](#c--result-entry) `ResultEntry`
- [D · Veto](#d--veto) `VetoWindow` (bar, tiles, reveal, Du copy)
- [E · Award ceremony](#e--award-ceremony) `AwardCeremony`
- [F · Share image](#f--share-image) `ShareImage`
- [G · Setup, Format step](#g--setup-format-step) `SessionStepper` step 2
- [Copy keys](#copy-keys)
- [Decisions](#decisions)
- [Open questions → issues to file](#open-questions--issues-to-file)

---

## The Party in this Format
- A Party is one Player: **Display name + Profile picture** (`UserAvatar`). Never the word „Team“, never a Team name, never a Team size.
- The **position** (Seat 1–8) owns colour, symbol and pattern; the Player who sits there carries them. Colour name = `team.colors.{n}` (Rot, Orange, Gelb, Himmel, Grün, Blau, Pink, Nacht). Moving to another Seat changes the accent.
- **Rows** (Standings, Round card, Spielverlauf, Result entry, ceremony rows): the picture gets a ring in the Seat colour (`0 0 0 r px team, 0 0 0 r+2 px line`; r = 2 below 40 px, 3 from 40, 5 from 96) + the symbol badge bottom left (34 % of the picture, min 14, 2 px `line`). Ring + symbol = colour never alone.
- **Tiles and cards** (Seat, Veto tile, Winner card, Share bands) add the **pattern band** on top: `background: var(--cp-team-n-pattern), var(--cp-team-n)`, 2 px `line` under it. Heights: Seat 14, Veto tile 10, Winner card 22 / 18 / 16 (k = 1 / 2 / 3; phone 18 / 14 / 12).
- **Own** Party: 3 px `focus` border on tiles, `paper-2` row background in the Standings, and the „Du“ tag (20–22 high, `ink` on `paper`, 11–12 / 800) wherever the own name appears.
- Long Display name: one line + „…“ in every row; up to two lines (`line-clamp: 2`, `overflow-wrap: break-word`) on Seats, desktop Veto tiles and Winner cards. Full name stays in the accessible name.

**The Host's swap (0.38, #1120, answers open question 6).** Where § A says that a taken Seat is no target, this holds. It is free-for-all's alone, before and after the first start: a full team in Teams stays „Team ist voll“, and for a Player a taken Seat stays „Besetzt: {name}“.

- **What it does:** from a Seat, the two Players change Seats and take everything of their Party along (points, Results, Vetoes, bans, picks, a Handicap's number, a choice in a running turn). From the Tribüne, the Seat's Player goes there and the newcomer takes over the Party, as ADR 0021 has it.
- **Drag:** a taken Seat is a target like a free one (Ziel: 3 px `line`, `primary`, `shadow-sm`), with its Player still in sight and the name in `on-primary`. The colour row gives way to what letting go does: `arrow-left-right` „Tauschen“, or `arrow-down` „Auswechseln“ for somebody from the Tribüne (12 / 800 `on-primary`). Both pictures glide by the drop's Flip.
- **MoveToMenu:** the taken Seat reads „Auf Slot {color}“, enabled, with „Tauscht mit {name}“ or „{name} geht auf die Tribüne“ in the reason's line. It is the way by keyboard and by a tap.
- **Words for screen readers:** over the Seat „Slot {color}: Tauscht mit {name}“ / „Slot {color}: {name} geht auf die Tribüne“; after it „{name} sitzt jetzt auf Slot {color}, {other} auf Slot {otherColor}.“ / „…, {other} auf der Tribüne.“
- **A board that changed meanwhile:** nobody moves, both pictures go back, and a toast says „Auf dem Spielbrett hat sich gerade etwas geändert. Schau es dir nochmal an.“
- **The Activity feed** has one entry that names both. In the Standings each Player's row stays where it is.
- **The Proberunde** is a Teams Event whose viewer is no Host: nothing changes there.

## A · Game board
**Scope:** next · **Ref:** A1–A13

- **Props:** `GameBoard` gains `format: "teams" | "ffa"`; for `ffa`: `seats: { position: 1–8, user?: User }[]` (length = the Format's number of Players), `stands[]`, `phase`, `role`, `me`.
- **Layout:** one card „Spielbrett“ (h2 Lilita 28 / 24) · status chip right · note line (14 / 600 `ink-2`) · grid `minmax(0,1fr) 250px` (≥ md) / one column (< md), gap 16: **SeatZone** („Plätze“ + „{taken} von {n} besetzt“, `paper-2`, 2 px `line`, radius 14) and **StandsZone** („Tribüne“, `surface`). No Team zones, **no Bench** in this Format.
- **Seat grid:** ≥ md columns = n for n ≤ 5, else 4 (6 → 3 is fine too); `max-width: cols × 180px` so 2 Seats don't stretch. < md always 2 columns. Gap 14 / 12.
- **Seat** (`role="group"`-less button target, `aria-label` „Platz {colour}: {name}“ / „Platz {colour}, frei“): border `--cp-bw`, radius 14; pattern band 14; body column centred, padding 12 8, gap 6: picture 56 (≥ md) / 48 · name 14 / 800, line 18, box 36 high (2 lines max) · colour row: TeamMark 16 + colour name 12 / 700 `ink-2`.

| State | Border | Fill | Body |
|---|---|---|---|
| Frei | `--cp-bw` dashed `line` | `surface-2`, no shadow | dashed circle (`ink-2`) + `plus`, „Frei“ `ink-2` |
| Besetzt | `--cp-bw` solid `line` | `surface`, `shadow-sm` | picture + Display name |
| Eigener | 3 px `focus` | `surface`, `shadow-sm` | + „Du“ tag over the band, right 8 |
| Zu (poll, or Member while running and free) | `--cp-bw` dashed `ink-3` | `paper-2` | dashed `ink-3` circle + `lock`, „Zu“ |
| Ziel (drag over) | 3 px `line` | `primary`, `shadow-sm` | `arrow-down`, „Hier rein“, all text `on-primary` |
| Herkunft (dragging) | `--cp-bw` dashed `ink-3` | `paper-2` | picture at 30 %, name `ink-3` |

- **Status chip** (30 high, 2 px `line`, 13 / 800): „Platzwahl offen · {n} frei“ (`success`, `lock-open`) · „Platzwahl offen · alle sitzen“ · „Plätze fest“ (`paper-2`, `lock`, running) · „Platzwahl zu“ (`paper-2`, `lock`, poll).
- **StandsZone:** „Tribüne“ + count, sub „Zuschauen und Emotes. Wer keinen Platz hat, sitzt hier.“ People 40 px pictures without ring, name 12 / 700 under it (60 wide, „…“), wrap gap 12 8. Everyone without a Seat is here.
- **Player:** taps a free Seat to sit / switch while the choice is open; taps own picture → „Auf die Tribüne“. **Host:** drags anyone (pointer; < md long-press 300 ms), or opens **MoveToMenu** from a picture.
- **Drag** [A6, A12]: lifted picture `shadow-lift`, `scale 1.06`, rotate 5°, with a 30 px cursor / hand badge; origin = Herkunft; target = Ziel. Drop = Flip from the old Seat (unchanged motion). A taken Seat is no target (the bounce-back from 02 applies).
- **MoveToMenu** [A7, A13]: title „Wohin, {name}?“ with the picture. One item per Seat in position order: free → „Auf Platz {colour}“ / „Frei“; taken → „Platz {colour}“ / „Besetzt: {name}“, `aria-disabled`, mark at 45 %; then „Auf die Tribüne“ (`eye`; disabled „Ist schon hier“ when there). ≥ md popover 300 wide, items 44; < md bottom sheet, items 52. First enabled item gets focus.
- **EmoteBar place:** unchanged, `placement="board"`: ≥ md the pill directly under the board, left edge of the stage; < md the Smile button (52, fixed bottom left above the TabBar). Seats and Tribüne send alike.
- **Accessibility:** SeatZone `role="group"` „Plätze, {taken} von {n} besetzt“; each Seat's label includes the colour name, so the colour is never the only cue. Drop targets announce „Platz Gelb, frei“.
- **Motion:** as GameBoard today (wake `dur-fast`, Flip on drop, bounce-back). Reduced: no lift scale.

## B · The Party's row
**Scope:** next · **Ref:** B1–B6

`PartyRow`: `[rank disc] [picture] [name + tags] [points]`, gap 10, `min-height` 52 (Standings) / 42 (Round card), `role` per list (`<ol>`, `<li aria-label>`).

- **Rank disc:** 32 (Standings) / 26 (Round card, ceremony rows), 2 px `line`, Bungee 14 / 12. Rank 1 `primary` + `on-primary`, others `surface`.
- **Shared rank:** same number on every row of the rank (1, 1, 3) + a „=“ badge on the disc's top right (17 / 15, 2 px `line`, `surface`, Icon `equal` 10, stroke 3, `aria-hidden`). The accessible name says „Platz 2, geteilt“.
- **Leading Party's mark:** a 26 disc after the name (`primary`, 2 px `line`, 2 px offset shadow, `trophy` 14, `title` „Führt“), on **every** row on rank 1 of the Standings (a shared lead marks both). Not on the Round card (that is one game, not the lead).
- **Standings** (SidePanel tab „Tabelle“ ≥ md; first card of the „Tabelle“ tab < md): head „Tabelle“ Lilita 24 + „Nach Runde {n} von {total}“. Picture 36. Points Bungee 18.
- **Round card:** every place with picture 28 and „+{points}“ (Bungee 13). ≥ md two columns, **read down** (`grid-auto-flow: column`, rows = ⌈n / 2⌉); n = 2 one column. < md the first 3 places + a 44 px pill „Alle {n} Plätze“ (`aria-expanded`, disclosure motion from 18-notizen); n ≤ 3 shows all.
- **Spielverlauf:** round disc 30 · game 15 / 800 + „Runde {n}“ · winner block: `trophy` 15 + picture 28 + name. Several on Place 1: pictures stacked (−8 px, no symbol badge, ring kept) + „{k} gleichauf“; the names are in the row's accessible name. ≥ md the winner sits in a third column (max 260); < md under the game.

## C · Result entry
**Scope:** next · **Ref:** C1–C6

- **Row** (2 px `line`, radius 12, `surface`): ≥ md 56 high: grip 20 · Place disc 32 · picture 36 · name · „+{points}“ (36 wide, `ink-2`) · Score 96 · ↑ ↓ 44. < md 52 high: Place 30 · picture 32 · name · Score 52 · ↑ ↓ 44 (name keeps ≈ 118 px at 390). First ↑ and last ↓ `aria-disabled` (dashed `ink-3`, `paper-2`).
- **gleichauf joint** between two rows (gap 20 ≥ md / 16 < md): `role="switch"` pill 22 high, left under the Place discs; ≥ md „= gleichauf“, < md „=“ only; hit area 44 high centred on the gap. Off: dashed `line`, `surface`, `ink-2`. On: solid, `primary`. On = both rows show the better Place with the „=“ badge, the next Place skips (2, 2, 4) and both get the better Place's points.
- **Score:** optional, free text (time or number), decoration only, as today. Empty shows „–“ in `ink-3`.
- **Footer:** „Punkte: Linear 7 · 6 · … · 0“ (13 / 700 `ink-2`) + **Ergebnis speichern** (`primary`, 52). < md the button is full width.
- **Phone fit:** 56 header + 8 × 52 + 7 × 16 + help + footer ≈ 760 ≤ 844 (C4). No scrolling with 8 Players.
- **Desktop / mobile:** ≥ md a stage card, max 760, centred. < md full screen with header „Ergebnis eintragen“ + close.
- **Motion:** row reorder Flip 0.62 s spring (unchanged). Joint on/off `dur-fast`.

## D · Veto
**Scope:** next · **Ref:** D1–D9

- **Rule (brief):** each Player has **1 veto for the whole Session**; max 1 per Party per drawn game (= 1). A veto spent in an earlier Round is public.
- **Tiles** (`role="list"`, one per Player): border `--cp-bw`, radius 14, band 10 in the Seat colour, body: picture 40 (≥ md) / 32 · name 14 / 800 (2 lines ≥ md, 1 line < md) + state line 12 / 700. Grid ≥ md columns = n ≤ 5 ? n : 4, max cols × 250; < md 2 columns (8 = 4 rows).

| State | Line | Look |
|---|---|---|
| Geheim (others, before 0:00) | „Geheim“ + big „?“ | `surface` |
| Own, running | „Noch kein Veto“ / „Dein Veto ist drin“ | 3 px `focus` |
| Kein Veto mehr (spent earlier) | „Kein Veto mehr“ | dashed `ink-3`, `paper-2` |
| Veto (after reveal) | „Veto eingelegt“ / own „Dein Veto“ + stamp „VETO“ (top right over the band, −8°) | `surface` |
| Kein Veto (after reveal) | „Kein Veto“ / own „Kein Veto von dir“ | `paper-2` |

- **Bar:** ≥ md fixed at the stage bottom (`layer-veto`): game Lilita 26 · timer Lilita 44 + 110 px progress · hold button 400 × 56 + hint. < md above the TabBar: game + timer row, hold full width 52, hint.
- **Hold button + texts, Du form** [D9]: Bereit „Veto halten“ · „1 übrig“ / „Halt 1 Sekunde gedrückt. Du hast 1 Veto für die ganze Session.“ · Halten „Halten …“ / „Weiter halten … Loslassen bricht ab.“ · Eingelegt „Dein Veto ist drin“ / „Die anderen sehen es erst beim Aufdecken.“ · Verbraucht „Dein Veto ist schon weg“ / „Du hast es in Runde {n} eingelegt ({game}).“ · Zeit um „Zeit abgelaufen“ / „Alle Vetos sind aufgedeckt.“ · Vorher „Startet, sobald das Spiel feststeht“.
- **Outcome** (`role="status"`): own counted „Dein Veto und das von {names}: {game} fliegt vom Rad. Es wird neu gedreht.“ (only yours: „Dein Veto zählt: …“) · others „Veto von {names}. {game} fliegt vom Rad. Es wird neu gedreht.“ · none „Kein Veto. {game} wird gespielt. Viel Glück!“
- **Motion:** unchanged (04-motion § Veto): tile flip stagger 0.08 → 8 tiles = 0.98 s.

## E · Award ceremony
**Scope:** next · **Ref:** E1–E10

- **One Winner:** one card: band 22, **picture 120** (ring 5 + line, symbol badge 41), name Lilita 34 (≥ md) / 30, 2 lines, balanced; points Bungee 32 / 28 + „Punkte“; stamp „SIEGER“ top right. Rows of everyone else beside it (≥ md, 340 wide) or below it (< md, rows 38). Card 320 / 334 wide.
- **Tie of 2:** cards 250 (≥ md) / 150 (< md) with picture 96 / 72, joined by „=“ (40 / 28), under the shared plate „Platz 1“ + „UNENTSCHIEDEN“ (12-siegerehrung). Rows beside (≥ md), chips below (< md).
- **Tie of 3:** cards 220 / 160 with picture 80 / 56. ≥ md one row with „=“; < md 2 + 1, no „=“. The rest as chips (picture 24 without badge, name max 110, Bungee points).
- **Everyone on Place 1:** no rows, no chips [E5, E10]. Headline „Unentschieden!“, sub „… Beide gleichauf, je {p} Punkte“.
- **What changes vs. Teams:** no member avatars pop in (a Party is one person). The member step (`members`, plate + 0.45) becomes the **picture pop**: `scale 0 → 1, y 18 → 0`, 0.4 `back.out(2)`, per Winner left → right, stagger 0.2. Trophy run, hops, stamps, confetti, Compibert: unchanged. Reduced: end frame.
- Headline: „Gewonnen!“ (not „{name} gewinnt“: a 32-character name does not fit a banner); the name is on the card. Own Win: „Du“ tag on the card.
- **Accessibility:** live region „{name} gewinnt mit {p} Punkten.“ / the tie sentences from 12 with Display names.

## F · Share image
**Scope:** next · **Ref:** F1–F6 (always light; 50 %)

14-share-image unchanged in structure; Players in place of teams:
- Winner panel (k = 1) and tie bands fill with the Winner's **Seat** hex; mark on colour as before; name = Display name. Name tiers for k = 1, wide: ≤ 10 chars 96 / 1 line, ≤ 20 80 / 2 lines, longer **50** / 2 lines (was 56; a 20-character line fits 528 px at 50). Square: 112 / 92 / **60**.
- Standings rows: place · TeamMark of the Seat · Display name · points; head right „{n} Leute“ (was „{n} Parteien“); more row „+{n} weitere“.
- Game stripes: the winning Players' Seat colours.
- **No Profile pictures** in the image (see Decisions). Bands with a long name cut with „…“ (Line).

## G · Setup, Format step
**Scope:** next · **Ref:** G1–G6

- RadioCardGroup: **Alle gegen alle** (`user`, „Jede Person spielt für sich. 2 bis 8.“) · Teams · Turnierbaum (locked). < md the selected card carries the info button (44) that opens „So läuft's“.
- With Alle gegen alle: **one** NumberStepper „Wie viele spielen mit?“, help „2 bis 8. Jede Person bekommt einen Platz.“, value Bungee 30. At 2 minus is `aria-disabled` + „Weniger als 2 geht nicht.“; at 8 plus + „Mehr als 8 gehen nicht.“ No Team size, no Team count.
- Preview „So sieht das Spielbrett aus“: one mini Seat per Player (dashed, band 10, TeamMark 18 + colour name), ≥ md `repeat(auto-fill, minmax(96px,1fr))`, < md 4 columns. Summary „{n} Plätze · jede:r spielt für sich“.
- InfoSheet copy: see Copy keys.

---

## Copy keys
```
setup.format.ffa.name        Alle gegen alle                       (changed; was „Jeder gegen jeden“)
setup.format.ffa.desc        Jede Person spielt für sich. 2 bis 8.
setup.format.ffa.count       Wie viele spielen mit?
setup.format.ffa.countHelp   2 bis 8. Jede Person bekommt einen Platz.
setup.format.ffa.min         Weniger als 2 geht nicht.
setup.format.ffa.max         Mehr als 8 gehen nicht.
setup.format.ffa.less        Eine Person weniger
setup.format.ffa.more        Eine Person mehr
setup.format.ffa.preview     So sieht das Spielbrett aus
setup.format.ffa.summary     {n} Plätze · jede:r spielt für sich
setup.info.ffa.title         Alle gegen alle                       (changed)
setup.info.ffa.how           Jede Person spielt für sich und sucht sich einen Platz auf dem Spielbrett. Nach jedem Spiel bringst du als Host alle in die richtige Reihenfolge, die Punktetabelle verteilt die Punkte. Wer am Ende die meisten hat, gewinnt.   (changed)
setup.info.ffa.warn          Jede:r hat 1 Veto für die ganze Session. Bei vielen Leuten lohnt sich eine Punktetabelle, die gute Plätze stärker belohnt.   (changed)

board.seats                  Plätze
board.seatsCount             {taken} von {n} besetzt
board.seatsAria              Plätze, {taken} von {n} besetzt
board.seat                   Platz {color}
board.seatTaken              Platz {color}: {name}
board.seatFree               Platz {color}, frei
board.seatClosed             Zu
board.free                   Frei                                  (existing)
board.dropHere               Hier rein                             (existing)
board.standsSubFfa           Zuschauen und Emotes. Wer keinen Platz hat, sitzt hier.
board.chip.open              Platzwahl offen · {n} frei
board.chip.full              Platzwahl offen · alle sitzen
board.chip.fixed             Plätze fest
board.chip.closed            Platzwahl zu
board.note.ffaSeated         Du sitzt auf {color}. Tipp auf einen freien Platz, um zu wechseln. Das geht, bis die Session startet.
board.note.ffaPick           Such dir einen freien Platz. Seine Farbe ist dann deine.
board.note.ffaFixed          Die Plätze stehen seit dem Start und bleiben fürs ganze Event. Nur der Host kann noch tauschen.
board.note.ffaPoll           Die Platzwahl öffnet, sobald der Termin steht. Bis dahin sitzt du auf der Tribüne.
board.note.ffaHost           Als Host setzt du alle um: ziehen, oder ein Bild wählen und „Verschieben nach …“.
board.whereTo                Wohin, {name}?                        (existing)
board.moveToSeat             Auf Platz {color}
board.seatOccupied           Besetzt: {name}
board.moveToStands           Auf die Tribüne                       (existing)
board.reason.already         Ist schon hier.                       (existing)
board.movedSeat              {name} sitzt jetzt auf {color}.
board.reason.lostSeat        {name} war schneller. Platz {color} ist weg.

common.you                   Du
table.lead                   Führt
table.shared                 Platz {n}, geteilt
table.after                  Nach Runde {n} von {total}            (changed: „Runde“ for the Round wording)
round.allPlaces              Alle {n} Plätze
history.tied                 {k} gleichauf
result.scoreLabel            Score {name} (optional)               (changed: {team} → {name})
result.up                    {name} einen Platz hoch               (changed)
result.down                  {name} einen Platz runter             (changed)
result.tiedWith              {name} gleichauf mit {above}
result.helpShort             Halten und ziehen oder die Pfeile. „=“ verbindet zwei Plätze. Scores zählen nicht.
result.points                Punkte: {table}

veto.secret                  Geheim
veto.none                    Kein Veto
veto.noneLeft                Kein Veto mehr
veto.cast                    Veto eingelegt
veto.mine                    Dein Veto
veto.mineNone                Kein Veto von dir
veto.mineOpen                Noch kein Veto
veto.mineSealed              Dein Veto ist drin
veto.mineGone                Dein Veto ist schon weg
veto.left1                   1 übrig
veto.holdHelpFfa             Halt 1 Sekunde gedrückt. Du hast 1 Veto für die ganze Session.
veto.holding                 Weiter halten … Loslassen bricht ab.
veto.sealedHelp              Die anderen sehen es erst beim Aufdecken.
veto.goneHelp                Du hast es in Runde {n} eingelegt ({game}).
veto.timeUp                  Zeit abgelaufen
veto.outMine                 Dein Veto zählt: {game} fliegt vom Rad. Es wird neu gedreht.
veto.outMineAnd              Dein Veto und das von {names}: {game} fliegt vom Rad. Es wird neu gedreht.
veto.outOthers               Veto von {names}. {game} fliegt vom Rad. Es wird neu gedreht.
veto.outNone                 Kein Veto. {game} wird gespielt. Viel Glück!

ceremony.won                 Gewonnen!
ceremony.sub                 {event} · {n} Spiele · {people} Leute
ceremony.live                {name} gewinnt mit {p} Punkten.
share.people                 {n} Leute
share.more                   +{n} weitere
```
`{color}` = `team.colors.{position}`. `{names}` joins with „, “ and „ und “. Tie keys of 12-siegerehrung stay; their `{names}` are Display names.

## Decisions
1. **The colour belongs to the Seat.** Position 1–8 gives colour, symbol, pattern; sitting takes them, moving changes them. The colour name is the Seat's name („Platz Gelb“), so no Party ever needs a word of its own.
2. **Ring + symbol in rows, pattern from tile size up.** Colour is never alone; the pattern needs ≥ 10 px of band to read.
3. **One zone, no Bench.** A substitute in this Format is just someone on the Tribüne; Seats = the configured number of Players.
4. **Shared = same number + „=“.** For rank and Place alike; the Leading Party's mark sits on every row on rank 1.
5. **Round card reads down** in two columns on desktop and folds to 3 on a phone.
6. **Arrows on the phone too.** 2 × 44 px keeps every row operable without drag; eight rows still fit 844.
7. **The ceremony headline is „Gewonnen!“**, the Winner's name lives on the card (long names).
8. **No Profile pictures in the Share image.** It leaves the app and is posted elsewhere; the mark + Display name identify the Player, and Satori keeps no round shape but the mark.
9. **No new token.**

## Open questions → issues to file
Answered here: Bench in this Format (none, 3), where the Leading mark goes (4), Round card at 8 (5), phone reorder (6), Share pictures (8), format name („Alle gegen alle“).

To file:
1. **Implement the free-for-all board** (`SeatZone`, `Seat`, MoveToMenu seat items), `PartyRow`, the Result-entry and Veto changes, the ceremony picture pop and the Share image names. Label: next.
2. **Start with free Seats?** Can the Host start a Session while a Seat is empty (fewer Players than configured), or must every Seat be taken like „all Teams equal“? The reference shows A4 full. If allowed, an empty Seat while running = „Zu“ and is skipped in Result entry. Label: question.
3. **Display name limit.** The reference uses 32 characters; the server limit is not written down. Rows cut with „…“ at any length, Seats and cards at 2 lines. Label: question.
4. **Rename „Jeder gegen jeden“ → „Alle gegen alle“** in `de.json` (`setup.info.ffa.title` and wherever the Format is named, incl. game library „Spielmodus“ tags). Label: next.
5. **Should the Share image carry pictures** when a User allows it (a Profile setting)? This hand-off says no. Label: question.
6. ~~**Seat swap by the Host** onto a taken Seat (swap two Players) instead of „Besetzt“. Not designed. Label: post.~~ Built in 0.38 (#1120), see „The Host's swap“ at the top.
