# 31 Turnierbaum und Liga

What the Tournament bracket (Release 0.39, #693) and the League (Release 0.40, #694) do, rule by rule. The look: [The screens of the Turnierbaum](#the-screens-of-the-turnierbaum), and [The screens of the Liga](#the-screens-of-the-liga), built from `reference/App Post-1.0.dc.html` `?s=bracket` and `?s=league`. Why it is built on the Rounds: ADR 0022. Words: `GLOSSARY.md` § Pairing plan.

## Both

| Rule | |
|---|---|
| Who is a Party | Teams or free-for-all, as today. The Host picks „Turnierbaum“ or „Liga“ in the setup and then who plays: Teams or Einzelne |
| Pairing | two Parties, one Round, one game. No best of three: a longer duel is played inside the game and noted as its Score |
| Next Pairing | the first in the plan's order that has no Round yet and whose two Parties are known. The Host does not choose. A Round that waits for a respin comes first, then the Pairing a turn of Pick & Ban or its Waiting pick is for |
| Open Rounds | several at once, as today: while one Pairing plays, the Host sets the game of the next |
| When Parties are missing | the remaining Pairings wait for a Result: no game can be set until it is in |
| Equal teams | asked of the two Parties of the Pairing only. The first Session start, which draws the plan, asks all Parties; a later one asks only the two of the next Pairing, so a Party that is short holds up its own next Pairing and nothing before it |
| Selection mode | finds each Pairing's game from the one Game pool; a played, vetoed or banned game is gone for the whole Event |
| Vetoes | only the two Parties of the Pairing cast one. The Veto allowance and the Bonus Vetoes are for the whole Event and are not refilled per Pairing: who goes far has to budget. A window opens only while one of the two has a Veto left. COMPIES has no Joker; the Bonus Veto is what comes closest |
| Pick & Ban | a turn is the next Pairing's: its two Parties ban or pick. There is one place, so two different picks are drawn as today. A Waiting pick is played by the Pairing it was picked for, and no turn starts while one waits ([A turn and its Pairing](#a-turn-and-its-pairing)) |
| Result | the two Parties of the Pairing and nobody else, Score optional |
| Several Sessions | the plan goes on where it stopped, over as many Sessions as it takes. The seeding stays |
| Locked | the plan and the number of Parties, from the first Session start |

### A Party that cannot play

- **A Player leaves or the Host removes them:** the Host seats another Member, who takes over the Party's place in the plan, as in free-for-all today.
- **The Host swaps two seated Players** in free-for-all (#1120): each keeps their own place in the plan, with their Results and Walkovers. Only somebody from the Stands takes a place over.
- **Nobody can take over:** the Host gives the other Party a **Walkover** (UI: kampflos). It decides the Pairing without a Round, goes into the Activity feed and counts no game as won in the Standings of a bracket. It is possible while the Event runs, between two Sessions too, once both Parties are known and as long as the Pairing has no Round. A Round that waits for a respin goes with it; an open one the Host puts back or gives a Result.
- The Host can give it to the other Party or take it back until the next Pairing it leads to has begun; in a League, whose Pairings lead nowhere, any time until the Finish.

### A turn and its Pairing

A turn of Pick & Ban is for one Pairing from its start to its end, and so is the pick that waits from it, whatever Results come in meanwhile. The turn stores the Pairing's number.

What holds no game yet gives way to the Host's Walkover or Correction: a running turn, a Waiting pick and a Round that waits for a respin. Nothing is refused for them. A Round that has a game, or whose game is being drawn, does not give way: the Host puts it back first.

| The Host | Running turn | Waiting pick | Round that waits for a respin |
|---|---|---|---|
| gives the turn's own Pairing a Walkover | cancelled | its game is open again | put back |
| corrects the winner, or gives, changes or takes back a Walkover, of a Pairing that leads to it | cancelled | its game is open again, when a Party that picked is not in the Pairing any more | put back |
| corrects a Score only, or decides any other Pairing | goes on | goes on | goes on |
| sets another game for the Pairing | not possible while it runs | its game is open again | takes the game |

- A cancelled turn shows and counts nothing, as after „Zug abbrechen“. The Activity feed says why, in an entry of its own beside the Host's: „Der laufende Pick-Zug ist abgebrochen: Seine Begegnung hat sich geändert“. The stage and the toast give the same reason, not „Du hast den Pick-Zug abgebrochen“ (the turn's outcome `dropped`, migration 0061).
- A Round that is put back keeps its Vetoes spent and its vetoed games gone.
- Whether a pick waits is worked out from the Pairings of now, so it waits again when the Host undoes the change. Then two picks can wait: each is played by its own Pairing, whichever the Host starts first.
- In a League no Pairing leads to another, so only a Walkover for the turn's own Pairing ends the turn. An earlier Pairing that needs a game again waits until the turn's has its game.
- A ban of Loser's Advantage is the coming Round's, not a Pairing's: it counts and stays when a Walkover changes which Pairing that Round plays.
- A Player who leaves or changes Seats cancels nothing: whoever takes the Seat over chooses for the Party.

## Turnierbaum

**Size.** 3 to 8 Parties. 3 and 4 start with the semi-finals, 5 to 8 with the quarter-finals. The best seeds get a **Bye** (UI: Freilos) until the tree is full.

| Parties | Byes | Viertelfinale | Halbfinale | Platz 3 | Finale | Rounds |
|---|---|---|---|---|---|---|
| 3 | seed 1 | | 2–3 | | 1 | 2 |
| 4 | | | 1–4, 2–3 | optional | 1 | 3 (+1) |
| 5 | 1, 2, 3 | 4–5 | 2 | optional | 1 | 4 (+1) |
| 6 | 1, 2 | 4–5, 3–6 | 2 | optional | 1 | 5 (+1) |
| 7 | 1 | 4–5, 2–7, 3–6 | 2 | optional | 1 | 6 (+1) |
| 8 | | 1–8, 4–5, 2–7, 3–6 | 2 | optional | 1 | 7 (+1) |

Seeds 1 and 2 meet in the final at the earliest. The Pairings are numbered in the order they are played: quarter-finals, semi-finals, third place, final. A Bye is no Pairing and has no number.

**Seeding.** Drawn at random at the first Session start, in the same step that locks the Parties, and written into the Activity feed. Before that the tree shows empty places. It is not drawn again.

**Game count.** Follows from the Parties and the match for third place (the table above). The Host sets neither it nor a Points table.

**Match for third place.** A switch in the setup from 4 Parties on, off by default. It is played before the final. With 3 Parties the loser of the only semi-final is third.

**Selection modes.** Glücksrad (hidden too), Host-Wahl and Pick & Ban. Not Loser's Pick and not Loser's Advantage: nobody trails in a bracket.

**Result.** Place 1 and 2. A Shared place is refused: two Parties that are level play on until one has won, or the Host says who goes through.

**Correction.** The Score any time until the Finish. The winner only until the Pairing they went on to, or for a semi-final's loser the match for third place, has begun: from then on it is refused. When the later Round is still open the Host can put it back, correct, and set the game again. A later Round that only waits for a respin is no obstacle: the Correction puts it back ([A turn and its Pairing](#a-turn-and-its-pairing)).

**Standings.** Winner 1, loser of the final 2, then the match for third place 3 and 4. Without that match both losers of the semi-finals are third, and all who lost in the quarter-finals are fifth. A Party gets its rank when it is out. Who is still in shares the first rank until the final is decided: nobody leads, nobody wears the party hat, nobody trails. In place of points the Standings count the games won.

**End.**

- Complete when every Pairing has a winner. The Host then finishes as today; there is always one Winner, never a Tie and never a „Letztes Spiel“.
- Earlier once the final has its Result and no Round waits: the match for third place then falls away and both are third.
- Ending before the final is decided does not exist as a button of its own. The Host gives Walkovers for what is not played any more, or leaves the Event open for another Session.

**Award ceremony, Archive, Share image.** From the Standings above, with one Winner. The Share image says „Siege“ where it says „Punkte“ in other Events. The Battle replay races for points and is not offered.

**Left out on purpose:** seeding by hand or by earlier Events, a second bracket for losers, best of three, choosing the next Pairing, a new draw after the start.

### The screens of the Turnierbaum

Built with #693. The reference shows one wide tree with names and lines; everything else follows today's look (notes 28 to 30). A Pairing is „Begegnung“ in every text.

| Where | What it shows |
|---|---|
| Setup, Bearbeiten, Einstellungen | „Turnierbaum“ beside „Alle gegen alle“ and „Teams“, then „Wer spielt?“ with Einzelne or Teams, 3 to 8, the switch „Spiel um Platz 3“ (from 4 Parties) and one line: how many games it takes, where it starts, how many have a Freilos. No Game count, no Points table. „Loser's Pick“ and „Loser's Advantage“ are gone from the Selection modes, and a line says why. From the first Session start all of it is locked, with the lock's notice on top |
| The tree, wide | one column per stage, the lines are borders of the grid's cells, the match for third place below the final. The tree fits its card, not the window: three stages from 700 px, two from 480 px |
| The tree, narrow | a list by stage, no lines: the stage with the next Pairing first, then what comes later, then what is over. The same cards, so 8 Parties read at 320 px |
| One Pairing | a lying card (`border-edge`): its number, both Parties, the Scores, a check at the winner, the loser in `ink-2`. The running one has the strong border, the yellow chip „Läuft“ and `shadow-now`; the next one the strong border and an outlined chip „Als Nächstes“. „Kampflos“ is an outlined chip. An empty place says who comes („Wer Halbfinale 1 gewinnt“), before the draw „Wird ausgelost“ |
| A Bye | no card of its own: the Party stands in the semi-final with a small „Freilos“ beside its name |
| The stage | the running or the next Pairing by its name and its two Parties („gegen“), above the game. The wheel's Veto tiles and the Pick & Ban tiles are only theirs; everybody else reads who plays. The wheel's Pairing stands above it while it spins and in the Veto window from the stop on |
| Pick & Ban between two turns | the free places of the whole plan. While a pick waits: „Ein Pick wartet“ with its Pairing and its game; while the Pairings left wait for a Result: „Erst fehlt ein Ergebnis“. „Alle Plätze sind belegt“ only once every Pairing has its game |
| The board between two Sessions | the notice about uneven Teams or free Slots counts only the two Parties of the next Pairing, as the start does. Swapping Players speaks of „Siege“ and the place in the Turnierbaum in place of points |
| Before the first start | the tree with empty places, and the start's dialog says that the draw happens now |
| Result | a sheet for two: who won (two radio cards), the Scores optional and without weight. In a Correction the winner is locked once the next Pairing has begun, and the sheet says so |
| Kampflos | a quiet button in the Pairing's card, the Host's only. The dialog asks who wins without a game; on a decided one it offers „Doch spielen“ and the other Party. In free-for-all it sends whom the Host saw on the two Seats (#1120) |
| Tabelle | „Siege“ in place of points, „–“ in place of a rank for every Party still in, „noch 4 dabei“ above it. The Spielverlauf names each game's Pairing |
| Siegerehrung, Share image | „3 Siege“ in place of points; the Winner comes from the final. No Battle replay |

For a screen reader both forms are an ordered list of stages, each a list of its Pairings (only one form is ever shown); the lines are decoration. Each Pairing is named („Halbfinale 1“), its state is text, and a line above the tree says which Pairing runs or comes next.

`BracketTree` draws the bracket only. `PairingCard`, `PairingMatchup`, `PairingWalkoverDialog`, `PairingResultSheet`, `PartyChoice` and `usePairings` know a Pairing and no bracket: the League uses them too.

## Liga

The rules and the screens are #694.

**Plan.** 3 to 8 Parties, everyone meets everyone once. The seeding is drawn at the first Session start and laid out as a circle: seed 1 stays, the others move on by one place per **Matchday** (UI: Spieltag). With an odd number one place in the circle is empty, and the Party facing it has the day off. The Pairings are numbered Matchday by Matchday. A Matchday only orders them: none waits for the one before, so the games of several can stand open at once.

| Parties | Matchdays | Rounds |
|---|---|---|
| 3 | 3 | 3 |
| 4 | 3 | 6 |
| 5 | 5 | 10 |
| 6 | 5 | 15 |
| 7 | 7 | 21 |
| 8 | 7 | 28 |

With four Parties: 1–4, 2–3 · 1–3, 2–4 · 1–2, 3–4. With three: 2–3 · 1–3 · 1–2, so seed 1 has the first day off.

**Points.** Three numbers in the plan's settings: win, level, lost, 3 / 1 / 0 suggested. Editable until the first Session start; a win earns more than a level game, a level game no less than a lost one, 0 to 99 each. The Host sets neither a Game count nor a Points table: the row's own table holds win and lost only, and no League is counted by it.

**Result.** Place 1 and 2, or a Shared place: both on Place 1, which the UI calls „unentschieden“.

**Standings.** By points, then the direct meeting, then games won. With more than two level on points the direct meeting is the points among those Parties. It is counted once, among all that are level on points: when it parts some of them, those still level go on to the games won and get no smaller table of their own. Whoever is still level shares the rank; the app draws no lots.

**Selection modes.** All of them. The Trailing Party of a Pairing is the one of its two that stands lower, also when others stand lower still; when they share a rank nobody trails and the Lucky Wheel decides, as at the first game. Under Loser's Advantage at most one Party bans per Pairing.

**A Party that leaves.** The Host gives a Walkover for each of its open Pairings; until then, or until somebody takes over the Seat, its next Pairing holds the League up. A Walkover counts as a win with its points, among the games won and in the direct meeting too, since the others got theirs by playing; the other side gets what a lost game brings. What the Party has played stays, and it stays in the table.

**Correction.** Any time until the Finish, the winner too: no Pairing depends on another.

**End.** After the last Pairing, or earlier once the first rank can no longer change and no Round waits. That counts the points a lost game still brings, and the direct meeting where somebody can only just draw level. A first rank that is shared before the last Pairing is never decided. A shared first rank after it is a Tie: several Winners as today, but no „Letztes Spiel“, since it would belong to no Pairing.

**Feed, Archive, Share image.** The bracket's entries for the drawn Pairings and the Walkovers. The Archive and the Share image take the Standings, with „Punkte“. The entry of a level game says „unentschieden“ and names no winner. No Battle replay: a Round never had all Parties on the field.

**Left out on purpose:** a league over several Events, a return leg, promotion and relegation, Matchdays tied to Sessions.

### The screens of the Liga

Built with #694, beside the bracket's and with its cards. The reference shows a round-robin table and a list of games; everything else follows today's look.

| Where | What it shows |
|---|---|
| Setup, Bearbeiten, Einstellungen | „Liga“ beside „Turnierbaum“, then „Wer spielt?“ and 3 to 8. A card „Punkte pro Spiel“ with a stepper each for Sieg, Unentschieden and Niederlage, 3 / 1 / 0 suggested: a stepper stops where the server would refuse the three numbers and says why. Below it how many games on how many Matchdays, and that somebody has the day off when the number is odd. Above 10 games a notice says plainly that this is a lot for one evening. No Game count, no Points table. All Selection modes; a line says that only the two of the next Pairing are compared. From the first Session start all of it is locked, except the size of the Teams |
| The next Pairing | the block `upNext`, on top of the stage while no game is drawn or played: the table rises with every Result, and on a phone the next Pairing would stand below all of it. While it stands, the wheel and Pick & Ban do not name the Pairing a second time |
| Spieltage | „Spieltag 3 von 7“, a line for the running and one for the next Pairing, then every Matchday as a fold: how many of its Pairings are decided, who has the day off („Zoë hat spielfrei.“), its cards. The Matchdays with the running and the next Pairing are open and come first, then what comes later, then what is over. Before the draw only the count of games and Matchdays |
| One Pairing | the bracket's card. A level game has the outlined chip „Unentschieden“ and no check |
| Tabelle, from 480 px of its card | the columns Sp, S, U, N and Punkte, with a legend below |
| Tabelle, narrower | the four numbers with their letters in a second line below the name, so 320 px show everything without scrolling. The pill with the points just won waits for 380 px, and a catch-up pill shows only its icon below that |
| Gleich viele Punkte | below the table, only where it decides the order: for two „Emre steht vor Gül: Der direkte Vergleich ging an Emre.“, for more each one's points among them, and the games won where the direct meeting is level too |
| Result | the bracket's sheet with a third choice, „Niemand, unentschieden“. A level game brings neither stamp nor confetti |
| Kampflos | the bracket's dialog; its text says that the points count as for a win |
| Spielverlauf | the points of each game, and „Unentschieden: A und B“ |
| Gleichstand | the Host's dock offers „Unentschieden“ alone; Members read that all on Platz 1 win together |
| Siegerehrung, Archiv, Share image | points as in every other Event, several Winners in a Tie |

For a screen reader the second line of a row is one sentence („7 Spiele, 4 Siege, …“), and each Matchday is a heading in its fold.

`LeagueMatchdays` and `LeagueTieBreaks` draw the League only. `leagueUpNext` (`pairing-view.ts`) is the one place that says when the stage names the next Pairing.
