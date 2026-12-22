# A Pairing plan sits on top of the Parties and the Rounds

A Tournament bracket and a League are not Formats of their own. Teams and free-for-all still say who a Party is; a **Pairing plan** (UI: Spielplan) says who plays whom. Each **Pairing** is one Round for two Parties: the Selection mode finds its game as always, only the two Parties veto, ban, pick and get a Place, everybody else watches. An Event without a plan is what it was.

The plan is computed, not stored. An Event keeps the plan's settings, the seeding drawn at the first Session start and the Walkovers the Host gave; a Round keeps the number of its Pairing, and so does a turn of Pick & Ban. Who plays the semi-final, who is still in and the Standings follow from those and the Results every time they are asked for, as the Standings of an ordinary Event do. So a corrected Result moves the bracket by itself, and nothing can disagree with the Results.

Rejected:

- **A Format value per plan** (`bracket`, `league`): a bracket of teams and one of single Players would need two values, and every check for free-for-all would have to learn both.
- **A table of Pairings** written ahead: a Correction would have to rewrite rows, and the League would write up to 28 of them that say nothing the seeding does not.
- **The Host choosing the next Pairing.** The order is fixed and the next Round goes to the first Pairing that can be played. Several Rounds can be open at once, so a Party that is slow holds nobody up.

## Consequences

- The Game count and the Points table are the plan's, not the Host's: a bracket has one Round per Pairing, and a win counts one point. Both stay in their columns, so the previous deployment and every reader of them keep working.
- The winner of a Pairing cannot be corrected once the Pairing it leads to has begun. The Host puts that Round back first. What holds no game yet does not count as begun and gives way: a running turn of Pick & Ban is cancelled, a Round that waits for a respin is put back.
- Nobody trails in a bracket, since whoever is still in has won everything, so Loser's Pick and Loser's Advantage do not go with it.
- A bracket has no Tie (ADR 0014 stays for every other Event) and never gets a last game.
- The League adds an arm to the plan's settings and its own Standings; the columns, the Walkovers, the next Pairing and the rules about the two Parties are the bracket's.
- The rules, with every edge, are in `docs/design_handoff_compies/31-turnierbaum-und-liga.md`.
