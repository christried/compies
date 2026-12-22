# 30 Eigene Icons (the own icon set)

Release 0.37 (#1135). Decided and drawn in the app itself, not in Claude Design. It replaces stock Lucide for the things the nav, the tab bar, the Host dock and the main buttons show, and changes the stroke of every icon that stays Lucide. It supersedes 02-components § AppIcon and the Lucide line of 07.

**The idea:** the icons are the smallest prints in the app. An ink line, one flat fill, hard corners, like the shapes in the margins (29). They show a game night: a pawn instead of a user, a game box instead of an archive, faders instead of settings.

## How one is built

| Part | Rule |
|---|---|
| Grid | 24; the whole drawing, line included, stays inside it |
| Line | 2.75, square caps, miter joins, the colour of the text beside it |
| Form | straight edges and hard corners; a circle only for what is round (a head, a coin, a wheel, a ticket's notch) |
| Fill | exactly one flat fill (`icon-fill`): the part that names the thing |
| Mark | at most one drawing on the fill (`icon-mark`), 2.75, or 1.9 to 2.25 where three of them share the fill |
| Tilt | only what is thrown on the table or in the hand: the die 6°, the ticket and the card taken out 12° |

| Where | Line | Fill | Mark |
|---|---|---|---|
| Paper, surface | text | `--cp-primary` | Hell: text, Dunkel: #151515 |
| On a colour (button, disc, Team band) | text | #fffdf8 | the same |
| Control that is off | `ink-3` | none | `ink-3` |
| Offset copy of the current tab | `--cp-hot` | `--cp-hot` | `--cp-hot` |

In Dunkel the mark is ink although the line is cream: on a fill only ink shows, as in 28 § Two outlines. The fill switches with the same utilities as the outline (`bg-*`, `on-fill`), so nobody sets it at the call site.

## The set

`app/utils/common/memphis-icons.ts`. Each is a component like Lucide's and goes into `AppIcon` the same way.

| Icon | Is | Stands for | Was |
|---|---|---|---|
| `HouseIcon` | house with its door | Events, home | House |
| `GameBoxIcon` | a board game's box | Archiv | Archive |
| `TakeOutIcon` | a Game's card, pulled out of its tray | „Herausnehmen“: a Game out of the pool | Archive |
| `GamepadIcon` | square-shouldered gamepad | Bibliothek, a Game | Gamepad2 |
| `PawnIcon`, `PawnsIcon`, `InviteIcon` | one pawn, two, one more | Profil and a person, people and teams, Einladen | User, Users, Link and UserPlus |
| `ShieldIcon` | halved coat of arms | Admin, Sicherheit, Vetoes | Shield |
| `BonusShieldIcon` | the same shape whole, with a plus | Bonus-Veto | ShieldPlus |
| `TicketIcon` | admission ticket | the Event tab | LayoutGrid |
| `TrophyIcon` | cup | Tabelle, a win, Siegerehrung | Trophy |
| `SpeechIcon` | a comic's speech bubble | Chat | MessageSquare |
| `MegaphoneIcon` | megaphone | Aktivität | History |
| `CrownIcon` | crown with one stone | the Host | Crown |
| `FadersIcon` | two faders of a mixing desk | Einstellungen | Settings2 |
| `CalendarIcon`, `…Check`, `…Clock`, `…Plus`, `…Minus`, `…X` | one calendar sheet with what is done to the date | dates | Calendar, CalendarDays and the same names |
| `PlayIcon` | triangle | start, play | Play |
| `FinishFlagIcon` | chequered flag | Session beenden | Flag |
| `MedalIcon` | medal with a 1 | Event abschließen, a place | Medal |
| `WheelIcon` | prize wheel on its stand | Glücksrad, Rad drehen | FerrisWheel, and Dices on „Rad drehen“ |
| `DieIcon` | a thrown die | a Game was drawn | Dices |
| `CoinIcon` | thick coin | Münzwurf | Coins |
| `StopwatchIcon` | stopwatch | Countdown, a turn's time | Timer |
| `PadlockIcon` | padlock | locked | Lock |

Read at 16, 20, 24 and 48 px beside the old ones, in both looks, on a yellow and a red button, off and as the current tab. Dropped on the way: a 2 × 2 board and a party hat for the Event tab (a window, a slice of pizza), a wheel with filled slices and a pointer (a radiation sign).

## What stays Lucide

Everything else: signs (check, cross, plus, minus, arrows, chevrons, ban, info), tools (pencil, search, share, link, trash) and what is rare. `.lucide` in `compies-theme.css` gives them the same 2.75 line, square caps and miter joins; their own rounded corners stay. A sign has no fill, a thing has one: that is the difference between the two groups, not the hand they are drawn in.

**For a new icon:** a sign comes from Lucide. A thing that a nav, a dock or a main button shows gets a drawing here, by the table above. Lint refuses the Lucide icons that were redrawn (`eslint.config.mjs`).

## Cost

First load (built, gzip): JavaScript +0.6 KB of 224, CSS +0.2 KB of 24. The Event page loads 1.8 KB less JavaScript than before and four files fewer.
