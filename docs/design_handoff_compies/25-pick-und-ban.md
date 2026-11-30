# 25 Pick & Ban

Pick & Ban on today's Event page stage, plus its setup. Same format as `02-components.md`. Ref: `Pick und Ban.dc.html`, frame ids in brackets. `?sec=A…H|all` shows one part (default A, `all` is slow), `?sec=B3` one frame; `?theme=light|dark|both` (default light); `?fmt=teams|ffa`, `?n=2|8` and `?role=chose|mate|open|stands|hostOut|hostIn` force format, number of Parties and viewer on every frame that allows it. **Replaces the earlier `25-pick-und-ban.md` and screen 13 (`App Spielrunde ?s=pickban`) entirely**: no coin flip, no snake order, no Play order, no „Ban auslassen“.

Every name, picture and game in the reference is made up (initials on a tint, covers = decor colour + initials).

**New tokens: none.** **New Compibert art: none** (the little Glücksrad hub is today's `compibert-head.svg`). **New sounds: none.**

Words: *Party* = a Team, or one Player in Alle gegen alle (2 to 8). A Team or Slot without a Player does not count. *Turn* = one **Bann-Zug** or **Pick-Zug**; never „Runde“. *Open game* = in the pool, not banned, not waiting, not started. *Waiting pick* = picked, not started. *Places* = number of games − started games − waiting picks (never below 0). *Chooser* = the Player whose hold chose for their Party.

## Where the app differs from this export (2026-11-30)

The export below is as it was handed over. Where it and this section differ, this section holds. The spec (#1066, with the decisions made at the start of the build) holds for rules, the export for the look.

**Decided by the operator:**

- **Activity feed** (§ ActivityFeed, H1): one entry per Party's ban or pick, written at the reveal, the pick's entry saying when the draw did not take it, and the entry for „Herausnehmen“. Not built: lines for a started, cancelled or discarded turn, for a late Party and for a drawn place, and one line naming several Parties.
- **Who counts** in a turn is as Open question 3 answers it.

**Settled by the spec, the build's decisions and the code:**

- **Coin flip:** it stays as in every mode, with its copy (`coin.*`) and its place in the dock. § Removed does not apply to it. Pick & Ban has no starting Coin flip.
- **Options the mode lacks** (§ ModeStep) are not kept: a sent Veto allowance or Handicap is refused, one carried over by a change of mode is dropped, and a Hidden wheel and Loser's Advantage are refused. The same holds for a turn time in another mode and a Veto time in a mode without Vetoes. The locked rows are the look.
- **Veto-Zeit** belongs to every mode with Vetoes, Host pick too. It replaces the fixed 30 seconds after the Clip, after a skip and for a game without a video. A running window keeps its end, and a skip in it uses that window's own time. A card without a video in a draw with no window keeps its 30 seconds.
- **While the places are drawn** the page locks the waiting picks' actions and the dock as drawn here; the server refuses them only while a turn runs.
- **„Letztes Spiel“** is one action of the Host: it raises the Game count and spins. Until that game has its Result, also after it was put back, no turn starts and no waiting pick is offered; the Host spins again or sets a game. Without a game left the Host sets one or finishes the Tie.
- In this mode the Pick & Ban block replaces the stage's Tie notice.
- **Words** follow the app: „Nächstes Spiel setzen“ (here „Spiel direkt setzen“), „Zurücklegen“ („Spiel zurücklegen“), „Glücksrad“ („Lucky Wheel“). The keys live in the app's namespaces (`dock.*`, `nextGame.*`, `veto.*`, `setup.mode.*`, `setup.info.*`, `activity.<name>` flat and so on), not under the names in § Copy keys.
- **Components** are the app's: `StepMode` (`ModeStep`), `StepPool` (`PoolStep`), `LuckyWheel` and `WheelDisc` (`GameWheel` / `WheelStage`). No `PickBanBoard` was built before, and the app's `SettingsRow` belongs to the profile.
- **Sounds:** no new ones. `veto-clock`, `veto-drumroll` and `wheel-tick` are reused where § 04-motion addition names them. `pb-turn`, `pb-ban`, `pb-pick` and `ui-hold-done` do not exist: those moments stay silent.

**The setup as built (#1071):**

- The Pick & Ban card has no rule chip „2 bis 8 Parteien“: every mode takes 2 to 8 Parties, and the Format step says so already. `RadioCardGroup` has no `rule`.
- „So wird gespielt“ is the info box's disclosure in `StepMode`, its five lines in `setup.mode.pickBanHow.*` (`PickBanHowList`). On the Event page `HowWePlayCard` shows the same lines under its rows; the Auswahl row reads „Pick & Ban · 60 s pro Zug“, in the „Fertig“ summary too. The stepper's info column keeps its own text for the mode (`setup.info.pickBan`), as every mode has one.
- The options are built as the frames G1 and G2 draw them, where they say more than § ModeStep: their own box (`role="group"`, the kicker „Pick & Ban“), each option a card (`ModeOptionRow`, not `SettingsRow`) with title and help on the left and the control on the right, 2 columns from md up and 1 on a phone. „Zeit pro Zug“ has the range line „15 bis 180 s“ under its stepper; the stepper is the app's `NumberStepper`. „Pool vorher zeigen“, „Vetos“, „Handicap“, „Pseudo-Games“ and „Loser’s Advantage“ are locked cards: dashed `ink-3` on `paper-2`, `aria-disabled`, the lock before the reason, the switch dashed (the `ToggleSwitch`'s disabled track; an on switch keeps its knob to the right). „Loser’s Advantage“'s reason says „Glücksrad“. The other modes keep their options box as it was.
- The pool warning (G3) replaces the setup's „Wird knapp.“ hint in this mode: it counts only the Game count, no Vetoes and no possible last game of a Tie.

**The turns on the stage as built (#1069):**

- **The block** is `PickBanBlock` in the `AufholjagdBlock` shell, which gained a quiet pill (`pillTone: paper`, „Zeit pro Zug: 60 s“, „8 offen“); „Aufgedeckt“ keeps the ink pill. The title is announced by the shell's polite status („Pick & Ban · Bann-Zug: Bannt ein Spiel“) once per change, not by `aria-live` on the h2, as in 24. A face swaps its body at once; the title fades in (the shell's swap) and the page's group glides the blocks below.
- **The stage's order** is the hand-off's in every state: a Pick & Ban stage counts no moments, so no block rises to the top after a Result, a set game or a Countdown (decision 5). The block sits right under „Läuft aktuell“.
- **„Offene Runden“** is the app's „Läuft aktuell“. Its status line is a thin card under the heading, with „Spiel n von N“ at its right end, while a turn runs or no Round is open; a running game keeps its Round card (and its „Ergebnis eintragen“) as in every mode, so the line of a running game is not built.
- **The clock** is the block's own, not `VetoWindow` (a Veto card): the same `m:ss`, `role="timer"`, number and bar hot in the last ten seconds with VetoWindow's pulse; the bar steps ten times a second, not every frame. Screen readers hear 30, 10 and 5 seconds left.
- **The cards** of a running turn are the stage's own (cover, name, players), not the library's `GameCard`: a game has no play time, so no minutes. The hold is 44 px on every width (`HoldToConfirmButton` size `dock`), with the new `quiet` look for `tone: calm`; its hint is in its accessible name. A hold that a teammate's choice overtakes fades out with the others instead of draining first; the toast „Jemand von euch war schneller.“ comes only when a hold was pressed at that moment.
- **A Party seated after the turn started** (decision 1) is not designed: its tile reads „Ab dem nächsten Zug · zählt noch nicht“ for everyone, and its Players read the notice „Ihr seid ab dem nächsten Zug dabei. In diesem Zug seht ihr so viel wie die Tribüne.“ („Du bist …“ in Alle gegen alle).
- **„Letzter Zug“** is one sentence for any number of games and Parties: „Letzter Zug: Bann-Zug. Mondbasis Mia ist raus, gebannt von Wilde Gurken und euch.“ / „… wartet jetzt aufs Spielen, gepickt von …“, the viewer's own Party as „euch“ / „dir“ (the export's „haben es beide gewählt“ needs a verb for the own Party and holds for two Parties only). Without a game: „Kein Spiel ist raus.“ / „Kein Spiel wartet neu.“; a reveal without a pick reads „Nichts gepickt“.
- **The reveal's stamp** lands on the row's „Raus“ pill (the rows carry no stamp of their own).
- **The mini Glücksrad** is `MiniWheel` on the Lucky Wheel's math (`sliceSpans`, `wheelAngle`, `finalAngle`), not a size of the Show-Rad's `WheelDisc`, whose band, bulbs and flapper the mini wheel does not have. Its fills are the wheel's fixed stage colours in the decor cycle, the last of 5, 9 … taking the third. The draw is played from the server's order and the reveal's instant (`drawFrame` in `app/utils/rounds/pick-ban-stage.ts`): the first spin 1.5 s after the reveal, each spin 2.4 s (`dur-epic`), 1.5 s from a stop to the next spin (the slice leaves in 0.3 s + 0.6 s, then `dur-slower`), each spin turning on from where the last one rested; reduced motion turns the calm 1.2 s to the same stop. The reveal holds 10 s after its last place, or after the reveal without a draw.
- **Sounds:** a running turn's end has the Veto window's `veto-clock` and `veto-drumroll` and no hit at the end; the draw ticks `wheel-tick` where its slices' edges pass the pointer (the mini wheel has no pins). They come with a group of their own (`pickBan`), files no new.
- **The dock:** „Session beenden“ stays in the pill beside the starts and beside „Zug abbrechen“ (a hold never waits in Mehr), so the pill is „Picken starten · Bannen starten · Session beenden“. „Ergebnis eintragen“ stays on the Round card. A blocked start shows its own short reason in the bubble (the primary's) and its toast; the combined „Picken: … · Bannen: …“ line is not built. „Bann-Zug läuft · 0:42“ counts down four times a second. „Spiel starten“ and the waiting picks are #1070's.
- **The cancel's confirm** is the app's `ConfirmModal` with a hot icon and button (480 px wide). The toast after a cancel is an info toast for everyone who saw the turn run; a load says it in the calm block's notice only.
- **A Session ended during a turn** shows the notice as an info `NoticeBanner` under the Head, between Sessions and after the last, while that turn is the latest.

**The Veto time as built (#1123):**

- „Veto-Zeit“ is a card as G4 draws it (`ModeOptionRow`, the help on the left, the `NumberStepper` with the range line „15 bis 180 s“ on the right), in the box of the other modes below „Vetos pro Partei“ and the Handicap, under Host-Wahl too; the note „„Veto-Zeit“ gibt es in jedem Modus mit Vetos …“ follows it. The rest of that box stays as it was, so „Vetos pro Partei“ is no card and there is no 2-column grid. The settings editor never locks it, also not while a game is drawn.
- „So wird gespielt“ and „Fertig“ have the row „Veto-Zeit“, „30 s nach dem Clip“, after „Vetos“; the info column's texts of the modes with Vetoes name the draft's time.
- `VetoWindow` has one bar over the whole window and no labels under it, so the export's „Clip, 30 s“ and „Bedenkzeit, {n} s“ (`veto.bar.think`) are not built. The clock and the bar read the window's stored end, so they follow the Veto time as they are.

**Playing the picks as built (#1070):**

- **WaitingPicks** is `PickBanWaiting`, a region of its own in the block's look (icon disc, kicker, the two pills, h2), not the `AufholjagdBlock` shell, which has one pill. An item shows cover, name and players: a game has no play time, so no minutes. „Pick von euch und Rote Socken“ names the viewer's own Party „euch“ / „dir“; the item's label names every Party.
- **„Neu“** lasts 10 s from the reveal, or for a drawn pick from its place's stop. The result row's Flip into the waiting card is not built (two blocks): the card arrives with the app's enter motion and its „Neu“, which fades out `dur-base`.
- **„Spielen“ / „Herausnehmen“:** the card fades `dur-base` `ease-in` and the others glide as the Round cards do (`CARD_REFLOW_CLASS`), no height collapse; reduced motion: at once. Locked (dashed, `aria-disabled`, the lock line) while a turn runs or the places are drawn; a set the read refuses otherwise (the Game count is reached) locks „Spielen“ alone, its reason as the line. While the game that decides a Tie is to be played the actions are gone and the line reads „Erst wird das Spiel gespielt, das den Gleichstand entscheidet.“ The confirm is the app's `ConfirmModal`, hot, with „Zurück“.
- **More picks than games left** with none left at all reads „Alle 5 Spiele sind gestartet. Die wartenden Picks werden nicht mehr gespielt.“
- **The dock:** while picks wait the pill is „Spiel starten · Picken starten · Session beenden“ and „Bannen starten“ waits first in Mehr: the pill holds three and the Session's hold never waits in Mehr. While a turn runs or the places are drawn, „Spiel starten“ waits in Mehr, locked. „Ergebnis eintragen“ and „Spiel zurücklegen“ stay on the Round card (#1069).
- **NextGamePicker** has no `source`: `waiting` lists the waiting picks (tag „Wartet“) before the open games (tag „Offen“, heading „Offene Spiele: n“), and `waitingOnly` is „Spiel starten“ (frame D1). It is the app's `AppSheet` on every width. While the game that decides a Tie is to be played no pick is offered: the sheet lists every game left as the pool.
- **„Letztes Spiel“ in the dock** keeps the app's Tie layout: „Unentschieden“ (the hold) is the primary and „„Letztes Spiel“ drehen“ sits beside it, not the hand-off's primary „Letztes Spiel drehen“ with „Spiel direkt setzen“. Once pressed, until the game has its Result, the primary is „„Letztes Spiel“ drehen“ with „Nächstes Spiel setzen“ beside it: after a put-back the Host spins again or sets a game.
- **Without a game left** (Open question 6) the button reads „Letztes Spiel hinzufügen“ with „Kein Spiel mehr im Pool. Danach setzt du das letzte Spiel direkt.“: it raises the Game count without a spin, since a set needs a free place; the face then says „Kein Spiel mehr im Pool. Setz das letzte Spiel direkt.“
- **The face `lastGame`** stays from the Tie until the deciding game has its Result. Its spin is the Glücksrad's server spin (6 to 10 s after its lead, as the Lucky Wheel's), played on `MiniWheel` as a place of the draw, not `dur-epic`; the caption pill reads „Letztes Spiel“, „Das Rad dreht …“, then „Gezogen“ with the line „Das Glücksrad hat {game} gezogen. Es startet mit seinem Clip, ohne Veto-Fenster.“ A game the Host set directly reads „{game} ist das letzte Spiel.“ The tied Parties are named by their names. Between Sessions there is no Pick & Ban block, so the stage's Tie notice stays there.
- **„Offene Runden“** has the tie line „Letztes Spiel“ / „Sanne dreht das Glücksrad.“ while no Round is open.
- **The live pool warning** (Open question 7) is the app's `PoolWarning` notice („Wird knapp.“, Host only) with the mode's words: „Frei sind noch 3 Plätze, offen sind nur noch 2. Fehlende Spiele setzt du direkt.“

**Open questions answered:**

- **1:** no more than 8 Parties can exist; Alle gegen alle has at most 8 Slots.
- **2:** the chooser is never shown after the reveal; who chose is deleted then.
- **6:** as answered there, and see „Letztes Spiel“ above.
- **7:** yes, the Host's pool warning says when the open games no longer cover the places left.
- **9:** no „Tiebreaker“ copy, `tiebreaker.*` key or setup step is left.
- **10:** the action is „Zurücklegen“.
- **11:** the listed events are not built. A room message carries no timed instant and no game data except `activity.added` (ADR 0013, amendment 2026-11-05); pages read the Event again.
- **12:** `02-components.md` and `03-screens.md` § 13 point here.

## Index
- [`EventPage`](#eventpage-change) changed (stage order)
- [`PickBanBoard`](#pickbanboard-rebuilt) rebuilt (calm · turn · reveal · draw · Letztes Spiel)
- [`PickBanTile`](#pickbantile) new (one Party in a turn and in the reveal)
- [`WaitingPicks`](#waitingpicks) new (block „Warten aufs Spielen“)
- [`GameCard`](#gamecard-change) changed (`hold`, `badge`)
- [`HoldToConfirmButton`](#holdtoconfirmbutton-change) changed (`tone: calm`, Party lock)
- [`GameWheel` / `WheelStage`](#gamewheel--wheelstage-change) changed (`size: mini`, place draw)
- [`VetoWindow`](#vetowindow-change) changed (timer reused; `Veto-Zeit`)
- [`HostDock`](#hostdock-change) changed (action sets)
- [`NextGamePicker`](#nextgamepicker-change) changed (`source: waiting`, tags)
- [Dialogs and toasts](#dialogs-and-toasts)
- [`ModeStep` / `RadioCardGroup` / `SettingsRow`](#modestep-change) changed
- [`PoolStep`](#poolstep-change) changed (hint)
- [`ActivityFeed`](#activityfeed-change) new entries
- [Removed](#removed)
- [04-motion addition](#04-motion-addition)
- [Copy keys](#copy-keys)
- [Decisions](#decisions)
- [Open questions](#open-questions)

---

## EventPage (change)
**Ref:** A1–F5

Selection mode `pickBan`: there is no Lucky Wheel on the stage. **PickBanBoard** holds its place and changes face; **WaitingPicks** sits right under it for the whole Session.

- **Order** (every state, desktop and phone): Head · Offene Runden · **PickBanBoard** · **WaitingPicks** · Tabelle · GameBoard · [EventSessions | HowWePlayCard].
- **Offene Runden** stays thin and in place. Lines: turn „Bann-Zug läuft“ / „Noch 0:42, dann wird aufgedeckt.“ (+ „Würfelwerk läuft weiter.“) · draw „Das Glücksrad zieht“ / „Platz 2 von 3, dann geht’s weiter.“ · running game (existing) · calm „Spiel 2“ / „Sanne startet ein wartendes Spiel oder einen Zug.“ / „… den nächsten Zug.“ · tie „Letztes Spiel“ / „Sanne dreht das Glücksrad.“ `{host}` → „Du“ for the Host.
- **Desktop ≥ 980:** stage max 1100, gap 22, SidePanel 340 (Aktivität). **Phone:** padding 16 14, bottom 160 so crown and TabBar never cover the last block. Nothing new is fixed to the bottom: holds live on the cards.
- Face changes reflow the stage with Flip (`dur-slow`, `ease-out`; reduced: instant).
- HowWePlayCard „Auswahl“ row: „Pick & Ban · 60 s pro Zug“.

## PickBanBoard (rebuilt)
**Scope:** 1.0 · **Ref:** A1–C6, D5, E1–E2, F4–F5

One `role="region"` block. Shell as AufholjagdBlock (24): icon disc 40 · kicker 12 / 800 caps · pills 24 · h2 Lilita 32 desktop / 28 phone (`aria-live="polite"`) · text 15 / 600 ink-2. Padding 20 22 / 16.

- **Props:** `face: calm | turn | reveal | lastGame`, `parties: { id, name, team, members: UserRef[], counts: boolean }[]`, `pool: { id, name, cover, players, minutes }[]`, `open: id[]`, `banned: id[]`, `waiting: id[]`, `gamesTotal`, `started`, `turn?: { id, kind: ban | pick, endsAt, durationS }`, `mine?: { partyId, state: open | chosen | chosenByMate, gameId? }` (Party-scoped, see events), `reveal?: { kind, choices: { partyId, gameId | null }[], draw?: { places, order: id[], step } }`, `lastTurn?: { kind, summary }`, `cancelled?: { kind, by }`, `role: player | stands | host`, `isHostInParty`, `format: teams | ffa`, `host: { name, isMe }`, `blocked: { ban?: full | few | none, pick?: full | none }` (computed on the server, sent to the Host). Emits `startTurn(kind)`, `choose(gameId)`, `spinLastGame()`.
- **Emphasis:** a Party that must act now = 3 px line + `shadow-card`, icon disc `hot` (ban) / `primary` (pick). Reveal / Letztes Spiel = 3 px + `shadow-card`. Everyone else = `bw` line + `shadow-sm`, icon disc `paper-2`.

### face `calm` [A1–A7, C6, E2]
- Kicker „Pick & Ban“ · pill „Zeit pro Zug: 60 s“ · title „Der Pool liegt bereit“ (before the first turn) / „Kein Zug läuft“ / „Alle Plätze sind belegt“ · text „Sanne startet den ersten Zug, Bannen oder Picken, wann es passt. Bis dahin könnt ihr in Ruhe über den Pool reden.“ / „… den nächsten Zug, wenn ihr so weit seid.“ / „Jedes Spiel der Session hat seinen Platz. Es gibt keinen Zug mehr, jetzt wird gespielt.“
- **Counts** (4 columns desktop / 2 phone, min 56): Bungee 26 number + label + sub: „Offen · im Pool“, „Gebannt · für immer raus“, „Warten · aufs Spielen“, „Plätze frei · von 5 Spielen“ (this one 3 px, `surface`; the rest `paper-2`). Numbers animate with CpNum.
- **Letzter Zug** line (history icon) after a reveal [A3, C6]: „Letzter Zug: Bann-Zug. Mondbasis Mia ist raus, Wilde Gurken und Nacht Eulen haben es beide gewählt.“ / „Letzter Zug: Pick-Zug. Laser-Lama wartet jetzt aufs Spielen, gepickt von Nacht Eulen.“ Stays until the next turn.
- **Notice** (`paper-2`, 2 px line): Tribüne „Du schaust von der Tribüne zu. Bannen und picken können nur Parteien.“ (eye) · after a cancel [E2] „Sanne hat den Bann-Zug abgebrochen. Nichts davon zählt: Keine Wahl wird gezeigt, kein Spiel ist raus oder wartet.“ (x).
- **Host start row** (Host only, inside or outside a Party): two AppButtons 52 side by side (phone stacked): „Bannen starten“ (`hot`, ban) · „Picken starten“ (`primary`, check). Help line under each: „Jede Partei bannt ein offenes Spiel. 60 s pro Zug.“ / „Jede Partei pickt ein offenes Spiel, für 3 freie Plätze. 60 s pro Zug.“
- **Blocked** (button keeps its place: dashed `ink-3`, `paper-2`, lock icon, `aria-disabled`, reason replaces the help line, ink):
  - `full` (both): „Alle Plätze sind belegt: 5 Spiele, 2 gestartet, 3 warten.“ [A5]
  - `few` (ban): „Bannen geht nur mit mehr offenen Spielen als Parteien: mindestens 9, offen sind 7.“ [A4, A6]
  - `none` (pick): „Kein offenes Spiel mehr im Pool.“ [A6]
  - Parties = Parties with at least one Player at that moment.
- **Pool:** „Offen · 12“ + chips 38 (cover disc 28 + name), wrap. „Kein offenes Spiel mehr“ as a dashed chip when empty. Below a soft rule: „Gebannt · 3“ + dashed chips (ban icon, struck name).

### face `turn` [B1–B8, D5, E1, F2]
- Kicker „Pick & Ban · Bann-Zug“ / „Pick & Ban · Pick-Zug“ · pill „8 offen“ (ban) / „3 Plätze frei“ (pick).
- **Title + text per viewer** (`.teams` / `.ffa`):
  - Party not chosen [B3, B4, B7]: „Bannt ein Spiel“ / „Bann ein Spiel“ · „Pickt …“ / „Pick …“; „Haltet ein offenes Spiel 1 Sekunde gedrückt. Wer von euch zuerst fertig hält, wählt für alle, endgültig.“ / „Halte ein offenes Spiel 1 Sekunde gedrückt. Deine Wahl gilt endgültig.“ + „Gebannte Spiele fliegen für immer aus dem Pool.“ / „Gepickte Spiele warten danach aufs Spielen.“
  - Chooser [B1, B8]: „Du hast für euch gebannt“ / „Du hast gebannt“ (pick: „gepickt“); „Mondbasis Mia ist eure / deine Wahl, endgültig. Was die anderen wählen, siehst du, wenn der Zug endet.“
  - Teammate of the chooser [B2]: „Eure Partei hat gewählt“; „Jemand von euch hat schon gebannt. Wer und was, seht ihr, wenn der Zug endet.“
  - Tribüne, Host outside every Party [B5, B6]: „Bann-Zug läuft“; „Alle Parteien bannen gleichzeitig, jede ein Spiel. Was sie wählen und wer schon fertig ist, sieht niemand, bis der Zug endet.“ + notice (eye) „Du schaust von der Tribüne zu. …“ / „Du sitzt in keiner Partei und wählst nicht mit. Im Zug siehst du so viel wie die Tribüne.“
  - Host who plays [B7]: exactly the Player view of their Party, plus the dock.
- **Countdown** = VetoWindow timer: label „Zeit für diesen Zug“ + caption („Wer zu spät ist, geht leer aus“ / „Zu spät heißt: leer ausgehen“ for a Party that must act; „Dann wird aufgedeckt“ for everyone else) · Bungee 64 / 52 `m:ss` (`role="timer"`) · bar 16. Last 10 s: number and bar `hot`. Rendered from `endsAt − serverNow()` (04-motion § Clock sync).
- **Parties** („Parteien“ · „Aufgedeckt wird, wenn der Zug endet.“): PickBanTile per Party, grid `repeat(N, 1fr)` up to 4 then 4 columns desktop, 2 columns phone.
- **Pool:** „Was fliegt raus? · 8 offene Spiele“ / „Was soll gespielt werden? · …“. Open games only (waiting picks are not on offer) as GameCards, 4 columns desktop (6 above 8 games) / 3 phone, gap 12 / 8, cover 52 / 44.
  - Party not chosen: every card gets `hold` („Bannen“ / „Picken“), the card is `role="group"`.
  - Chooser: no holds; the chosen card 3 px + `shadow-card` + badge „Deine Wahl“ (`hot` / `primary`).
  - Everyone else: no holds, no marks.
- „Gebannt · n“ chips as in `calm`.
- **Too slow** (Teams, a teammate's hold is running when another completes): it drains, the holds vanish, toast „Jemand von euch war schneller.“ — never a name.

### face `reveal` [C1–C5]
- Kicker as the turn · pill (ink) „Aufgedeckt“. Title „2 Spiele gebannt“ / „Nichts gebannt“ / „2 Spiele warten jetzt“ / „Mehr Picks als Plätze“. Text „Alle Wahlen auf einmal. Gebannte Spiele sind für immer raus.“ / „… Welches zuerst läuft, entscheidet Sanne.“ / „6 neue Spiele, 3 Plätze frei. Das Glücksrad zieht Platz für Platz, jedes Spiel mit der gleichen Chance. Die anderen bleiben offen.“ + „Doppelt gewählt zählt einmal.“ / „Wer zu spät war, geht leer aus.“ when they apply.
- **Wahlen:** every PickBanTile flips to its result (game, „2 × gewählt“, „Keine Wahl · zu spät“, „Niemand da · zählt nicht“).
- **Results** (2 columns desktop / 1 phone, rows 60): cover 44 · name (+ ink pill „2 ×“) · marks 20 + „Gebannt von Wilde Gurken und Nacht Eulen“ · status pill: ban „Raus“ (`hot`), pick „Wartet“ (`primary`), draw „Im Rad“ (`paper-2`) → „Platz 1“ (`primary`, row 3 px) → „Bleibt offen“ (dashed row). Head „Raus aus dem Pool“ / „Wartet aufs Spielen“ / „Neue Picks“. `{party}` in „von“ → „euch“ / „dir“ for the viewer's own Party.
- **Draw** (pick, new games > places) [C4, C5]: grid `300px 1fr` desktop / stacked phone. Left: GameWheel `size: mini` (190 / 160, hub = Compibert head, pointer, caption pill „Platz 2 von 3“ / „Fertig gezogen“) with the games still in the wheel. Right: one row per place („Platz 1“ · cover 32 · game + check; current „Das Rad dreht …“ 3 px + `shadow-card`; later „Danach“ dashed) and „Im Rad · 5“ chips with the slice colour.
- **Way back** [C6]: line (clock) „Gleich geht’s zurück zur Übersicht.“ The reveal holds 10 s after the last tile / last place, then the block folds into `calm` with „Letzter Zug“. Any Host action (start a turn, play a game) ends the hold at once.

### face `lastGame` [F4, F5]
- Only when the Session ends in a Tie for place 1 after the last game. Kicker „Pick & Ban · Letztes Spiel“ · pill „5 Spiele im Rad“ · title „Gleichstand auf Platz 1!“ · text „Wilde Gurken und Nacht Eulen haben je 7 Punkte. Das letzte Spiel kommt vom Glücksrad, aus allen offenen und wartenden Spielen. Ohne Zug, ohne Wahl.“
- GameWheel `mini` with open + waiting games, chips „Im Rad · n“. Host: AppButton primary full width „„Letztes Spiel“ drehen“ + „Alle sehen den Dreh gleichzeitig.“ Others: notice (clock) „Sanne dreht gleich das Glücksrad.“ The drawn game starts with its Clip, no Veto window.
- **Accessibility (all faces):** `role="region"` + `aria-labelledby` the h2 („Pick & Ban: Bann-Zug“). Counts are text. Open-game list `role="list"` „Offene Spiele“; a card with a hold `role="group"`, hold `aria-label` „Nebelhafen bannen, 1 Sekunde halten“. Live region (polite) once per change: „Bann-Zug gestartet, 60 Sekunden“, „Noch 10 Sekunden“, „Aufgedeckt: Mondbasis Mia gebannt“, „Glücksrad: Würfelwerk bekommt Platz 1“. Timer announces 30 / 10 / 5 s (VetoWindow rule). Blocked buttons `aria-disabled` + `aria-describedby` their reason.

## PickBanTile
**Scope:** new, 1.0 · **Ref:** B1–C5

One Party in a turn or reveal. Min 92 high, padding 10 12, radius 14.

- **Props:** `party`, `isMine`, `state: secret | open | chosen | chosenByMate | result | none | empty`, `game?`, `count?` (how many Parties chose the same game).
- **Row 1:** mark 26 · name (ellipsis) · „Ihr“ / „Du“ pill on the viewer's own Party.
- **Row 2** (40 glyph + two lines):
  - `secret`: dashed `?` tile · „Geheim“ / „bis der Zug endet“. Every Party the viewer is not in, for everyone.
  - `open` (own Party, not chosen): disc `hot` / `primary` hourglass · „Noch offen“ / „Wer zuerst hält, wählt“ (Teams) · „Halte ein Spiel“ (ffa). 3 px + `shadow-card`.
  - `chosen` (chooser only): cover · game · „Deine Wahl“. 3 px + `shadow-card`.
  - `chosenByMate` (teammates): disc `success` check · „Gewählt“ / „Wer und was: am Ende“. 3 px.
  - `result`: cover · game (struck for a ban) · „gebannt“ / „gepickt“ / „2 × gewählt“.
  - `none`: disc clock · „Keine Wahl“ / „zu spät“, dashed `paper-2`.
  - `empty`: disc user · „Niemand da“ / „zählt nicht“, dashed `paper-2`, mark 45 %. In ffa the name is „Slot 8“.
- **Accessibility:** `role="listitem"`, label „Käse Turbo: geheim“ / „Wilde Gurken: deine Wahl, Mondbasis Mia“.

## WaitingPicks
**Scope:** new, 1.0 · **Ref:** A1–D5, F1

Block „Warten aufs Spielen“, always under PickBanBoard while the Session runs in Pick & Ban.

- **Props:** `items: { gameId, by: partyId[], isNew }[]`, `played: { no, gameId }[]`, `running?: { no, gameId }`, `gamesTotal`, `started`, `placesFree`, `canAct` (Host), `locked` (turn running or draw), `host`. Emits `play(gameId)`, `takeOut(gameId)`.
- **Head:** icon disc hourglass (`primary` when something waits) · kicker „Pick & Ban“ · pills (ink) „2 warten“ + (`paper-2`) „1 Platz frei“ · h2 „Warten aufs Spielen“ · text „Sanne entscheidet, welches Spiel als Nächstes läuft. Es startet mit seinem Clip, ohne Veto-Fenster.“ / „Du entscheidest …“.
- **Items** (3 columns desktop / 1 phone): cover 52 · name (+ pill „Neu“ `primary` for 10 s after a reveal) · players · minutes · marks 20 + „Pick von Nacht Eulen“ / „Pick von euch und Rote Socken“. New items 3 px + `shadow-card`.
- **Host actions** per item (44 high): „Spielen“ (surface, `shadow-btn`, play) · „Herausnehmen“ (ghost, archive) → [confirm](#dialogs-and-toasts). `locked`: both dashed, `aria-disabled`, line (lock) „Geht wieder, wenn der Zug vorbei ist.“ [D5]
- **More picks than games left** [D3]: status note (info) „4 Picks warten, aber es fehlen nur noch 3 Spiele bis 5. Alle bleiben im Angebot, bis die Session 5 Spiele hat.“
- **None waiting** [A1, D4]: dashed note „Noch wartet kein Pick. Starte einen Pick-Zug, dann landen die Picks hier.“ (Host) / „… Nach dem nächsten Pick-Zug landen die Picks hier.“
- **Played strip** (soft rule above): „Gespielt“ + chips (number 24 · name · check, `paper-2`); the running game `hot` with play icon.
- **Accessibility:** `role="region"`; list „Wartende Picks“; item label „Würfelwerk, Pick von Wilde Gurken“.

## GameCard (change)
- **`hold?: { action: ban | pick, progress }`**: HoldToConfirmButton `tone: calm` inside the card (padding 0 7 7, 40 desktop / 44 phone), label „Bannen“ / „Picken“, icon `ban` / `check`. While held: card 3 px + `shadow-card`.
- **`badge?: { label, tone: hot | primary }`**: pill 26 top right, overlapping the corner (`shadow-sm`, check icon). Used for „Deine Wahl“.
- The earlier `order` and `stamp: archived` props from the previous draft are dropped.

## HoldToConfirmButton (change)
- **`tone: calm`**: idle = `surface`, 2 px line, ink label (many on one grid stay quiet). On press: the `variant` fill (`hot` / `primary`) at once, then the usual sweep (`shadow-ink` 24 %), label „Halten …“, 3 px. Early release → back to calm after the 0.2 s drain.
- **Party lock:** when the Party's choice is confirmed (by this button or a teammate's), every hold of that Party unmounts (`dur-fast` fade); a running hold drains first. Never re-enabled in that turn.

## GameWheel / WheelStage (change)
- **`size: mini`**: 190 desktop / 160 phone, 3 px rim, hub 54 / 46 with Compibert head (no full Compibert, no bulbs). Pointer on top. Slice colours = decor cycle (`primary`, `mint`, `pop`, `cobalt`; the last slice of 5, 9 … takes `pop` so neighbours differ). No slice labels: the chips beside it carry the names and slice colours.
- **Place draw:** `places` spins in a row, one per place, server-seeded (04-motion § Lucky Wheel deterministic rules); after each stop the drawn slice leaves (`remove`) and the next spin starts after `dur-slower`.
- Used for the Pick-Zug draw and for „Letztes Spiel“. The big StageWheel is not used in Pick & Ban.

## VetoWindow (change)
- Pick & Ban reuses its **timer** (`Num face=timer`, last-10-s pulse, `veto-clock`), **bar** and **reveal flip**. No Veto in Pick & Ban.
- **„Veto-Zeit“** (modes with Vetoes): the window = Clip (30 s, unchanged) + Veto-Zeit (default 30 s, 15–180 s). The bar's right half label becomes „Bedenkzeit, {n} s“. „Clip für alle überspringen“ starts the Veto-Zeit at once.

## HostDock (change)
**Ref:** A1–F4. Max 3 + „Mehr“, exactly one primary. Desktop: a blocked start shows its short reason as the ink pill above the dock (lock). Phone: crown 56 → sheet; a disabled action shows its reason as the sub line.

| Situation | Primary | Secondary | Mehr |
|---|---|---|---|
| Calm, nothing waits, no game running | „Picken starten“ | „Bannen starten“ | Spiel direkt setzen, Einladen, Einstellungen |
| Calm, picks wait | „Spiel starten“ (opens NextGamePicker `source: waiting`) | „Picken starten“, „Bannen starten“ | … |
| Calm, a game runs | „Ergebnis eintragen“ | „Picken starten“, „Bannen starten“ | „Spiel starten“ (if picks wait), „Spiel zurücklegen“, Spiel direkt setzen, … |
| A start blocked | stays, dashed + `aria-disabled`; pill „Alle Plätze belegt“ / „Picken: Kein offenes Spiel · Bannen: Zu wenig offene Spiele“ | | |
| Turn running | „Bann-Zug läuft · 0:42“ disabled (sub „Endet, wenn alle gewählt haben oder die Zeit um ist“); „Ergebnis eintragen“ instead if a game waits for its Result | „Zug abbrechen“ → confirm | „Spiel direkt setzen“ disabled („Geht wieder, wenn der Zug vorbei ist“), „Spiel zurücklegen“, … |
| Draw running | „Glücksrad zieht …“ disabled | — | as turn |
| Tie after the last game | „„Letztes Spiel“ drehen“ | „Spiel direkt setzen“ | … |

- A Host inside a Party gets the Player view **and** the dock; nothing merges [B7, F2].
- „Spiel zurücklegen“ (a running game): sub „Würfelwerk wartet dann wieder“; a put-back pick returns to WaitingPicks.

## NextGamePicker (change)
- **`source: waiting`** [D1]: title „Welches Spiel kommt jetzt?“, line „Es startet für alle mit seinem Clip, ohne Veto-Fenster.“, list = waiting picks only, confirm „Spiel starten“. Desktop dialog 540, phone bottom sheet.
- **„Spiel direkt setzen“** in Pick & Ban [F3]: line „Das Spiel startet sofort mit seinem Clip und belegt einen Platz. Ein wartender Pick wartet dann nicht mehr.“; list = waiting picks (tag „Wartet“, `primary`) then open games (tag „Offen“), search as today; confirm „Setzen“.

## Dialogs and toasts
- **„Bann-Zug abbrechen?“ / „Pick-Zug abbrechen?“** [E1]: „Nichts aus diesem Zug zählt. Was schon gewählt ist, bleibt geheim und verfällt. Danach kannst du einen neuen Zug starten.“ · „Weiterlaufen lassen“ · „Zug abbrechen“ (`hot`). If the turn ends while the dialog is open, it closes and toasts „Der Zug ist schon vorbei.“
- **„Würfelwerk herausnehmen?“** [D2]: „Würfelwerk fliegt aus dem Pool und wird heute nicht gespielt. Sein Platz ist wieder frei.“ · „Zurück“ · „Herausnehmen“ (`hot`).
- **Toast after a cancel** (everyone, 4 s, ink): „Sanne hat den Bann-Zug abgebrochen.“ [E2]
- **Session ended during a turn** [E3]: NoticeBanner on the ended stage „Der Pick-Zug zählt nicht“ / „Sanne hat die Session beendet, während noch ein Pick-Zug lief. Nichts davon zählt, und was gewählt war, bleibt geheim.“
- Desktop dialogs 540, top 140; phone bottom sheets (radius 20 20 0 0).

## ModeStep (change)
**Ref:** G1, G2, G4 (`App Vorbereitung` step 5 „Auswahlmodus“; EventStepper unchanged)
- Pick & Ban card: desc „Alle Parteien bannen und picken gleichzeitig, Zug für Zug. Der Host startet jeden Zug.“ + rule chip (users) „2 bis 8 Parteien“. Never locked in the setup (see Open questions 1).
- Lucky Wheel desc: „Das Glücksrad entscheidet, danach gibt es Vetos.“ (no fixed 60 s any more).
- **Info box** (`surface-2`): „Pick & Ban: Ihr bestimmt die Spiele gemeinsam. Der Host startet Zug für Zug ein Bannen oder ein Picken. Alle Parteien wählen gleichzeitig und geheim, dann wird aufgedeckt.“ + disclosure **„So wird gespielt“** (`aria-expanded`, numbered 1–5, keys `setup.pickBan.how.*`). The same five lines feed HowWePlayCard on the Event page.
- **Options „Pick & Ban“** (2 columns desktop / 1 phone), SettingsRow:
  - „Zeit pro Zug“ — NumberStepper, unit s, 60 default, 15–180, step 15 („15 bis 180 s“), help „So lange hat jede Partei pro Zug. Wer zu spät ist, geht in diesem Zug leer aus.“
  - „Pool vorher zeigen“ — ToggleSwitch **on + locked**: „Bei Pick & Ban immer an: Alle wählen aus dem Pool, also sehen ihn alle.“
  - „Vetos“, „Handicap“, „Pseudo-Games“, „Loser’s Advantage“ — ToggleSwitch off + locked, each with its reason (keys below).
  - Locked row: dashed `ink-3`, `paper-2`, lock icon before the reason, `aria-disabled`, switch dashed. Values are kept server-side but ignored in Pick & Ban.
- **Options „Lucky Wheel“ / „Loser’s Pick“** [G4]: + „Veto-Zeit“ NumberStepper (30 s default, 15–180, step 15), help „So lange bleibt das Veto-Fenster nach dem Clip offen.“; note „„Veto-Zeit“ gibt es in jedem Modus mit Vetos, auch bei Loser’s Pick. Pick & Ban hat keine Vetos.“
- `RadioCardGroup`: `rule?: string` chip (24, `paper-2`, users icon). `locked` from the previous draft is not needed.

## PoolStep (change)
**Ref:** G3
- With Pick & Ban and `pool < gamesTotal`: `role="status"` box (`warning` fill, `on-warning`): Bungee 30 „4“ + „Spiele im Pool, die Session hat 5“, bar, line (triangle) „Im Pool sind weniger Spiele, als die Session hat. Pick & Ban kann dann nicht jeden Platz füllen; fehlende Spiele setzt du während der Session direkt. Du kannst trotzdem weiter.“ „Weiter“ stays enabled. Gone when `pool ≥ gamesTotal`.

## ActivityFeed (change)
**Ref:** H1. Written at the reveal, never during a turn. Bans `hot` disc, picks `primary`, the rest `paper-2`.
- Start: „Sanne hat einen Bann-Zug gestartet“ (timer)
- Ban: „Wilde Gurken haben Pixel Panik gebannt“ · same game by several: „Wilde Gurken und Nacht Eulen haben Turmbau Turbo gebannt“
- Pick: „Wilde Gurken haben Laser-Lama gepickt“ + draw „Glücksrad: Laser-Lama bekommt Platz 1“
- Not drawn: „Glücksrad: Würfelwerk hat keinen Platz bekommen und bleibt offen. Pick von Nacht Eulen.“
- Late: „Nacht Eulen haben nichts gewählt, zu spät“
- Herausnehmen: „Sanne hat Kartoffelkart herausgenommen. Der Platz ist wieder frei.“
- Cancel: „Sanne hat den Bann-Zug abgebrochen. Er zählt nicht.“ (also on Session end: `…sessionEnd`)
- Own Party / Host resolve to „Ihr habt“ / „Du hast“.

## Removed
CoinFlip in Pick & Ban (Coin3D stays for nothing else in 1.0 → park), PlayOrder, „Zugfolge“, „Noch übrig“, „Ban auslassen“, „Für {Partei} bannen / picken“, „Spiel aus der Reihenfolge nehmen“, „Nachwahl“, „Bans pro Partei“, „Wer fängt an?“, the pool requirement counter, the coin refusal; their copy keys (`coin.*`, `playOrder.*`, `pickban.order.*`, `pickban.left.*`, `pickban.refill.*`, `host.flip*`, `host.skipBan*`, `host.banFor`, `host.pickFor`, `host.archive*`, `setup.pickBan.bans.*`, `setup.pickBan.start.*`, `setup.pickBan.poolNeed`, `setup.modes.pickBan.locked*`, `setup.pool.pickBan.count|short|ok`).

---

## 04-motion addition
§ Pick & Ban (replaces the old § Pick & Ban; § Coin flip „Zeitlupe“ is no longer used by Pick & Ban). Turn start, countdown, reveal and draw are **synchronised moments** (04-motion § Synchronised moments). Nothing loops.

| Moment | Motion | Reduced |
|---|---|---|
| Turn starts (`turn.startedAt`) | block cross-fades calm → turn `dur-base` `ease-out`, stage Flip `dur-slow` `ease-out`; holds fade in `dur-fast`, stagger `--cp-stagger` (max `--cp-stagger-max`); sound `pb-turn` | instant, sound kept |
| Countdown | bar width linear to `endsAt`; from 10 s each second number `scale 1.12 → 1` 0.26 `ease-snap`, colour → `hot` `dur-base`; `veto-clock` (faster from 5 s); `veto-drumroll` from `endsAt − 1.2 s` | bar still moves (information), no pulse |
| Hold | HoldToConfirmButton (`dur-hold` linear, drain 0.2 s, confirm `scale 1 → .96 → 1` 0.18 s, `ui-hold-done`) | same fill, no scale |
| Own choice confirmed | other holds fade out `dur-fast`; badge „Deine Wahl“ `scale .6 → 1` `dur-base` `ease-pop`; own tile cross-fade to cover `dur-base` | fades only |
| Teammate's choice arrives | holds drain/fade `dur-fast`; tile → „Gewählt“, check disc `scale .6 → 1` `dur-base` `ease-pop`; toast if a hold was running | fades only |
| Reveal (`turn.revealed`) | tiles `rotationY 90 → 0` (perspective 600) 0.42 `ease-out`, stagger 0.08 (VetoWindow reveal); then result rows `y 8 → 0` + opacity `dur-base`, stagger `--cp-stagger`; ban: GameCard ban stamp on the row cover (`scale 2.2 → 1`, `rotate −8°`, `dur-slow`, `ease-pop`), `pb-ban` once; pick: `pb-pick` once | tiles and rows fade 0.2 s together, no stamp scale |
| Draw, per place | GameWheel mini spin `dur-epic`, CustomEase `wheel`, `wheel-tick`; stop: place row fills 3 px + content `dur-base`; slice `remove` (0.3 + redistribute 0.6 `ease-io`); next spin after `dur-slower` | calm 1.2 s `ease-snap` ending at the same stop, no ticks |
| New waiting pick | result row → WaitingPicks card Flip `dur-slow` `ease-out`; „Neu“ pill fades out after 10 s `dur-base` | instant |
| Back to calm (10 s after reveal / last place, or Host action) | block cross-fade `dur-base`, stage Flip `dur-slow`; counts CpNum count `dur-slow` | instant, numbers jump |
| Cancel / Session end | turn → calm cross-fade `dur-base`; toast `y 8 → 0` + opacity `dur-base` `ease-out` | fade |
| Herausnehmen / Spielen | card collapses (height + opacity) `dur-base` `ease-in`, neighbours Flip `dur-slow`; „Plätze frei“ counts | instant |
| „Letztes Spiel“ | GameWheel mini spin as a draw place (`dur-epic`), then the Clip as any game start | as draw |

Desktop and phone identical.

## Copy keys
`{party}` = Team name or Display name; `.teams` / `.ffa` where the verb differs; own Party resolves to „ihr / euch“ or „du / dir“, `{host}` to „du“ (same mechanism as 24). Plurals use `|`.

```
pickban.kicker                    Pick & Ban
pickban.kicker.ban                Pick & Ban · Bann-Zug
pickban.kicker.pick               Pick & Ban · Pick-Zug
pickban.kicker.lastGame           Pick & Ban · Letztes Spiel
pickban.turn.ban                  Bann-Zug
pickban.turn.pick                 Pick-Zug
pickban.pill.time                 Zeit pro Zug: {s} s
pickban.pill.open                 {n} offen
pickban.pill.places               {n} Platz frei | {n} Plätze frei
pickban.pill.revealed             Aufgedeckt
pickban.pill.inWheel              {n} Spiel im Rad | {n} Spiele im Rad

pickban.calm.first.title          Der Pool liegt bereit
pickban.calm.first.text           {host} {start} den ersten Zug, Bannen oder Picken, wann es passt. Bis dahin könnt ihr in Ruhe über den Pool reden.
pickban.calm.title                Kein Zug läuft
pickban.calm.text                 {host} {start} den nächsten Zug, wenn ihr so weit seid.
pickban.calm.full.title           Alle Plätze sind belegt
pickban.calm.full.text            Jedes Spiel der Session hat seinen Platz. Es gibt keinen Zug mehr, jetzt wird gespielt.
pickban.count.open                Offen
pickban.count.open.sub            im Pool
pickban.count.banned              Gebannt
pickban.count.banned.sub          für immer raus
pickban.count.waiting             Warten
pickban.count.waiting.sub         aufs Spielen
pickban.count.places              Platz frei | Plätze frei
pickban.count.places.sub          von {n} Spielen
pickban.pool.open                 Offen · {n}
pickban.pool.none                 Kein offenes Spiel mehr
pickban.pool.banned               Gebannt · {n}
pickban.last.ban                  Letzter Zug: Bann-Zug. {games} {is} raus{twice}.
pickban.last.ban.twice            , {parties} {have} es beide gewählt
pickban.last.pick                 Letzter Zug: Pick-Zug. {games} {waits} jetzt aufs Spielen, gepickt von {parties}.
pickban.notice.stands             Du schaust von der Tribüne zu. Bannen und picken können nur Parteien.
pickban.notice.hostOut            Du sitzt in keiner Partei und wählst nicht mit. Im Zug siehst du so viel wie die Tribüne.
pickban.notice.cancelled          {host} {have} den {turn} abgebrochen. Nichts davon zählt: Keine Wahl wird gezeigt, kein Spiel ist raus oder wartet.

pickban.start.ban                 Bannen starten
pickban.start.pick                Picken starten
pickban.start.ban.help            Jede Partei bannt ein offenes Spiel. {s} s pro Zug.
pickban.start.pick.help           Jede Partei pickt ein offenes Spiel, für {places}. {s} s pro Zug.
pickban.start.pick.place          den freien Platz | {n} freie Plätze
pickban.blocked.full              Alle Plätze sind belegt: {games} Spiele, {started} gestartet, {waiting} wartet | … warten.
pickban.blocked.few               Bannen geht nur mit mehr offenen Spielen als Parteien: mindestens {need}, offen {is} {open}.
pickban.blocked.none              Kein offenes Spiel mehr im Pool.
pickban.blocked.full.short        Alle Plätze belegt
pickban.blocked.few.short         Zu wenig offene Spiele
pickban.blocked.none.short        Kein offenes Spiel
pickban.blocked.prefix.ban        Bannen: {reason}
pickban.blocked.prefix.pick       Picken: {reason}

pickban.turn.do.ban.teams         Bannt ein Spiel
pickban.turn.do.ban.ffa           Bann ein Spiel
pickban.turn.do.pick.teams        Pickt ein Spiel
pickban.turn.do.pick.ffa          Pick ein Spiel
pickban.turn.do.text.teams        Haltet ein offenes Spiel 1 Sekunde gedrückt. Wer von euch zuerst fertig hält, wählt für alle, endgültig. {effect}
pickban.turn.do.text.ffa          Halte ein offenes Spiel 1 Sekunde gedrückt. Deine Wahl gilt endgültig. {effect}
pickban.turn.effect.ban           Gebannte Spiele fliegen für immer aus dem Pool.
pickban.turn.effect.pick          Gepickte Spiele warten danach aufs Spielen.
pickban.turn.chose.ban.teams      Du hast für euch gebannt
pickban.turn.chose.ban.ffa        Du hast gebannt
pickban.turn.chose.pick.teams     Du hast für euch gepickt
pickban.turn.chose.pick.ffa       Du hast gepickt
pickban.turn.chose.text.teams     {game} ist eure Wahl, endgültig. Was die anderen wählen, siehst du, wenn der Zug endet.
pickban.turn.chose.text.ffa       {game} ist deine Wahl, endgültig. Was die anderen wählen, siehst du, wenn der Zug endet.
pickban.turn.mate.title           Eure Partei hat gewählt
pickban.turn.mate.text            Jemand von euch hat schon {verbed}. Wer und was, seht ihr, wenn der Zug endet.
pickban.turn.watch.title          {turn} läuft
pickban.turn.watch.text           Alle Parteien {verb} gleichzeitig, jede ein Spiel. Was sie wählen und wer schon fertig ist, sieht niemand, bis der Zug endet.
pickban.timer.label               Zeit für diesen Zug
pickban.timer.act.teams           Wer zu spät ist, geht leer aus
pickban.timer.act.ffa             Zu spät heißt: leer ausgehen
pickban.timer.watch               Dann wird aufgedeckt
pickban.timer.aria                Noch {n} Sekunden
pickban.tiles.title               Parteien
pickban.tiles.sub                 Aufgedeckt wird, wenn der Zug endet.
pickban.tile.secret               Geheim
pickban.tile.secret.sub           bis der Zug endet
pickban.tile.open                 Noch offen
pickban.tile.open.sub.teams       Wer zuerst hält, wählt
pickban.tile.open.sub.ffa         Halte ein Spiel
pickban.tile.mine.sub             Deine Wahl
pickban.tile.mate                 Gewählt
pickban.tile.mate.sub             Wer und was: am Ende
pickban.tile.none                 Keine Wahl
pickban.tile.none.sub             zu spät
pickban.tile.empty                Niemand da
pickban.tile.empty.sub            zählt nicht
pickban.tile.slot                 Slot {n}
pickban.tile.banned               gebannt
pickban.tile.picked               gepickt
pickban.tile.count                {n} × gewählt
pickban.pool.ban                  Was fliegt raus? · {n} offenes Spiel | … {n} offene Spiele
pickban.pool.pick                 Was soll gespielt werden? · {n} offenes Spiel | … {n} offene Spiele
pickban.hold.ban                  Bannen
pickban.hold.pick                 Picken
pickban.hold.aria                 {game} {action}, 1 Sekunde halten
pickban.badge.mine                Deine Wahl
pickban.tooSlow                   Jemand von euch war schneller.

pickban.reveal.ban.title          {n} Spiel gebannt | {n} Spiele gebannt
pickban.reveal.ban.none           Nichts gebannt
pickban.reveal.ban.text           Alle Wahlen auf einmal. Gebannte Spiele sind für immer raus.{extra}
pickban.reveal.pick.title         1 Spiel wartet jetzt | {n} Spiele warten jetzt
pickban.reveal.pick.text          Alle Wahlen auf einmal.{extra} Welches zuerst läuft, entscheidet {host}.
pickban.reveal.draw.title         Mehr Picks als Plätze
pickban.reveal.draw.text          {n} neue Spiele, {places}. Das Glücksrad zieht Platz für Platz, jedes Spiel mit der gleichen Chance. Die anderen bleiben offen.{extra}
pickban.reveal.extra.twice        ␠Doppelt gewählt zählt einmal.
pickban.reveal.extra.late         ␠Wer zu spät war, geht leer aus.
pickban.reveal.tiles              Wahlen
pickban.reveal.head.ban           Raus aus dem Pool
pickban.reveal.head.pick          Wartet aufs Spielen
pickban.reveal.head.draw          Neue Picks
pickban.reveal.by.ban             Gebannt von {parties}
pickban.reveal.by.pick            Gepickt von {parties}
pickban.reveal.count              {n} ×
pickban.reveal.st.out             Raus
pickban.reveal.st.waits           Wartet
pickban.reveal.st.inWheel         Im Rad
pickban.reveal.st.place           Platz {n}
pickban.reveal.st.stays           Bleibt offen
pickban.reveal.back               Gleich geht’s zurück zur Übersicht.
pickban.draw.cap                  Platz {n} von {total}
pickban.draw.done                 Fertig gezogen
pickban.draw.place                Platz {n}
pickban.draw.spinning             Das Rad dreht …
pickban.draw.later                Danach
pickban.draw.inWheel              Im Rad · {n}

pickban.lastGame.title            Gleichstand auf Platz 1!
pickban.lastGame.text             {parties} {have} je {points} Punkte. Das letzte Spiel kommt vom Glücksrad, aus allen offenen und wartenden Spielen. Ohne Zug, ohne Wahl.
pickban.lastGame.spin             „Letztes Spiel“ drehen
pickban.lastGame.spinHelp         Alle sehen den Dreh gleichzeitig.
pickban.lastGame.wait             {host} dreht gleich das Glücksrad.
pickban.lastGame.empty            Kein Spiel mehr im Pool. Setz das letzte Spiel direkt.

waiting.title                     Warten aufs Spielen
waiting.pill                      {n} wartet | {n} warten
waiting.text                      {host} {decide}, welches Spiel als Nächstes läuft. Es startet mit seinem Clip, ohne Veto-Fenster.
waiting.by                        Pick von {parties}
waiting.new                       Neu
waiting.play                      Spielen
waiting.takeOut                   Herausnehmen
waiting.locked                    Geht wieder, wenn der Zug vorbei ist.
waiting.over                      {n} Picks warten, aber es {miss} nur noch {left} bis {games}. Alle bleiben im Angebot, bis die Session {games} Spiele hat.
waiting.empty.host                Noch wartet kein Pick. Starte einen Pick-Zug, dann landen die Picks hier.
waiting.empty                     Noch wartet kein Pick. Nach dem nächsten Pick-Zug landen die Picks hier.
waiting.played                    Gespielt
waiting.aria                      {game}, Pick von {parties}

rounds.pickban.turn               {turn} läuft
rounds.pickban.turnLine           Noch {time}, dann wird aufgedeckt.
rounds.pickban.turnRunning        ␠{game} läuft weiter.
rounds.pickban.draw               Das Glücksrad zieht
rounds.pickban.drawLine           Platz {n} von {total}, dann geht’s weiter.
rounds.pickban.next               Spiel {n}
rounds.pickban.nextLine           {host} {start} ein wartendes Spiel oder einen Zug.
rounds.pickban.nextTurn           {host} {start} den nächsten Zug.
rounds.pickban.lastGame           Letztes Spiel
rounds.pickban.lastGameLine       {host} {spin} das Glücksrad.

host.pickban.startGame            Spiel starten
host.pickban.turnRunning          {turn} läuft · {time}
host.pickban.turnRunning.sub      Endet, wenn alle gewählt haben oder die Zeit um ist
host.pickban.cancelTurn           Zug abbrechen
host.pickban.drawing              Glücksrad zieht …
host.pickban.drawing.sub          Gleich fertig
host.pickban.lastGame             „Letztes Spiel“ drehen
host.pickban.lockedTurn           Geht wieder, wenn der Zug vorbei ist
host.putBack                      Spiel zurücklegen
host.putBack.sub                  {game} wartet dann wieder
host.pickban.cancel.title         {turn} abbrechen?
host.pickban.cancel.text          Nichts aus diesem Zug zählt. Was schon gewählt ist, bleibt geheim und verfällt. Danach kannst du einen neuen Zug starten.
host.pickban.cancel.keep          Weiterlaufen lassen
host.pickban.cancel.ok            Zug abbrechen
host.pickban.cancel.late          Der Zug ist schon vorbei.
host.pickban.takeOut.title        {game} herausnehmen?
host.pickban.takeOut.text         {game} fliegt aus dem Pool und wird heute nicht gespielt. Sein Platz ist wieder frei.
host.pickban.takeOut.ok           Herausnehmen
nextGame.waiting.title            Welches Spiel kommt jetzt?
nextGame.waiting.text             Es startet für alle mit seinem Clip, ohne Veto-Fenster.
nextGame.waiting.ok               Spiel starten
nextGame.pickban.setText          Das Spiel startet sofort mit seinem Clip und belegt einen Platz. Ein wartender Pick wartet dann nicht mehr.
nextGame.tag.waiting              Wartet
nextGame.tag.open                 Offen
nextGame.set                      Setzen
toast.pickban.cancelled           {host} {have} den {turn} abgebrochen.
session.pickban.ended.title       Der {turn} zählt nicht
session.pickban.ended.text        {host} {have} die Session beendet, während noch ein {turn} lief. Nichts davon zählt, und was gewählt war, bleibt geheim.

setup.modes.pickBan.desc          Alle Parteien bannen und picken gleichzeitig, Zug für Zug. Der Host startet jeden Zug.
setup.modes.pickBan.rule          2 bis 8 Parteien
setup.modes.wheel.desc            Das Glücksrad entscheidet, danach gibt es Vetos.
setup.pickBan.info                Pick & Ban: Ihr bestimmt die Spiele gemeinsam. Der Host startet Zug für Zug ein Bannen oder ein Picken. Alle Parteien wählen gleichzeitig und geheim, dann wird aufgedeckt.
setup.pickBan.how.title           So wird gespielt
setup.pickBan.how.1               Der Host startet einen Bann-Zug oder einen Pick-Zug, wann es passt. Dazwischen könnt ihr in Ruhe reden.
setup.pickBan.how.2.teams         Jede Partei wählt in der „Zeit pro Zug“ ein offenes Spiel: 1 Sekunde gedrückt halten. Im Team gilt, wer zuerst fertig hält.
setup.pickBan.how.2.ffa           Jede Partei wählt in der „Zeit pro Zug“ ein offenes Spiel: 1 Sekunde gedrückt halten. Deine Wahl gilt sofort.
setup.pickBan.how.3               Am Ende des Zugs wird alles gleichzeitig aufgedeckt. Gebannte Spiele fliegen raus, gepickte warten aufs Spielen.
setup.pickBan.how.4               Mehr neue Picks als freie Plätze? Dann zieht das Glücksrad, welche drankommen. Die anderen bleiben offen.
setup.pickBan.how.5               Der Host entscheidet, welches wartende Spiel als Nächstes läuft. Es startet mit seinem Clip, ohne Veto.
setup.pickBan.turnTime.label      Zeit pro Zug
setup.pickBan.turnTime.help       So lange hat jede Partei pro Zug. Wer zu spät ist, geht in diesem Zug leer aus.
setup.stepper.range               {min} bis {max} s
setup.stepper.unit                {n} s
setup.pickBan.poolPreview.label   Pool vorher zeigen
setup.pickBan.poolPreview.locked  Bei Pick & Ban immer an: Alle wählen aus dem Pool, also sehen ihn alle.
setup.pickBan.off.vetos           Gibt es bei Pick & Ban nicht: Bannen ersetzt das Veto.
setup.pickBan.off.handicap        Gibt es bei Pick & Ban nicht: Jede Partei wählt pro Zug genau ein Spiel, alle gleich.
setup.pickBan.off.pseudo          Gibt es bei Pick & Ban nicht: Wer bannt und pickt, muss die echten Spiele sehen.
setup.pickBan.off.loserAdv        Gibt es bei Pick & Ban nicht: Es gehört zum Lucky Wheel.
setup.vetoTime.label              Veto-Zeit
setup.vetoTime.help               So lange bleibt das Veto-Fenster nach dem Clip offen.
setup.vetoTime.note               „Veto-Zeit“ gibt es in jedem Modus mit Vetos, auch bei Loser’s Pick. Pick & Ban hat keine Vetos.
setup.pool.pickBan.count          Spiele im Pool, die Session hat {games}
setup.pool.pickBan.short          Im Pool sind weniger Spiele, als die Session hat. Pick & Ban kann dann nicht jeden Platz füllen; fehlende Spiele setzt du während der Session direkt. Du kannst trotzdem weiter.
veto.bar.think                    Bedenkzeit, {n} s
howWePlay.pickBan                 Pick & Ban · {s} s pro Zug

activity.pickban.turnStarted      {host} {have} einen {turn} gestartet
activity.pickban.banned           {parties} {have} {game} gebannt
activity.pickban.picked           {parties} {have} {game} gepickt
activity.pickban.drawn            Glücksrad: {game} bekommt Platz {n}
activity.pickban.notDrawn         Glücksrad: {game} hat keinen Platz bekommen und bleibt offen. Pick von {parties}.
activity.pickban.late             {party} {have} nichts gewählt, zu spät
activity.pickban.takenOut         {host} {have} {game} herausgenommen. Der Platz ist wieder frei.
activity.pickban.cancelled        {host} {have} den {turn} abgebrochen. Er zählt nicht.
activity.pickban.sessionEnd       Der {turn} zählt nicht: Die Session ist zu Ende.
live.pickban.started              {turn} gestartet, {s} Sekunden
live.pickban.tenLeft              Noch 10 Sekunden
live.pickban.revealed             Aufgedeckt: {summary}
live.pickban.drawn                Glücksrad: {game} bekommt Platz {n}
```
`␠` = leading space. Existing keys reused: `hold.holding` („Halten …“), `host.enterResult`, `host.setGame`, `host.invite`, `host.settings`, `common.more`, `common.cancel`, `common.back`, `tiebreaker.announce` text („Gleichstand auf Platz 1!“, see Open question 9), `activity.gameStarted`.

## Decisions
1. **One block, four faces** (calm · turn · reveal with draw · Letztes Spiel) in the wheel's place; **WaitingPicks** is a separate lasting block right under it, because it outlives every turn.
2. **Choosing = a hold on the game's card**, no marking step. A finished hold is final; all holds of that Party vanish at once.
3. **Secrecy is total until the reveal.** Other tiles always read „Geheim“ for everyone (no done-state); the Tribüne and a Host outside every Party see the same. The reveal names Parties, never the chooser. The „too slow“ toast never names anyone.
4. **The Host's start buttons never hide.** Blocked = dashed + lock + the reason in words, in the block and in the dock.
5. **Dock primary follows what everyone waits for:** a Result to enter, else a waiting game, else „Picken starten“. „Bannen starten“ is always next to it.
6. **The reveal holds 10 s**, then folds into calm with a „Letzter Zug“ line; any Host action ends the hold.
7. **The draw is one place after the other** on a mini GameWheel, server-seeded, synced; drawn games enter WaitingPicks marked „Neu“.
8. **A cancelled turn reveals nothing**, not even who had chosen. Same for the end of the Session.
9. **Setting a game directly** takes a waiting pick out of WaitingPicks or an open game out of the pool; putting it back returns it where it came from (waiting → waiting, open → open).
10. **Options the mode does not offer stay visible, locked, with their reason**, so a Host switching modes understands why.
11. **„Veto-Zeit“ counts after the Clip**; „Clip für alle überspringen“ starts it at once.

## Open questions
1. **More than 8 Players in Alle gegen alle at the start.** The mode is for 2–8 Parties; the number of Players is only known at the start. Options: refuse „Bannen starten“ / „Picken starten“ with a reason, or ask the Host to seat the rest on the Tribüne. Not designed. Label: product.
2. **Chooser shown after the reveal?** This hand-off never shows who chose (the fun of the Veto). Product may want „Ronja hat gebannt“ inside the Party after the reveal. Label: product.
3. **Who counts.** Answered: the Parties with at least one Player **at the start of the turn**; a Party that gets its first Player mid-turn does not count, one that loses its last Player mid-turn stops counting (the turn can then end early). Label: backend.
4. **„Every Party has chosen“ ends the turn early** — this tells everyone that all are done. Accepted (rule). Label: none.
5. **A ban turn when places are 0** — answered: no turn at all (rule), the reason is `full`.
6. **„Letztes Spiel“ with no open and no waiting game** — answered: the button is blocked with „Kein Spiel mehr im Pool. Setz das letzte Spiel direkt.“ (`pickban.lastGame.empty`). Its Clip plays, no Veto. A second Tie after it follows the existing rules. Label: copy check.
7. **Pool smaller than the number of games, during the Session** (Host removed games later): only the setup warns. Should the calm block warn the Host too? Not designed. Label: product.
8. **Reveal hold of 10 s** is a product constant (`REVEAL_HOLD_MS`), not a token. Confirm. Label: product.
9. **„Tiebreaker“ in existing UI.** EventStepper step 7 and the de.json `tiebreaker.*` keys still use the word; this brief forbids it. The reference draws step 7 as „Gleichstand“. Rename across modes or keep the step's name outside Pick & Ban? Label: copy.
10. **„Spiel zurücklegen“** is used here as the label for putting a started game back; confirm against the action's existing name in the other modes. Label: copy.
11. **Realtime events** (replace screen-13 / old-draft events): `pickban.turn.started {turnId, kind, startedAt, endsAt, countedPartyIds}`, `pickban.choice.mine {turnId, gameId}` (to the chooser only), `pickban.choice.party {turnId}` (to that Party's other members only; never broadcast), `pickban.turn.revealed {turnId, choices: {partyId, gameId | null}[], banned[], waiting[], draw?: {places, startAt, seed, order[]}}`, `pickban.turn.cancelled {turnId, reason: host | sessionEnd}`, `pickban.takenOut {gameId}`, `pickban.lastGame {startAt, seed, gameId}`. Server: first completed `choose` per Party wins (`errors.slotTaken` pattern, Party-scoped). Label: backend.
12. **Docs:** `03-screens.md § 13`, `App Spielrunde ?s=pickban` and App Flows „Pick & Ban im 2v2“ must point here; 02-components `CoinFlip` and `PickBanBoard` entries are replaced. Label: docs.
