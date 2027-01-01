# Nuxt decides, the realtime room relays

The Event page is live through the PartyServer room of ADR 0012. Every change (a move on the Game board, a Team word, starting or ending a Session, a Vote, a settings change, a Chat Message) is an HTTP call to Nuxt, checked by the domain rules and written to Postgres in one transaction, and only then sent to the Event's room over a signed server-to-server call. The room holds sockets, Online state, clock sync and fan-out, never Event state and no schedule, so a Worker deploy or a hibernated room loses nothing and the Hidden wheel secrecy stays in the one place that already enforces it.

Rejected: the room decides (intents over the socket, state in Durable Object storage). It saves one Vercel and Neon hop per move (about 100–300 ms) but puts the settings rules and a second copy of the state into the Worker.

## Nuxt owns the deadlines (amendment, 2026-10-31)

- Nuxt owns every timed moment: the wheel stop, the end of a veto window, the clip start, the coin landing, the end of a Countdown. Each is an instant stamped by Nuxt's clock and stored in Postgres with the state it belongs to.
- No timer runs anywhere. What follows an instant (the reveal of the Vetoes, the outcome „neu drehen“ or „wird gespielt“) is a function of the stored state and the time; the first read or write after the instant settles it, idempotently. Reads are gated by time: under a Hidden wheel the drawn game reaches non-Hosts only from the stop instant on, and a Party sees other Parties' Vetoes only from the end of the window on.
- Clients estimate their offset from the room's clock. Nuxt and the room both run NTP-synced clocks; the gap is accepted inside the 50 ms budget for server-timed moments.
- A race for the last free team slot is settled by a row lock in Postgres, not by the room.

Rejected: Durable Object alarms in the room. A stored schedule is Event state in the room (a deploy could drop a pending reveal), and the outcome would still have to be written through Nuxt.

## What the room's messages carry (amendment, 2026-11-05)

- A message carries only what every User it reaches may know at that instant. `event.changed` has no payload; clients refetch the Event read, which filters per viewer and is gated by time.
- `activity.added` is the one message with game data: an Activity entry that names a game everyone may already know. An entry that waits for its instant (a draw's stop, the Vetoes' reveal, the coin's landing) is not published; the Event read shows it from that instant on. A Chat Message is relayed with its text, like an Activity entry.
- No message carries the wheel's placeholder labels, a timed instant or the coin's side. The Event read still carries the coin's side (`coin.side`) before the landing, by decision; the UI hides it until `landsAt`.
- The named send (`{ to, direct }` in `RoomPublishBody`, used by `veto.cast`) sends to named Users of the Event only: a sealed Veto goes only to the Players of the Party that cast it. It has its own shape so that it fails closed: a Worker older than the shape answers 400 and sends nothing, where `messages` plus `to` would have reached every Party.

## Emotes go through the room alone (amendment, 2026-11-16)

- An Emote is the one thing a Member sends over the socket that the room passes on without Nuxt. It is not Event state: nothing stores it, no rule depends on it, and a Member who opens the Event later never sees it.
- The room enforces the Emote's two rules, because only it sees every Emote of an Event: one Emote per Member every two seconds, and at most three Emotes a second that carry a sound.

Rejected: Emotes through Nuxt. The two-second rule would need a database write per Emote or a counter in one of several Vercel instances' memory, and the hop is felt on a reaction.

## The room closes the sockets of named Users (amendment, 2026-11-20)

- The Worker checks a room token once, at connect. A User who stops being a Member (a Deleted User, ADR 0020, or a Member the Host removed) would otherwise keep receiving the Event's messages, count as Online and send Emotes.
- So with the change that ends the membership, Nuxt tells the room to send a last message to the named Users and close their sockets. Nuxt still decides who is a Member: the room keeps no list of Members. A closed socket cannot come back, since the token endpoint refuses a User who is no Member.
- The call has its own shape so that it fails closed, as the named send does: an older Worker answers 400, sends nothing and closes nothing. The Worker deploys before Nuxt.

Rejected: sockets that end with their token (a reconnect a minute for every Member, and up to a minute of reading along), and the room asking Nuxt per message whether a User is still a Member (a call per socket and message, and a second place that knows about membership).

## The Worker's timer triggers, Nuxt decides (amendment, 2026-12-01)

- Work that is due at a time is triggered by the Worker's timer and decided by Nuxt. The first such work is the reminder an hour before a Session (#1088): a Cron Trigger of the deployed Workers calls Nuxt's reminder route every five minutes, signed with its own secret as Nuxt's calls to a room are, and Nuxt finds the due Sessions, sends and marks them. The timer carries no state and decides nothing: a missed or doubled call costs at most a late reminder, never a second one.
- „No timer runs anywhere“ above still holds for the Event's timed moments: those settle at the first read or write after their instant. A timer is only for work that must happen at a time when nobody reads or writes, such as a Push message.
- The mark is the Date that was reminded (`sessions.reminded_for`), not a flag: a Reschedule changes the Date, so the Session is due again without any write clearing it.

Rejected: Vercel Cron (ADR 0005: no Vercel-only feature, and its free plan runs once a day), and a timer in the room (Durable Object alarms, rejected above).

## The timer sleeps until a reminder is due (amendment, 2026-12-10)

- The call every five minutes kept the app and both Neon branches awake around the clock: Neon suspends a compute after five minutes without a query, so each call came just before it slept. With nobody using COMPIES, it used up the monthly compute of Neon and Vercel.
- So the Worker's timer is one Durable Object (`ReminderTimer`, one per Worker) whose alarm calls the reminder route when the next reminder is due. The route's answer says when that is (an hour before the earliest Date that waits for its reminder). A write that sets a Date wakes the timer for it after the commit (`POST /reminders`, signed with ROOM_INTERNAL_SECRET like a publish), since the timer would not learn of it otherwise. An hourly Cron Trigger makes it call when it has not for a day, which makes up a wake that got lost (once a day while nothing is due) and starts the timer within the hour after its first deploy; between those calls the tick reads the timer's storage only. A failed call is tried again later and later, at least every fifteen minutes, so a reminder still goes out inside its hour once the app answers again.
- The alarm holds an instant, never a Session or Event state: Nuxt still decides what is due, and Postgres stays the one record of it. That is why this alarm is not the one rejected above for the room: a lost or early alarm costs one call that finds nothing, or a reminder that goes out late or not at all, never a wrong one or a second one. A wake that comes while the alarm calls the app is kept, since the app may have read the Sessions before that write. A wake that never reaches the Worker (it was down or slow for the two seconds Nuxt waits) is made up only by the next daily call, so a Date set for later that same day can miss its reminder; that is accepted for a reminder.

Rejected: a longer interval (every fifteen minutes still keeps Neon awake a third of the time, and the reminder gets later), and the timer polling its own storage every five minutes for an instant Nuxt wrote there (the same alarm, plus a tick that does nothing).

## The reminder and its timer are gone (amendment, 2026-12-22)

- The reminder an hour before a Session is removed (#1156), with the `ReminderTimer`, the Cron Trigger, the reminder route and PUSH_REMINDER_SECRET. The amendments of 2026-12-01 and 2026-12-10 no longer hold; „No timer runs anywhere“ above holds again, without an exception.
- It was the only thing that called the app with nobody using it, and it cost more than it gave: first the call every five minutes kept the app and its database awake, then, while the database did not answer, the retry every fifteen minutes did it to the app. A Push message is now sent only after a write by a User.
- The Worker calls Nuxt for nothing any more: every call between the two starts in Nuxt.

Rejected: keeping the reminder with longer waits between the retries (still a timer that runs with nobody there), and a setting to turn it off (the timer would have to run for whoever leaves it on).

## The room refuses the old tokens of a closed User (amendment, 2026-12-22)

- „A closed socket cannot come back“ (amendment of 2026-11-20) held only for a page that asks for a new token. A room token is checked at connect and lives for 60 seconds, so one issued just before the close still opened a socket after it (#1169).
- So the room remembers, for each User Nuxt closes in it, the moment of that call, and refuses every room token of that User issued up to that moment. The moment is the time Nuxt signed the call at, which is the clock that stamps the tokens; the issue time follows from the token's expiry, so the token stays as it is. The token endpoint takes the issue time before it reads the User and the membership, so no token is newer than a read that allowed it.
- The note is kept for the lifetime of a token (60 seconds) in the room's storage, so it survives a hibernation, and the room's alarm drops it afterwards, when every such token has expired. A User who joins again gets in with a new token; one issued in the very second of the close is refused, and the page's next try, with a new one, gets in.
- This is no list of Members and no Event state: the room knows only whom Nuxt cut off within the last minute, and a lost note costs what an old token could do before. Nuxt still decides who is a Member. The call's shape is unchanged; the Worker deploys before Nuxt, as always.

Rejected: an issue time or a membership version in the token (a new claim both sides must know, for what the expiry already says), and a list of used or refused token ids (the room would have to know every token Nuxt issued).

## Nothing is sent to a device any more (amendment, 2026-12-23)

- Push messages are removed (#1176), with the devices' registrations, the sender and the app's key pair. They were too much for this app and did not help it (Chris, 2026-12-23).
- What the amendments of 2026-12-01 and 2026-12-22 say about Push messages no longer holds. A write of an Event tells the Event's room and nobody else: a Member who has no page of the Event open learns of a new Date or a started Session when they next open COMPIES.
- That the app calls nothing on a timer stays as it is. The service worker keeps the installed app and its offline page, and receives nothing.

Rejected: keeping them switched off by default (the sender, the keys, the stored addresses and the push services in the Datenschutzerklärung would stay for whoever turns them on).
