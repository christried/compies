# 24 Aufholjagd (Loser's Advantage + Loser's Pick)

Both catch-up rules on today's Event page stage, plus their setup. Same format as `02-components.md`. Ref: `Aufholjagd.dc.html`, frame ids in brackets. `?sec=A|B|C|D|E|all` shows one part (default A, `all` is slow), `?sec=A3` one frame; `?theme=both|light|dark`; `?fmt=teams|ffa` and `?role=acting|other|stands|host` force format and viewer on every frame that allows it. Replaces screens 12 (`App Spielrunde ?s=advantage`) and 14 (`?s=loser`).

Every name, picture and game in the reference is made up (initials on a tint, covers = decor colour + initials).

**New tokens: none.** **New Compibert art: none** (the wheel hub keeps today's Compibert head).

Words: *Trailing Party* = the Party (Team, or one Player in Alle gegen alle) on the last place of the Standings after the last result. *Acting Party* = the Trailing Party whose turn it is.

## Index
- [`EventPage`](#eventpage-change) changed (stage order while a catch-up turn is open)
- [`AufholjagdBlock`](#aufholjagdblock) new (shared stage block shell)
- [`LoserBanPanel`](#loserbanpanel-change) changed (rebuilt for the stage)
- [`LoserPickPanel`](#loserpickpanel-change) changed (rebuilt for the stage)
- [`StageWheel`](#stagewheel-change) changed (status line)
- [`GameCard`](#gamecard-change) changed (`stamp: played`)
- [`VetoWindow`](#vetowindow-change) changed (two locked reasons)
- [`Leaderboard`](#leaderboard-change) changed (catch-up pill)
- [`HostDock`](#hostdock-change) changed (action sets)
- [`NextGamePicker`](#nextgamepicker-change) changed (warning line)
- [`ModeStep`](#modestep-change) changed (setup: switch + fixed Pool preview)
- [04-motion addition](#04-motion-addition)
- [Copy keys](#copy-keys)
- [Decisions](#decisions)
- [Open questions → issues to file](#open-questions--issues-to-file)
- [Deviations](#deviations) (what the build of 0.30 did differently)

---

## EventPage (change)
**Ref:** A1–C7

- **Running, Loser's Advantage, ban open** [A1–A8]: Head · Offene Runden · **[StageWheel | LoserBanPanel]** · Tabelle · GameBoard · [EventSessions | HowWePlayCard].
- **Running, Loser's Pick, pick open / Veto / again** [B1–B8]: Head · Offene Runden · **LoserPickPanel** (in the wheel's place, full width) · Tabelle · GameBoard · cards.
- **Running, Loser's Pick, the wheel's turn** [B9, B10]: Head · Offene Runden · **[StageWheel | AufholjagdBlock „Diesmal dreht das Rad“]** · Tabelle · …
- **Why this order:** Offene Runden is a thin strip that never moves (it only says who acts next). The pair holds what has to happen now. The Tabelle follows directly because it is the reason for the turn.
- **Desktop ≥ 980:** pair = grid `440px minmax(0,1fr)`, gap 22, `align-items: start`. **Phone:** the pair stacks with the Aufholjagd block **above** the wheel for every viewer (the block says what happens to the wheel). Phone bottom padding 200 so the action bar / Veto bar never covers the last block.
- **When the turn ends** (banned, passed, picked → Veto, Host override) the block stays as a result until the next spin / until the Clip opens, then leaves; the stage reflows with Flip (`dur-slow`, `ease-out`; reduced: instant).

## AufholjagdBlock
**Scope:** new · **Ref:** A1–B10

The shell both panels share: one `role="region"` block on the stage.

- **Props:** `kicker` („Loser’s Advantage“ | „Loser’s Pick“), `icon` (`ban` | `check` | `ferris-wheel`), `title`, `text`, `pill?`, `emphasis: act | wait | result`
- **Elements:** icon disc 40 (2.5 px line) · kicker 12 / 800 caps ink-2 · pill 24 (ink on paper) · h2 Lilita 32 desktop / 28 phone · text 15 / 600 ink-2 · body slot · actions slot.
- **Emphasis:** `act` (acting Party) = 3 px line + `shadow-card`, icon disc `hot` (ban) or `primary` (pick). `wait` = `bw` line + `shadow-sm`, icon disc `paper-2`. `result` = as `wait`, icon disc per result.
- **Desktop / phone:** padding 20 22 / 16. On phone the actions move out of the block into the action bar (see panels).
- **Accessibility:** `role="region"` + `aria-labelledby` the h2. Title changes are announced once via the page live region (polite): „Loser’s Advantage: Wilde Gurken bannen“, „Pixel Panik ist raus“.

## LoserBanPanel (change)
**Scope:** 1.0 · **Ref:** A1–A8, C1–C4

- **Props / variants:** `turn: { round, order: PartyRef[], index, bans: { partyId, gameId | null, by }[] }`, `wheelEntries: { id, name }[]` (same order as the wheel, so the dot colour = slice colour), `myParty?: PartyRef`, `role: player | stands | host`, `format: teams | ffa`, `mark?: { gameId, by: UserRef }` (only delivered to the acting Party), `host: { name, isMe }`. Emits `mark(gameId)`, `ban(gameId)`, `pass()`.
- **States:**
  - **we ban** [A1, A2, C4]: radio chips of the wheel's games, 2 columns (desktop and phone), 48 min height, dot 18 in the slice colour. Marked chip = `hot` fill, 3 px line, `shadow-btn`, ban glyph (desktop). In Teams the mate's mark shows the mate's avatar 26 on the chip and the line „Ronja hat Pixel Panik markiert. Wer von euch hält, bannt für alle.“ Actions: HoldToConfirmButton `variant hot` „{Spiel} bannen“ + help „1 Sekunde halten“ · AppButton „Kein Ban“ (plain, no hold).
  - **holding** [A2]: HoldToConfirmButton holding (fill, „Halten …“).
  - **they ban** [A3, A4]: `wait` block: Party mark 36 + member avatars 36 (team ring) + „Mats und Ronja überlegen“ / „Pia überlegt“ with three static dots. Stands add „Du schaust von der Tribüne zu. Bannen dürfen nur die Letzten.“ The mark is **not** shown.
  - **two Trailing Parties** [A5, A6]: order strip (2 columns desktop, 1 phone): number · mark · name · „Turmbau Turbo gebannt“ + success check, or „Jetzt dran“ (3 px line). Already banned games stay as dashed, struck chips „Gebannt“ at the end of the grid. Pill „Gleichauf hinten · 2 von 2“.
  - **banned** [A7, C3]: `result`: cover 64 (dimmed, struck) · name · „Gebannt von Wilde Gurken · Ronja“ · GameCard ban stamp „Gebannt“ (`hot`). Text ends with „Sanne dreht gleich.“ / „Du kannst drehen.“
  - **passed** [A8]: `result`, stamp „Kein Ban“ (`surface`), „Pia lässt alle 8 Spiele drauf.“
  - **too slow** (Teams, two members hold at once): the server keeps the first `ban`; the other hold drains and a toast says „Ronja war schneller.“ (existing pattern `errors.slotTaken`).
- **Slots:** —
- **Desktop / phone:** Desktop: actions inline under the grid (hold flex 1 min 240, „Kein Ban“ beside). Phone: action bar fixed above the TabBar (`bottom: 64`, `layer-sticky`): „Kein Ban“ 56 + hold 56 flex 1, help line centred under it.
- **Accessibility:** chips are `role="radiogroup"` „Spiel zum Bannen“ with `role="radio"` (roving tabindex, arrows move, Space marks). Banned chips `aria-disabled`. Mate avatar has `aria-label` „Ronja hat das markiert“. Hold = HoldToConfirmButton rules (Space/Enter held). The order strip is an `<ol>` with `aria-current="step"`.
- **Motion:** see 04-motion addition.

## LoserPickPanel (change)
**Scope:** 1.0 · **Ref:** B1–B10, C5–C7

- **Props / variants:** `turn: { round, partyId | null, attempt, reason?: 'tied' | 'none' }`, `pool: { id, name, cover, players, minutes, state: open | played | vetoed }[]`, `picked?: { gameId, by }`, `myParty?`, `role`, `format`, `mark?` (acting Party only). Emits `mark(gameId)`, `pick(gameId)`.
- **States:**
  - **we pick** [B1, B2]: the whole pool as GameCards, 4 columns desktop / 2 phone, gap 12; cover 74 / 64. Played games stay in place: dashed, 45 % content, stamp „Gespielt“. Marked card: 3 px `focus` line, `shadow-card`, check badge 30 `primary`; mate avatar top left. HoldToConfirmButton `variant primary` „{Spiel} wählen“.
  - **they pick** [B3, B4]: `wait` block as LoserBanPanel. Others are told they get 60 s for a Veto; Stands: „Von der Tribüne aus schaust du zu. Vetos haben nur Parteien.“
  - **chosen = Veto window** [B5–B7]: `result` with the picked cover 112 × 72 / 84 × 56 and „2–8 · 15 min · gewählt von Wilde Gurken · Ronja“. VetoWindow runs unchanged (Clip first, 60 s); see VetoWindow for the picking Party and the Stands.
  - **again** [B8]: pill „2. Pick“ (attempt), vetoed game stamped „Veto“ (`hot`) and disabled; nothing marked → hold shows the locked look „Erst ein Spiel antippen“ / „Dann 1 Sekunde halten“.
  - **wheel's turn** [B9, B10, C7]: no panel; `AufholjagdBlock` (icon `ferris-wheel`) „Diesmal dreht das Rad“ beside the StageWheel, with the tied Parties as rows (mark · name · points) or, before game 1, the plain explanation.
- **Desktop / phone:** hold inline full width under the grid on desktop; phone action bar as LoserBanPanel (no „Kein Ban“: passing a pick is not offered, see Decisions).
- **Accessibility:** grid = `role="radiogroup"` „Spielepool“; played / vetoed cards `aria-disabled` and their stamp is in the accessible name („Nebelhafen, gespielt“).

## StageWheel (change)
**Ref:** A1–A8, B9, B10, C3, C7

LuckyWheel itself is unchanged (`entries` shrink by one when a ban lands → its „slice removing“ state). The stage card around it gets one status line under the wheel's own caption: pill 30, `paper-2`: „Wartet auf den Ban“ / „Wartet auf den zweiten Ban“ (clock) · „Bereit zum Drehen“ · Host when spinning is allowed: „Du drehst: Mitte antippen oder Dock“ (crown). The hub is the spin button only for the Host and only when spinning is allowed; otherwise Compibert's head as today. Desktop wheel 380, phone 300.

## GameCard (change)
- New `stamp: 'ban' | 'veto' | 'played'`. `played` = `surface` stamp „Gespielt“, same shape and motion as the ban stamp; card dashed, content 45 %. `veto` = `hot` stamp „Veto“.

## VetoWindow (change)
- Two new locked reasons for the hold (dashed, `paper-2`, `aria-disabled`): `ownPick` „Euer Pick, kein Veto“ / „Dein Pick, kein Veto“ (lock) and `stands` „Von der Tribüne kein Veto“ (eye). The line under the game: „Wilde Gurken haben gewählt“. Desktop: bar at the bottom of the stage (`layer-veto`); phone above the TabBar.

## Leaderboard (change)
**Ref:** E1–E4

- **Row prop:** `catchup?: 'bans' | 'banned' | 'picks'`. Pill 26 after the name (and after „Du“ / „Ihr“): ink fill, paper text, icon 13 + „Bannt“ / „Sucht aus“; `banned` = `paper-2`, ink-2, check, „Hat gebannt“ (only while the second of two Trailing Parties bans).
- **Shown only while the turn is open.** Gone after the ban / pass / pick. Never in the wheel's turn. No row tint.
- **Accessibility:** part of the row's label: „Platz 4, Wilde Gurken, 3 Punkte, bannt“.

## HostDock (change)
**Ref:** C1–C7. Max 3 + „Mehr“, exactly one primary.

| Situation | Primary | Secondary | Mehr |
|---|---|---|---|
| Party bans (one or two) | „Drehen“ `aria-disabled`, reason „Wilde Gurken bannen noch“ as a tooltip pill above the dock | „Ohne Ban drehen“ → confirm | Spiel direkt setzen, Einladen, Einstellungen |
| Banned / passed | „Drehen“ | „Spiel direkt setzen“ | … |
| Party picks / picks again | „Nächstes Spiel setzen“ (sub on phone: „Wilde Gurken suchen gerade aus“) | — | … |
| Veto window | „Veto-Fenster läuft“ disabled (existing) | „Nächstes Spiel setzen“ | … |
| Wheel's turn (Pick) | „Drehen“ | „Nächstes Spiel setzen“ | … |

- **Confirm „Ohne Ban drehen?“** [C2]: Dialog (desktop 520 centred, phone bottom sheet), body „Wilde Gurken haben noch nicht gebannt. Drehst du jetzt, verfällt ihr Ban für diesen Dreh. Beim nächsten Dreh darf wieder bannen, wer dann hinten liegt.“, buttons „Abbrechen“ · „Trotzdem drehen“ (primary).
- **Phone:** the crown 56 sits 14 px above whatever is lowest (TabBar 64, action bar +96, Veto bar +132). The sheet lists the same actions; a disabled one shows its reason as the sub line.
- A Host inside the acting Party [C4] gets the „we“ panel **and** the dock; nothing merges.

## NextGamePicker (change)
- New prop `interrupts?: { party, kind: 'pick' }` → one line under the title [C6]: „Wilde Gurken suchen gerade aus. Setzt du ein Spiel, ist ihr Pick für Spiel 4 vorbei. Vetos gibt es danach nicht.“ Rest unchanged.

## ModeStep (change)
**Ref:** D1–D3 (`App Vorbereitung` step 5 „Auswahlmodus“)

- RadioCardGroup options: Admin-Wahl · Lucky Wheel · Pick & Ban · **Loser’s Pick** (no longer `planned`). The planned card **Loser’s Advantage goes**; `modes.plannedNote` goes.
- **Lucky Wheel options** (SettingsRow + ToggleSwitch, 2 columns desktop / 1 phone): „Pseudo-Games“ · **„Loser’s Advantage“** (badge „Aufholjagd“, help „Wer hinten liegt, bannt vor jedem Dreh ein Spiel vom Rad. Ab dem zweiten Spiel.“) · Drehdauer.
  - LA **on** [D2] → Pseudo-Games is switched off and `disabled` with `disabledReason` „Geht nicht mit Loser’s Advantage: Wer bannt, muss sehen, was auf dem Rad ist.“; a status line (`role="status"`) tells it once. LA off again → Pseudo-Games becomes available (stays off).
- **Loser’s Pick options** [D3]: „Pool-Vorschau“ on + `disabled` with reason „Bei Loser’s Pick immer an: Wer aussucht, muss den Pool kennen.“ · „Vetos pro Partei“ stepper. Note: „Liegt niemand oder liegen mehrere gleichauf hinten, dreht das Glücksrad mit dem Pool. Bans gibt es dabei nicht: Loser’s Advantage gehört zum Lucky Wheel.“
- **Exclusion LA ↔ LP:** by structure. The switch exists only under Lucky Wheel; choosing Loser’s Pick hides it and the server rejects `loserAdvantage: true` with `mode: loserPick`.
- HowWePlayCard „Auswahl“ row: „Lucky Wheel · Loser’s Advantage“ or „Loser’s Pick“.

---

## 04-motion addition
§ Aufholjagd. Nothing loops (EventPage rule): the „überlegt“ dots are static.

| Moment | Motion | Reduced |
|---|---|---|
| Block enters / leaves the stage | stage Flip `dur-slow` `ease-out` | instant |
| Mark a chip / card | fill + border swap `dur-fast` `ease-snap`; card lift `translateY(-2px)` + `shadow-card` `dur-base` `ease-out` | swap only |
| Mate's mark arrives | avatar 26 `scale .6 → 1` `dur-base` `ease-pop` | fade `dur-fast` |
| Hold | HoldToConfirmButton (`dur-hold`, fill linear, drain 0.2 s) | same fill |
| Ban lands | chip → block result cross-fade `dur-base` `ease-out`; stamp „Gebannt“ = GameCard ban stamp (`scale 2.2 → 1`, `rotate −8°`, `dur-slow`, `ease-pop`); wheel „slice removing“ starts at the same time (04-motion § Wheel) | stamp without scale; slice removed at once |
| Kein Ban | result cross-fade `dur-base`; stamp „Kein Ban“ as above | no scale |
| Second Party's turn | strip: current step border/background `dur-base` `ease-out`, sound `pb-turn` | no sound change, instant |
| Pick lands | marked card Flip into the result cover `dur-slow` `ease-out`, then VetoWindow opens as today | instant |
| Veto → again | „Veto“ stamp on the card (ban-stamp motion), block title swap `dur-base` | no scale |
| Leaderboard pill | in/out `opacity` + `scale .9 → 1` `dur-base` `ease-out` | opacity only |

Desktop and phone identical; on phone the action bar slides up `translateY(100%) → 0` `dur-base` `ease-out` when the turn opens (reduced: instant).

## Copy keys
`{party}` = Team name or Display name; keys end in `.teams` / `.ffa` where the verb differs (plural vs singular), `.we` for the acting Party's own view. `{host}` resolves to „du“ when the viewer is the Host (`hostSpins` → „du drehst“ / „{name} dreht“).

```
catchup.kicker.ban               Loser’s Advantage
catchup.kicker.pick              Loser’s Pick
catchup.pill.last                Letzter Platz
catchup.pill.tied                Gleichauf hinten
catchup.pill.tiedStep            Gleichauf hinten · {n} von {total}
catchup.pill.attempt             {n}. Pick
catchup.thinking.teams           {names} überlegen
catchup.thinking.ffa             {name} überlegt
catchup.tooSlow                  {name} war schneller.

ban.we.title.teams               Ihr dürft bannen
ban.we.title.ffa                 Du darfst bannen
ban.we.text.teams                Werft ein Spiel vom Rad, bevor {hostSpins}. Oder lasst alle drauf.
ban.we.text.ffa                  Wirf ein Spiel vom Rad, bevor {hostSpins}. Oder lass alle drauf.
ban.we.tied.teams                Ihr und {party} liegt gleichauf hinten. Jede Partei wirft ein Spiel vom Rad, in der Reihenfolge der Teams. Danach {thenSpins}.
ban.we.tied.ffa                  Du und {party} liegt gleichauf hinten. Jede:r wirft ein Spiel vom Rad, in der Reihenfolge der Plätze. Danach {thenSpins}.
ban.marked                       {name} hat {game} markiert. Wer von euch hält, bannt für alle.
ban.markedAria                   {name} hat das markiert
ban.gridAria                     Spiel zum Bannen
ban.hold                         {game} bannen
ban.pass                         Kein Ban
ban.they.title.teams             {party} bannen
ban.they.title.ffa               {party} bannt
ban.they.text.teams              {party} liegen hinten und dürfen ein Spiel vom Rad werfen. Danach {thenSpins}.
ban.they.text.ffa                {party} liegt hinten und darf ein Spiel vom Rad werfen. Danach {thenSpins}.
ban.they.tiedTitle               {a} und {b} bannen
ban.they.tiedText                Beide liegen gleichauf hinten. Jede Partei wirft ein Spiel vom Rad, nacheinander. Danach {thenSpins}.
ban.stands                       Du schaust von der Tribüne zu. Bannen dürfen nur die Letzten.
ban.step.done                    {game} gebannt
ban.step.now                     Jetzt dran
ban.done.title                   {game} ist raus
ban.done.text                    {party} {have} gebannt. Noch {n} Spiele auf dem Rad. {next}
ban.done.by                      Gebannt von {party} · {name}
ban.stamp                        Gebannt
ban.passed.title                 Kein Ban
ban.passed.text                  {party} {let} alle {n} Spiele drauf. {next}
ban.passed.by                    Entschieden von {party}
ban.next.other                   {host} dreht gleich.
ban.next.host                    Du kannst drehen.

pick.we.title.teams              Ihr sucht Spiel {n} aus
pick.we.title.ffa                Du suchst Spiel {n} aus
pick.we.text.teams               Ihr liegt hinten. Die anderen haben danach 60 Sekunden für ein Veto, ihr nicht.
pick.we.text.ffa                 Du liegst hinten. Die anderen haben danach 60 Sekunden für ein Veto, du nicht.
pick.marked                      {name} hat {game} markiert. Wer von euch hält, wählt für alle.
pick.gridAria                    Spielepool
pick.hold                        {game} wählen
pick.holdEmpty                   Erst ein Spiel antippen
pick.holdEmptyHelp               Dann 1 Sekunde halten
pick.stamp.played                Gespielt
pick.stamp.vetoed                Veto
pick.they.title.teams            {party} suchen aus
pick.they.title.ffa              {party} sucht aus
pick.they.text.teams             {party} liegen hinten und bestimmen Spiel {n}. {after}
pick.they.text.ffa               {party} liegt hinten und bestimmt Spiel {n}. {after}
pick.after.teams                 Danach habt ihr 60 Sekunden für ein Veto.
pick.after.ffa                   Danach hast du 60 Sekunden für ein Veto.
pick.after.stands                Danach haben die anderen Parteien 60 Sekunden für ein Veto.
pick.stands                      Von der Tribüne aus schaust du zu. Vetos haben nur Parteien.
pick.chosen.title                {party} {have} gewählt
pick.chosen.we.teams             Jetzt haben die anderen 60 Sekunden für ein Veto. Bei eurem eigenen Pick habt ihr keins.
pick.chosen.we.ffa               Jetzt haben die anderen 60 Sekunden für ein Veto. Bei deinem eigenen Pick hast du keins.
pick.chosen.other.teams          Gefällt’s euch nicht? Ihr habt 60 Sekunden für ein Veto.
pick.chosen.other.ffa            Gefällt’s dir nicht? Du hast 60 Sekunden für ein Veto.
pick.chosen.stands               Die anderen Parteien haben 60 Sekunden für ein Veto.
pick.chosen.by                   gewählt von {party} · {name}
pick.again.title.teams           Sucht nochmal aus
pick.again.title.ffa             Such nochmal aus
pick.again.text                  {vetoer} {have} ein Veto eingelegt. {game} fliegt aus dem Pool. {weChoose} wieder, die anderen können wieder vetoen.
pick.again.they.title            {party} {search} nochmal aus
pick.again.they.text             Veto von {vetoer}. {game} ist raus.
pick.wheel.title                 Diesmal dreht das Rad
pick.wheel.tied                  {a} und {b} liegen gleichauf hinten. Dann sucht niemand allein aus: das Glücksrad bestimmt Spiel {n} aus dem Pool. Vetos wie immer, für alle.
pick.wheel.none                  Noch liegt niemand hinten. Das erste Spiel bestimmt das Glücksrad, danach sucht immer aus, wer auf dem letzten Platz steht.

rounds.banNext                   {party} {ban}, dann wird gedreht.
rounds.banTied                   {a} und {b} bannen nacheinander, dann wird gedreht.
rounds.ready                     Das Rad ist bereit.
rounds.pickNext                  {party} {search} aus.
rounds.byWheel                   Das Glücksrad bestimmt das Spiel.
wheel.waitBan                    Wartet auf den Ban
wheel.waitBan2                   Wartet auf den zweiten Ban
wheel.ready                      Bereit zum Drehen
wheel.youSpin                    Du drehst: Mitte antippen oder Dock
veto.lock.ownPick.teams          Euer Pick, kein Veto
veto.lock.ownPick.ffa            Dein Pick, kein Veto
veto.lock.stands                 Von der Tribüne kein Veto
veto.picked                      {party} {have} gewählt
standings.catchup.bans           Bannt
standings.catchup.banned         Hat gebannt
standings.catchup.picks          Sucht aus

host.spinNoBan                   Ohne Ban drehen
host.waitBan                     {party} {ban} noch
host.nextGame                    Nächstes Spiel setzen
host.picking                     {party} {search} gerade aus
host.noBan.title                 Ohne Ban drehen?
host.noBan.text                  {party} {have} noch nicht gebannt. Drehst du jetzt, verfällt {their} Ban für diesen Dreh. Beim nächsten Dreh darf wieder bannen, wer dann hinten liegt.
host.noBan.ok                    Trotzdem drehen
nextGame.interruptsPick          {party} {search} gerade aus. Setzt du ein Spiel, ist {their} Pick für Spiel {n} vorbei. Vetos gibt es danach nicht.

setup.loserAdv.label             Loser’s Advantage
setup.loserAdv.help              Wer hinten liegt, bannt vor jedem Dreh ein Spiel vom Rad. Ab dem zweiten Spiel.
setup.loserAdv.badge             Aufholjagd
setup.pseudo.lockedByAdv         Geht nicht mit Loser’s Advantage: Wer bannt, muss sehen, was auf dem Rad ist.
setup.pseudo.turnedOff           Pseudo-Games ist jetzt aus. Schaltest du Loser’s Advantage wieder aus, kannst du sie wieder einschalten.
setup.poolPreview.label          Pool-Vorschau
setup.poolPreview.help           Alle sehen den Spielepool schon vor dem Start.
setup.poolPreview.lockedByPick   Bei Loser’s Pick immer an: Wer aussucht, muss den Pool kennen.
setup.loserPick.wheelNote        Liegt niemand oder liegen mehrere gleichauf hinten, dreht das Glücksrad mit dem Pool. Bans gibt es dabei nicht: Loser’s Advantage gehört zum Lucky Wheel.

activity.catchup.banTurn         {party} {lie} hinten und {may} bannen
activity.catchup.noBan           {party} {ban} nicht
activity.catchup.pickTurn        {party} {search} Spiel {n} aus
activity.catchup.picked          {party} {have} {game} gewählt
activity.catchup.wheelTie        Gleichauf hinten: das Glücksrad bestimmt Spiel {n}
live.catchup.ban                 Loser’s Advantage: {party} {ban}
live.catchup.pick                Loser’s Pick: {party} {search} aus
```
Existing keys reused: `activity.ban`, `activity.veto`, `hold.holding` („Halten …“), `veto.hold`, `host.spin`, `host.setGame`, `host.vetoRunning`, `errors.slotTaken` pattern. Removed: `setup.modes.plannedNote`, `setup.modes.loserAdv.*` card (name/desc move to `setup.loserAdv.*`), `setup.info.loserAdv.warn` (now the lock reason).

## Decisions
1. **One block, two panels.** Ban beside the wheel (the wheel shows what is banned), pick in the wheel's place (no wheel to watch). Offene Runden keeps its place.
2. **Any member of the acting Team can mark and hold;** the mark is shared live inside the Party only (not the Host, not other Parties). First completed hold wins.
3. **No clock** on ban or pick, as in Pick & Ban. The Host moves things on with „Ohne Ban drehen“ / „Nächstes Spiel setzen“.
4. **„Kein Ban“ is a plain button** (passing keeps every game, so it costs little). **Passing a pick is not offered:** a Party that does not want to choose can wait for the Host.
5. **Banned games leave for the Session,** like drawn and vetoed games.
6. **Two Trailing Parties in Loser's Advantage ban one each, in Team order** (Seat order in Alle gegen alle). **Everyone tied** (e.g. all on 0) = nobody trails = no ban.
7. **Loser's Pick with a tie for last or before game 1 → the wheel** with the remaining pool; every Party may Veto, including the tied ones.
8. **The picking Party has no Veto** on its own pick; after a Veto the same Party picks again (attempt counter), as long as it is still last.
9. **Host override ends the turn without Veto** („Nächstes Spiel setzen“ behaves as today's direct set).
10. **Standings mark: recommended** (E1), verb pill only while the turn is open; E4 (no mark) rejected.
11. **Tiebreaker:** neither rule applies (existing tiebreaker copy: own wheel, no bans).
12. **Loser's Advantage excludes Pseudo-Games;** LA and LP exclude each other by structure.

## Open questions → issues to file
1. **Realtime events.** Extend `loser.banTurn {round, order[], index}`, `loser.banned {partyId, gameId | null, by}`, `loserpick.turn {round, partyId | null, attempt, reason}`, add `loserpick.picked {partyId, gameId, by}` and a Party-scoped `catchup.mark {gameId, by}` (never broadcast). Label: backend.
2. **Pool size with Loser's Advantage.** Each spin can now remove two games (ban + draw), with a tie three. The setup warning „Leg genug Spiele aufs Rad“ should count `(games − 1) × 2 + games`. Label: question for product (is the warning enough, or a hard minimum?).
3. **Tie order alternative.** Team / Seat order is simple and visible. Alternative: whoever has been last longer goes first. Keep unless playtests complain. Label: question.
4. **Pseudo-Games and Loser's Pick wheel turns.** Should the wheel's turn in Loser's Pick (tie / game 1) honour Pseudo-Games? This hand-off says no (the pool is public by „Pool-Vorschau“). Label: question.
5. **Optional clock.** If groups stall, a 60 s clock (Host setting) could auto-pass the ban / hand the pick to the wheel. Label: post-1.0.
6. **Picking Party loses last place mid-turn** (Host corrects a result while they pick): the turn restarts for the new Trailing Party with „{party} liegen jetzt hinten“; the mark is dropped. Needs a toast key. Label: question.

## Deviations

What Release 0.30 (spec #1060, tickets #1062 to #1064, #665, #666, and the pass that finished the hand-off's action bar and motion) built differently from this note, and why. Where the decisions of the build and this note differ, the build follows the decisions.

**Rules**

- **Several Trailing Parties ban at the same time** (Decisions 6 here): no Team or Seat order, no order strip, no „Jetzt dran“, no „Gleichauf hinten · 2 von 2“ pill and no `pb-turn` sound. Each Trailing Party bans or passes once; when two ban the same game, both bans count and the game leaves once. A viewer outside sees one row per Party with its state; the acting Party sees the other's ban as a struck chip.
- **When a turn opens:** a ban or pick turn opens only while no drawn game awaits its Result (the operator's decision after #666). While a Round waits for its Result the Host may spin, also under Loser's Pick, and nobody bans or picks.
- **A ban lasts for the whole Event,** not for the Session (Decisions 5): a banned game is never on the wheel again, the Host's direct set refuses it, and the picker of the next game lists it as „Gebannt“.
- **A Party, never a Player:** no ban, pass or pick names or stores the Player who pressed („Gebannt von Wilde Gurken“, not „· Ronja“; no „Ronja war schneller“ toast: a lost race is the server's refusal, which names nobody).
- **No shared mark** (Decisions 2): a Player's marked chip or card stays on their device; no mate avatar, no „{name} hat {game} markiert“ line, no `catchup.mark` message.
- **The turn entries are written by the Event read,** once per Party and Round, when the first read finds the turn open: a turn is derived, so no write opens it. A Party that bans or picks before any read gets no turn entry.
- **„Pool vorher zeigen“ off under Loser's Pick is refused** by the server (`pool_preview_fixed`), as a Hidden wheel is; the setup always sends it on.
- **Pseudo-Games and Loser's Advantage lock each other** with their reasons; neither switches the other off, so there is no status line „Pseudo-Games ist jetzt aus“. The switch has no „Aufholjagd“ badge (it would repeat the label).

**Words** (decision 17)

- No „Letzter Platz“, „auf dem letzten Platz“ or „die Letzten“: „liegt hinten“. So the pill „Letzter Platz“ is gone; the block's pill only counts a repeated pick („2. Pick“).
- No „60 Sekunden“ and no Veto line where no window opens: a pick tells the others that they „können danach ein Veto einlegen“ only while a Party other than the picker has one left, and says „Was ihr wählt, wird gespielt“ otherwise.
- The switch says „vor jedem neuen Spiel“, not „vor jedem Dreh“ (a re-spin brings no ban); the confirm „Ohne Ban drehen?“ says that the ban lapses for this game and that the next game brings a new one.
- The NextGamePicker's pick line drops „Vetos gibt es danach nicht“ (decision 9): „Veto erlauben“ works as in every mode.
- The feed's verbs are singular in Teams too („Wilde Gurken liegt hinten und sucht Spiel 4 aus“), as the feed's other sentences; the pick's own lines in the block keep the plural.
- The keys live in the app's namespaces, not the note's: `catchup.*` for both blocks, `table.catchup.*` for the pill, `dock.*`, `nextGame.*`, `veto.*`, `setup.mode.*`, `activity.<name>` (flat).

**Screens**

- **The phone's action bar floats like the Veto bar** (`CatchupActionBar`): a rounded bar 10 px from the screen's edges, 90 px above the bottom, on `layer-sticky`, not a strip flush on the TabBar. With the Host's dock on the page it stands above the crown (162 px), as the Veto bar does, instead of the crown moving up above it. „Kein Ban“ comes first and the hold takes the rest of the row; the help line is the hold's own, under the hold. From 980 px (the app's `md`) the actions stay in the block. The stage keeps room under its last block while the viewer's Party bans or picks (160 px, 230 px for a Host; from `md` none extra). The bar and the Veto bar never show together: no turn is open while a drawn game awaits its Result.
- **Motion as built** (`app/utils/rounds/catchup-motion.ts`; 04-motion § Aufholjagd points here). It plays only for a change the page sees; a state found on a load or a late join plays nothing.
  - The mark: a chip's fill and border swap in `dur-fast` `ease-snap`; a card lifts (Tailwind's `translate`, not `transform`) with its shadow in `dur-base` `ease-out` and swaps its border in `dur-fast` `ease-snap`. Reduced: the swap at once, no lift.
  - A ban or „Kein Ban“ that lands: the Party's result fades in over `dur-base` `ease-out` where the chips or its thinking stood (the new side of the cross-fade only: what it replaces goes at once), and its stamp lands from `scale 2.2` in `dur-slow` `ease-pop`; the stamp's tilt is its own and does not move. Reduced: the stamp fades in over `dur-base` without a scale. With several Trailing Parties the row's small badge takes the stamp's motion.
  - A pick that lands: on the device that marked the game the Party picked, the result's cover flips from that card's box into its place (`dur-slow` `ease-out`); a teammate's pick of another game, and every other viewer, gets the block's change without a flip, since they had no card there. Reduced: nothing moves. The wheel is not remounted for it: under Loser's Pick it is not on the stage while a Party picks or its window runs.
  - „Veto“ → again: the vetoed card's „Veto“ stamp lands as the ban's stamp does when the picking Party's cards come back. The block's title swaps with a fade (`dur-base` `ease-out`) on every title change, not only this one; reduced keeps the fade (an opacity).
  - The Standings' pill comes and goes with its opacity and `scale .9 → 1` in `dur-base` `ease-out`; reduced: the opacity only. A pill that turns from „Bannt“ into „Hat gebannt“ changes in place.
  - The action bar rises `translateY(100%) → 0` in `dur-base` `ease-out` (`animate-bar-in`); reduced: at once. It leaves at once with the turn.
  - Not built: the block's Flip into and out of the stage (the stage's own motion, as for every block), the mate's mark, the second Party's turn and `pb-turn` (Rules above). A banned slice leaves with the wheel's existing refill motion when each device reads the Event again.
- **The hub is no spin button,** and there is no „Du drehst: Mitte antippen oder Dock“: the wheel's status pill shows only during a ban turn („Wartet auf den Ban“, „Bereit zum Drehen“).
- **Who acts next** is not repeated in „Offene Runden“; the block and the Standings' pill say it.
- **Host dock:** a waiting spin's reason is the dock's tooltip and sheet line, not a pill above the dock. While a Party picks, „Nächstes Spiel setzen“ is the primary with no sub line (the block and the pill say who picks), and the refused spin is not in the dock; while the wheel decides, the set sits beside the spin and „Einladen“ moves into Mehr. A Host inside the acting Party gets the panel and the dock.
- **LoserPickPanel:** the cards show cover, name and players, and the result's line „{players} · gewählt von {party}“, without the minutes: a game has no play time in the library, so none reaches the Event read. The players are counted as every game card counts them („bis 8“ for 2 to 8, „3–6“; none without a count), not „2–8“. A card that left the pool says „Gespielt“ (it has a Result) or „Veto“ (any other way out). The block's title after the pick is „Ihr habt gewählt“ / „Du hast gewählt“ for the picking Party.
- **The wheel's turn under Loser's Pick** tells „first game“ and „everyone level“ apart, and lists the tied Parties with their points; it names no Party in the feed („Gleichauf hinten: Das Glücksrad bestimmt Spiel 4“, only while several Parties trail).
- **The Stands** get no Veto bar, so no „Von der Tribüne kein Veto“ lock: the block and the Veto window tell them who may veto. The picking Party's Veto bar shows „Euer Pick, kein Veto“ / „Dein Pick, kein Veto“, locked, without a hold.
- **A banned game's cover** shows only to a viewer who may see the pool's pictures; else a ban icon tile with the name.
- The setup's info sheet for Loser's Pick and the line under the mode's options say why Pseudo-Games is not there; the note's `setup.loserPick.wheelNote` is folded into that line.
