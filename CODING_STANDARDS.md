# Coding standards

Rules for the code in COMPIES, on top of `GLOSSARY.md` and the ADRs. Rules a tool can check live in `eslint.config.mjs` and the tests; this file holds the judgement calls.

## One home per concern

Each concern below has one home. New code calls it and never keeps a second copy, even one that works.

| Concern | Home |
|---|---|
| A change to an Event: user, body, transaction, locked Event load, publish after commit | `changeEvent` in `server/utils/event-access.ts` (lint refuses `.transaction(` in `server/api/e/**`); Session changes through `changeSessions` in `server/utils/sessions.ts`, which calls it |
| The facts a rule runs on (Sessions, seats, Rounds with draws and Places, Vetoes, Bonus Vetoes, Game pool, latest Coin flip) and each rule's reason for a User at `now` | `readEventState` and the `…Reason` functions in `server/utils/event-state.ts`: the Event read and every write route under `changeEvent` take their facts from it; `test/integration/lock-statements.test.ts` holds the statement budget under the lock |
| A rule both sides enforce (name length, clip, player count, points table, settings) | a pure function in `shared/`, called by the form and by the server parser |
| Request input | `unknown` until a domain parser has checked it; `asRecord`/`isRecord` from `shared/record.ts`, no casts (lint) |
| A User's visible name | `shownName` in `shared/auth.ts` (lint); a Deleted User's name and picture come from `readPerson` (`shared/auth.ts`) on the server and `shownPerson` (`app/utils/common/shown-person.ts`) on the client |
| The address of a User's Profile picture (the uploaded one's key, else the provider's picture, else none) | `profilePicture` in `shared/auth.ts`; `readPerson` calls it |
| The image route's address prefix, `/api/images/`, and every address built on it | `IMAGE_PATH` in `shared/image.ts` |
| The rule that ends a membership (the row, its Seat and Team word, the Votes with their Notes; not for a finished Event) | `endMembership` in `server/utils/invite.ts`: the deletion of a User and the removal of a Member (`server/api/e/[slug]/remove-member.post.ts`) call it; the caller owns the transaction and the room's messages |
| Deleting a User (the database in one transaction, then the Profile picture's object) | `deleteUser` and `removeImages` in `server/utils/delete-user.ts`: `server/api/me.delete.ts`, the Platform admin's `server/api/admin/users/[id].delete.ts` and `deleteAccount` in `server/utils/delete-account.ts` all call them, so none keeps its own list of what a deletion removes; what follows the commit is `afterUserDeletion` in `server/utils/after-user-deletion.ts`, and the Admin page's counts (`deletion.get.ts`) are the dry run of `deleteAccount` |
| Whether a read no longer lists a Member the read before listed | `membershipEnded` in `app/utils/chat/members.ts`: `ChatPanel` and `ActivityFeed` call it |
| What an Appearance is (the list, the guard, the cookie's name and value rule); the users table's CHECK is built from the list | `shared/appearance.ts` |
| Text length | `characterCount` in `shared/text.ts` |
| Dates and times shown to Users | `app/utils/common/berlin-time.ts`, `shared/time.ts` |
| An API error shown to Users | `reasonKey` / `apiErrorKey` and their table in `app/utils/common/api-error.ts` (a screen's own words are a screen entry there, not an override at the call site; `test/unit/api-error.test.ts` checks every code × screen); Event page actions through `useEventMutation` |
| A notice, hint or error line in a page | `NoticeBanner` with its tone |
| Searching and filtering games (the chips, the selects, the sort) | `GameBrowser`; its search field is `SearchField` |
| The search field with the magnifying glass (`disabled` holds its place while a list loads) | `SearchField` (`app/components/form/SearchField.vue`) |
| The look of a filter chip that is a plain button, and the chip shape `FilterSelect` shares | `CHIP_BUTTON`, `CHIP_SHAPE`, `CHIP_ON`, `CHIP_OFF` in `app/utils/form/chip-look.ts` |
| A list page's filters kept in the address (local state, a chip pushes, the search `q` replaces after a pause, back and forward followed) | `useAddressState` in `app/composables/common/useAddressState.ts`: `useRouteFilters` (Bibliothek and the Game browser) and `useArchiveFilters` (Archiv) give it only `read` and `changes`; a third list page is a third such file, never a copy of the rule |
| The Archive's rules: an entry, the result a card may show and when, the list's order | `server/domain/archive.ts` (`archiveEntry`, `archiveResult`, `resultOpen`, `arrangeArchive`); the chips and the search in `shared/archive.ts` (`archiveChip`, `filterArchive`); the Award ceremony's pure reads (`ceremonyViewOf`, `ceremonyShownOf`) in `server/domain/ceremony.ts`. `server/domain/` imports nothing from `server/utils/` (lint) |
| The Team names of all Parties (the Event read, the Archive's Winners) | `composeTeamNames` in `shared/board.ts` |
| Creating or editing an Event's settings | `EventSetupWizard` |
| What a viewer may know of a drawn game | `drawGameKnown` (pure) in `shared/draw-timeline.ts`, `stoppedDraws` (SQL) in `server/utils/draw-timeline.ts` |
| Whether the wheel hides its games now (the Hidden wheel setting until the uncover) | `wheelHidden` in `shared/uncover.ts`: every reader asks it, never the setting alone; the server through `wheelHiddenOf` (and `wheelUncoveredOf`) in `server/utils/event-state.ts`, the page through `viewWheelHidden` in `app/utils/event/event-page.ts` |
| The games on a finished Event's wheel (the Game pool less what a Draw took off it, Archived games included) | `wheelAtFinishOf` in `server/utils/event-state.ts`: the uncover rule after the Finish and every read of the finished wheel ask it; `readPool` keeps a finished Event's Archived games in its `pool` part, and nothing is stored at the Finish |
| What a viewer may know of the Veto allowance | `settingsForViewer` in `shared/settings.ts`: the Event read's `settings` goes through it; the state and the rules keep the true number |
| A Draw's instants and what each decides (due, game known, window open or ended, Vetoes sealed, the Clip's window, `clipLengthOf`) | `shared/draw-timeline.ts`; its SQL twins `stoppedDraws`, `dueDraws` and `movedVetoEnd` (JS side `vetoEndCap`, `vetoEndAfterSkip`) in `server/utils/draw-timeline.ts`, and the Activity feed's own `lte(activity.at, now)` for `INSTANT_ACTIVITY_TYPES` in `server/utils/activity.ts`, kept in step by `test/integration/draw-timeline.test.ts` |
| A GET that must show a settled state (a draw whose instant has passed) | `settleBeforeRead` in `server/utils/rounds.ts`: one cheap select when nothing is due, else a locked transaction that calls `settleDue`. A write goes through `changeEvent`, which settles by itself; lint guards `server/api/e/**` only, so a new timed read calls `settleBeforeRead` instead of opening its own `for('update')` |
| A stage piece: its block and place per page state, who sees it, the moment it rises at, the instants the page reads again at | `app/utils/event/event-stage.ts` (one row per piece; a new piece is a row there and its component); the „Ton aktivieren“ notice is no piece: it sits above the block group in `EventStage.vue` and shares the group's column classes through `STAGE_COLUMN_CLASS` |
| Which sound cue is due at which server time | `app/utils/sound/sound-cues.ts`: the cue player schedules what it returns and never works a time out itself. The plans are `wheelCuePlan`, `wheelVoicePlan` (reads `mascotMoments`), `vetoCuePlan`, `coinCuePlan` (reads `COIN_SPIN_AT` and `COIN_LAND_AT` of `shared/coin.ts`, which the picture's keyframes read too), `ceremonyCuePlan` (reads `ceremonyTimeline` of `shared/ceremony.ts`, never copies a beat) and `tourStepCue`, plus the Standings' `standingsCues` and `claimCues`; an Emote's cue is `emoteCue` (`EMOTE_CUE`, the volume of another Member's Emote, the lateness rule of `vetoArrivalCues`), called by the page's `emote.sent` handler before anything that draws. Which cues lower the Clip's volume: `DUCKING_CUES` in `app/utils/sound/clip-duck.ts`, never a flag of a plan or a cue. The ticks of a count come from `countTicks` (`app/utils/common/count-up.ts`), the ceremony's timings from `STAMP_DELAY_MS` and `countDurationMs` (`app/utils/common/motion.ts`) and `CEREMONY_BONK_MS` (`shared/ceremony.ts`). The cue ids: `CUE_IDS` and `CueId` in `app/utils/sound/cue-ids.ts`, a leaf; `sound-cues.ts` re-exports both. Which files an Event read requests: `CUE_GROUPS`, `reachableGroups` and `cueFilesOf` there; `useCuePlayer` only hands the rule its flags (`groupInputOf`). Each cue's length: `CUE_LENGTHS` in `app/utils/sound/cue-lengths.ts`, a leaf. A new cue is one row in each table keyed by `CueId`, under its group's line |
| Playing a sound cue (the one audio context, scheduling on the audio clock, the Ton gate, the Volume, loading the files) | `app/utils/sound/cue-player.ts` and `useCuePlayer`; `playNow` takes a per-play volume factor, and every log line carries its `volume`; the bus carries the Volume's general level and an Emote cue's own gain the Emote level (`busGain`, `cueLevel`), which the player takes as `volumes` and `setVolumes`; the file folder and extension are in `sound-cues.ts` (`cueFileUrl`). The Event page is the only caller of `useCuePlayer`; a component that shows something a cue goes with asks the page's `playNow` through `useImmediateCue` (`app/composables/sound/useImmediateCue.ts`). The Clip's duck: the player's `onSounding` option (told of each cue `playNow` scheduled, never of a plan's) feeds `createClipDuck` in `app/utils/sound/clip-duck.ts`, which holds every tunable (`CLIP_VOLUME`, `DUCK_VOLUME`, `DUCK_DOWN_MS`, `DUCK_UP_MS`, `DUCK_STEP_MS`; the two volumes are shares of the Clip's level); the Clip overlay attaches the YouTube player's `setVolume` to it through `useClipDuck` (`app/composables/sound/useClipDuck.ts`), and `provideClipDuck` keeps it on the Clip's level (`clipVolume`, general × Clip, `setClipVolume`); the game form's `ClipPreview` gives its own player the same `clipVolume`, with no duck. The duck sets the volume only and never mutes or unmutes |
| The Volume's levels (their defaults, their storage, what they make of a cue's gain and of the Clip's volume) | `app/utils/sound/volume.ts` (`VOLUME_DEFAULTS`, `VOLUME_KEYS`, `loadVolumes`, `saveLevel`, `busGain`, `cueLevel`, `clipVolume`); the one read and write is `useSound()`'s `volumes` and `setVolume`, beside its `enabled` and `toggle`. Ton stays the gate: off is silence and keeps the levels |
| Which file each cue ships and where it is from (credits file, shape, parser) | `public/sounds/cues/credits.json`; its shape and parser in `test/unit/sound-credits.ts` |
| When a form message shows; a group's one line | `useFormAttempt` (the form's „submit tried“ flag), `useTouched` (the shown message and `touch`), `useFieldGroup` (a group's members and its first message), `FieldGroup` and `FieldGroupMember` (the group's line; a member that is no `TextField`), `FieldError` (the red line, `role="alert"`): `TextField`, `DateTimeField` and the Price source call them and draw no line of their own |
| A brand's fill on a button (Discord, Twitch) | `BrandIcon`, the tokens `--cp-discord` and `--cp-twitch` (`app/assets/css/compies-tokens.css`) and `AppButton`'s `discord` and `twitch` variants |
| The colour of the Has voted count (everyone green, some yellow, nobody red) | `voteCountTone` in `app/utils/poll/vote-look.ts`: `EventPoll` and `EventSessions` call it |
| Letting sound through (the first-gesture listener, the „Ton aktivieren“ notice's condition, the page's gesture flag the Clip reads) | `useSoundUnlock`; its `moment` is the page's `running` kind or `ceremonyAwaitsSound`; it calls the cue player's `resume` and never builds an audio context itself |
| The Tour: its steps, run and start rule | `shared/tour.ts`; `tourStartInputOf` there builds the rule's inputs, and `useTour` and `useCuePlayer` both call it |
| Where the Tour's bubble, hole and face stand, and their sizes | `app/utils/tour/tour-placement.ts` (`placeTour`, `tourLayout`, `TOUR_BUBBLE_WIDTH`): `TourFace` and `TourBubble` read the numbers there |
| The Tour's motion (the enter, the step change, the exit, the scroll glide) | `app/utils/tour/tour-motion.ts`; its tests assert the tokens' duration and curve (§ Motion) |
| What is open on the page, for the Tour's calm second | `useOpenLayers`: `useDialog` and `useDropdownMenu` track themselves; a new overlay that opens by a click calls `track` too, or the Tour starts over it |
| The `data-tour` markers the Tour points at | on the Event page's elements, pinned by `test/nuxt/event-page-tour-markers.test.ts` |
| The User's stored Tour version (`user.tourSeen`: read, set seen, reset) | `useTourSeen`: `useTour` finishes and skips through it, the Profil's „Rundgang“ row resets through it |
| The notes document: its parse, its visible-text rule, its length and its link address | `shared/notes-doc.ts`: `parseNotes` (behind the write routes and the editor), `notesHasText` (the one rule for „are there notes“), `notesLength`, `notesLinkHref`, `NOTES_LINK_REL`; a game's limit is `GAME_NOTES_MAX` in `shared/game.ts`, passed to `parseNotes` |
| Rendering a notes document (never `v-html`, ADR 0019) and the one stylesheet for it | `RichNotes` (`app/components/notes/RichNotes.vue`), styled by `app/assets/css/notes.css` only |
| Loading the notes editor where a note is edited, with its failure line and retry | `RichNotesEditorLoader` (`app/components/notes/RichNotesEditorLoader.vue`): the one way to load `RichNotesEditor`; the editor's Tiptap list (`createNotesExtensions` in `app/utils/notes/notes-extensions.ts`) stays in the lazy chunk through the `lazy-chunks-no-prefetch` rule in `nuxt.config.ts` |
| „In this Host's library“, „not Archived“, „a live Event“, „an Event of this Host“, „a played Round“ (every query about the library and the Game pools) | `server/utils/library.ts`: `ownedBy(hostId)`, `notArchived`, `archivedGame`, `hostedEventOf(hostId)` (not deleted, finished ones too), `liveEvent` (any Host's, for the Admin read), `liveEventOf(hostId)`, `playedRound` (a Round with a Result that was not put back) and `poolGames`; a query never spells `games.createdBy`, `games.archivedAt`, the live-Event rule or a played Round's two columns itself |
| The Event notes a Host's page holds, and the pair of a game's Game notes and Event notes | `useEventNotes` and `provideEventNotes` in `app/composables/notes/useEventNotes.ts` (`EventNotesContext`, `SaveEventNotes`); `useNotePair` in `app/composables/notes/useNotePair.ts` gives the pair of blocks |
| The number of the pool a Host sees, for any count the wheel and the pool lists show | `wheelPoolSize` in `app/utils/setup/event-draft.ts` |
| Archiving and restoring a game from the browser | `useGameArchive` in `app/composables/library/useGameArchive.ts` |
| Tags in label order | `sortTagsByLabel` in `shared/game.ts` |
| The Emote bar, the flight and where an arrived Emote is drawn | `EmoteBar`; the layer `EmoteSky` (in the Event page's `layers` slot, on `layer-emote`) with `FlyingEmote`, `EmoteCorner` (the calm variant of Reduced motion) and `EmotePicture` (the Emote with its sender's Profile picture); `useFlyingEmotes` (`app/composables/emote/`): which Emotes are in the air, each one's lane, and `measure`, which reads the Clip's player box (`[data-emote-player]`) and the bars fixed at the bottom (`[data-emote-floor]`); `emoteSeen` in `app/utils/emote/emote-seen.ts` (whether an Emote is drawn at all: the hidden tab, the own Tour, an unknown sender, the cap); every number of the flight (sizes, lanes, cap, duration, path, the stop under the YouTube player, the corner's place) in `app/utils/emote/emote-flight.ts`; `emoteFlight`, `emoteCut`, `emoteCorner`, `emotePop` (the sender's avatar on the Game board) and `emoteRing` in `app/utils/common/motion.ts`; the pictures in `app/utils/emote/emote-art.ts` |
| The text of a Message, its limit and its line breaks | `shared/message-text.ts`: `parseMessageText`, `MESSAGE_MAX`, and `normaliseMessageLineBreaks`, the one rule for line breaks that the parser and the composer's field both call |
| The Chat: reading, writing, deleting | `server/utils/chat.ts` (`messageOfRow`, `readMessagePage`, `writeMessage`, `deleteMessage`; the paged query is `parsePageQuery` in `server/domain/paging.ts`, shared with the Activity feed), the wire shape in `shared/chat.ts`, and in the page `ChatPanel` with `app/utils/chat/chat.ts` (`groupMessages`, `mergeMessages`, `markDeleted`, and `splitMessageText` for links on `notesLinkHref` and `NOTES_LINK_REL`) |
| The writers of a Chat who are no Member of the Event | `readWriters` in `server/utils/chat.ts`, through `readPerson`; Members come from the Event read |
| Which tabs exist, in which order, on which surface, and which count | `TABS` in `app/composables/event/useEventTabs.ts`: its `place` per surface, and the one `arrived` rule for the unread count |
| The attributes of a device's cookie (path, SameSite, Secure, the one-year age) | `server/utils/device-cookie.ts`: `deviceCookieOptions` and `ONE_YEAR`, shared by the Appearance's cookie (`server/utils/appearance-cookie.ts`) and the Reduced motion's (`server/api/me/motion.post.ts`) |
| What Reduced motion is: the cookie's name and its one value | `MOTION_COOKIE` and `MOTION_REDUCED` in `shared/motion.ts`; `<html data-motion="reduced">` is set by `app/plugins/motion.ts`, and the switch and script read it through `useReducedMotion` and `useReducedMotionSetting` in `app/composables/shell/useReducedMotion.ts`; the cookie is written by the server alone |
| The installed app's splash: whether its layer is in the first byte, its cookie, its run-in | `bootSplashDue` in `app/utils/shell/boot-splash.ts`, read once per page load by `useBootSplash`; the cookie `compies-boot` in `shared/boot.ts`, written by the page (`BootSplash.vue`), not by the server, so not in `server/utils/device-cookie.ts`; the timeline and its numbers in `app/utils/shell/boot-motion.ts` |
| What the install hint on Home shows, the device facts it reads, the stored entry `compies-pwa` and the held install prompt | `installHint` (pure) in `app/utils/hub/install-hint.ts`; the device facts and the entry in `useInstallHint` (`app/composables/hub/useInstallHint.ts`), the one reader; the held `beforeinstallprompt` in `useInstallPrompt` (`app/plugins/install-prompt.client.ts`); `PwaInstallHint.vue` only draws |
| How a new Appearance shows (the circle from the tapped option, or the cross-fade), and the circle's edge | `revealTheme` in `app/utils/shell/theme-reveal.ts`, called by `useAppearance`: the one place of the circle's timing, the state handling and `<html data-theme-reveal>`, with `revealFrames` the one clip of the circle; its edge is `themeEdge` in the same file and the `.theme-edge` rules of `compies-theme.css`, on the same motion tokens; the look on screen is `shownLook` in `app/utils/shell/appearance.ts`. Only a tap is an origin: a key selects with `null` and cross-fades |
| What Compibert in the header does on the Event page (an own Emote, the reveal's Vetoes, a lost and a regained connection) | `emoteReaction`, `vetoReaction`, `connectionReaction` and `baseFor` (pure) in `app/utils/compibert/header-reaction.ts`, provided with `provideHeaderReaction` and read through `useHeaderReaction` (`app/composables/compibert/useHeaderReaction.ts`); the rules of an arrival and of an Emote's own and late (`arrivalOf`, `revealedOnArrival`, `isOwnEmote`, `emoteIsLate`) are in `app/utils/sound/sound-cues.ts`, shared with the cues |
| The stage smoke: its shapes, its moment windows and its rate | `app/utils/event/stage-smoke.ts`: `SMOKE_SHAPES`, `smokeWindows` (a pure function of the Event read; the Clip is the page's `clipShown`), `smokeRate` and `smokeNextEdge`. `StageSmoke.vue` is the only reader: it applies the rate to its CSS animations with `updatePlaybackRate` (ADR 0015: the drift is CSS, `cp-smoke-rise-a` and `-b` in `compies-theme.css`), reads the clock at the windows' edges through `useServerTicker`, and sits in the shell's `decor` slot. It adds no server field, message or timer (ADR 0013) |
| Which reaction may take over the rig, and how long it shows | `admitReaction`, `reactionSeconds` and `RIG_REACTIONS` in `app/utils/compibert/rig-reaction.ts`; `CompibertRig.vue` owns the timer and plays what the rule admits |
| The head moods (the baked stills of a confused and a sad Compibert) | `CompibertMood` in `app/utils/compibert/compibert-mood.ts`, drawn by `Compibert.vue` (`mood`), chosen by `EmptyState` and `FullScreenState`. `Compibert.vue` imports the stills from `server/assets/compibert/` on purpose, the one app import from there, so there is one copy and no second one in `app/` |
| Whether a Round card's game notes stay open on this device (`compies-round-notes`, read before the first paint) | `useRoundNotesMemory` in `app/composables/notes/useRoundNotesMemory.ts`; `GameNotesDisclosure` takes it through its `remember` prop |
| How many of a game card's Tags show, and what the „+X“ hides | `fitTags` (pure) in `app/utils/library/tag-fit.ts`, fed by `useTagFit` in `app/composables/library/useTagFit.ts`, the one reader of the DOM behind a card's Tags; `GameCard` calls `useTagFit` |
| The name rule of a duplicate hint | `gameNameKey` and `sameNameGame` in `shared/game.ts`: `GameForm` asks `sameNameGame` |
| The Notes button on a card (its place by layout, its popover, its footer „Bearbeiten“) | `GameCard` (`notes`, `eventNotes`, `notesEditTo`, `notesEditable`) mounts `GameNotesButton` alone; a picker or a list passes the notes to `GameCard` and mounts none of its own |

A second page, flow or component that does what an existing one does needs a stated reason; otherwise the existing module grows instead.

## Folders

`app/components`, `app/composables` and `app/utils` hold no file of their own: each file sits in the folder of its area, and the areas are the same in all three (#459). A file that serves several areas goes to `common`; a new area is a new row here.

| Area | Owns |
|---|---|
| `admin` | the Admin page: its Events and Users |
| `board` | the Game board: Seats, Team zones, the Stands, Team names, removing a Member |
| `ceremony` | the Award ceremony: its layer, the Pokal-Lauf, its end frame and sizes |
| `chat` | the Chat and the Activity feed, and whether a Member left between two reads |
| `common` | the shared parts: buttons, icons, sheets and dialogs, states and notices, avatars, Team chips and marks, popovers, menus, drag, the media query, motion, GSAP, dates and times, API errors |
| `compibert` | Compibert: the still, the rig, its moods, hat and reactions, and the header's Compibert on the Event page |
| `construction` | the Construction page and the Baustelle |
| `emote` | the Emote bar, the flying Emotes and their pictures |
| `event` | the Event page and its stage: the head, the stage's pieces, the tabs, the Host dock and dialogs, the Countdown, invite and share, the room, the server clock and the reads |
| `form` | the form fields and their messages: text, date and time, number, slider, choices, switch, select, search |
| `hub` | the hub pages: Home and its install hint, Archiv, Neuigkeiten, the legal pages |
| `library` | the Game library and a game wherever it shows: browser, card, tile, dialog, cover, facts, form, Tags, Price, the Clip's fields and preview |
| `notes` | Game notes and Event notes: the notes document, its editor and the note blocks |
| `poll` | the Date poll and the Sessions: Slots, Votes and their Notes, rescheduling, reopening |
| `profile` | the User's own account: sign-in, the Profil page and its settings card, the Profile picture, deleting the account |
| `rounds` | the Rounds: the Lucky Wheel, the Coin flip, the Clip, the Veto window and Bonus Veto, the next game, the Result |
| `setup` | creating and editing an Event's settings: the stepper, the Points table, the Game pool warning, the summary |
| `shell` | what every page wears: header, navigation, tab bar, footer, user menu, Appearance, the boot splash, toasts |
| `sound` | sound: Ton, the Volume, the cue plans and player, the Clip's volume |
| `standings` | the Standings and the history of Results with its Corrections |
| `tour` | the Tour |

A component's name is its file name, with no prefix of its folder (`pathPrefix: false` in `nuxt.config.ts`), so two components never share a file name; composables and utils are auto-imported from every area. Tests keep their own folders.

## Database

- A column a request filters or joins on gets its index in the same migration.
- An enum belongs to one glossary term. A concept with its own term gets its own enum, even when today's values match (games' Suitability is not the Event's Format).
- A migration that has run on staging is never edited; the fix is a new migration.
- Migrations run in the Vercel build while the previous deployment still serves (ADR 0007). A data migration keeps the app correct for the rows the old code writes after it ran.
- One lock order for every write: the Event rows first (in id order when there are several), then the users row. `deleteUser` and `changeEvent` follow it; locking the users row first deadlocks with a Host writing in their own Event.
- A write a User makes for themselves checks under a lock that their row is not deleted: `FOR KEY SHARE` with `deleted_at is null` after its Event lock and before its first write (`assertLiveUser`, `writerMembership` in `changeEvent`), or `liveUser(id)` in the `where` of an update of their own row, and 401 when no row is left.
- A change of an Event takes its instants from `EventChange.now` and never calls `useClock` in a handler; `changeEvent` settles due draws for every `lock: 'update'` change.

## Secrecy

What a feature keeps from some Users (a sealed Veto, a Hidden wheel before its stop), and what it starts showing to Members. Every 0.7 miss sat on a surface nobody had named.

- A change whose existence is secret commits with `changeEvent(…, { broadcast: false })` (ADR 0013). The `event.changed` that follows every other commit tells every Party that something happened.
- A value derived from secret rows is secret too, in every section of the read and in every message, Host-only ones included (a count of sealed casts, a Hidden wheel's slice order). `knownVetoRows` in `server/utils/vetoes.ts` is the one filter for what a viewer may know of the Vetoes; it asks `vetoesSealed` in `shared/draw-timeline.ts` whether a window still seals them.
- The Veto allowance is secret from every Member but the Host until the Event's first Session starts. Only the Event read's `poolsSection` masks it, through `settingsForViewer`; `test/integration/veto-allowance-secrecy.test.ts` searches the Player's reads, feed, room messages and every GET route for the number.
- An Archive entry whose Award ceremony has not been shown, or is still running, is closed and carries no `winners` and no `rank` key at all: `archiveEntry` leaves them out, the card derives no result of its own, and `test/integration/archive.test.ts` pins the closed keys.
- A feature that shows Members something they didn't see before (a player, a picture, a thumbnail, an image route) is checked against every section of the Datenschutzerklärung that says who sees what; the user approves the new text (§ Copy).
- A read, feed entry or message that names a drawn game goes through `drawGameKnown` (`shared/draw-timeline.ts`) or `stoppedDraws` (`server/utils/draw-timeline.ts`). A copy of the `stopAt <= now` comparison is wrong: `<` instead of `<=` leaks under a Hidden wheel, and the room carries no game data but `activity.added`. The one copy that stays is the Activity feed's `lte(activity.at, now)` for `INSTANT_ACTIVITY_TYPES` in `server/utils/activity.ts` (a `game_drawn` entry's `at` is its draw's `stopAt`); it is pinned against these two, so a new surface of the stop edge goes on the list in § One home per concern.

## Motion

- An animation takes the curve and the duration that `docs/design_handoff_compies/04-motion.md` names for its moment, as that entry's tokens (`--cp-ease-pop`, `--cp-dur-slow`).
- Its test asserts that easing and duration, as well as that something animated.
- Inside the GSAP timelines (ADR 0015, the Award ceremony's Pokal-Lauf) the eases are GSAP's named eases as `04-motion.md` writes them (`back.out(2.2)`), not `--cp-ease-*`, and their test reads the tween vars (`ease`, `duration()`) off the built timeline.
- An animation that lands on a result (the coin's face, the wheel's slice) also has a test that the landing shows that result.
- A motion's static fallback (reduced motion, a failed chunk, a skip) has a test for its geometry, as `test/unit/ceremony-run.test.ts` pins where Compibert stops.
- A `<Transition>` that mounts inside a pending Suspense runs no Transition hooks, so its enter does not play: mount it once its parent is mounted (as the Event page's header does for row 2).
- A padding change on an ancestor, in the render that resizes a block above the scroll anchor, drops Chrome's scroll anchoring, and the anchored block jumps; give the room a sibling element instead (as the stage group does for the Veto bar).

## Tests

- Test data has the shape production data has. A Member that a test renders (avatar, Game board, lists of people) comes with a picture, as every Discord and Twitch account does. Tests that draw a Member build it with `memberView()` in `test/nuxt/event-page.ts`.
- A list, a wheel or a count is tested at its edges: 0, 1 and 2 items, and the longest name allowed (`GAME_NAME_MAX`; the wheel cuts at its `LABEL_MAX`).
- A read section that grows over time (`setGame`, the Event read's sections) is asserted with `toMatchObject` or a fixture builder, not `toEqual` on the whole object.

## Copy

- UI copy uses the glossary's UI word. When the glossary retires a word, it goes into `RETIRED` in `test/support/retired-words.mjs` (`test/unit/copy.test.ts` reads it).
- Copy promises only what the app does today.
- A text says only what the screen does not already show: no kicker that repeats the page's title or place, no help line that restates its field, no pill for a state the screen already shows, no line that tells a Host what everyone will see anyway. A wink is welcome in empty states, errors, placeholders and Construction pages.
- Words for people are gender-neutral: a participle („Spielende“, „Teilnehmende“) or a neutral word („Leute“, „alle“), and the colon form („Freund:innen“) only where neither fits. A word that names a Party, not a person („Sieger“), stays.
- A form message (a validation) is red and shows only once its field was touched or a submit was tried; until then a disabled submit button says enough. Inputs that form one group (from and to, start, end and length, amount and source) share one message line under the group, as wide as the group.
- A new third party the browser or the server talks to goes into the Datenschutzerklärung; `test/unit/privacy-hosts.test.ts` names the host, and the user approves the text.
