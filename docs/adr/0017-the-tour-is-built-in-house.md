# The Tour is built in-house, not on a tour library

The Tour (UI: Rundgang) darkens the Event page except one thing and puts a bubble with Compibert's face beside it. COMPIES builds this itself instead of using Driver.js or Shepherd: Compibert is a component of the page, the Tour must end by itself when the page stops being calm (a Session starts, the Clip or the Award ceremony opens), and the app already places its own popovers and has its own layer scale, which a library's overlay and z-index would sit outside of.

## Consequences

- The Tour's steps are data and its rules are a pure function of that list and the page's state, so a second Tour (the Host tour, #462) is a second list, not a second mechanism.
- The Tour only points. A step in which the User acts would need its own rules for what counts, since a Vote or a seat is real and every Member sees it; that is deliberately left out.

## Amendment, 2026-12-01: the User acts in the demo only

The Tour's second chapter (0.36, #1095) runs on a demo: the Event page's own components fed with made-up data that never leaves the device. In two of its steps the User acts, taking a Seat and holding the Veto, with the page's real gestures. On a real Event the Tour still only points: the reason above (a Vote or a Seat is real and every Member sees it) is why, and it does not apply in the demo, where nothing is sent and nobody else is there. An acting step declares its action, waits until the demo's state counts it as done, and its „Überspringen“ has the demo do it for the User; these are the Tour's own pure rules (`tourActDone`, `tourMayGoOn`, `tourSkip`), and a test pins that the first chapter and the Host tour hold no acting step.

### Consequences

- The demo copies the Event page as it is, so it follows every change of the Event page: a change of the Event read or of a component's input breaks the build until the demo's data follows.
- While an acting step waits, the page behind the Tour is live and the Tour's shield has a cut-out over the step's thing, so the User acts there and nowhere else.
- Nothing of the demo is written: no request, no room message (`demo-sends-nothing.test.ts` runs the whole chapter on both ways in). Opened from an Event's card (`/e/<slug>?demo=1`), the real Event is only followed, never written: its read, its room's ticket and its socket, listened to so that a Session of it that starts ends the demo. Opened from Profil (`/proberunde`), nothing real is read. Finishing or leaving the demo stores the User's own „seen“ number, as the first chapter's does.
