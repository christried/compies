# Tests guard the core, and the look is seen, not tested

COMPIES is a hobby project, and its tests had come to cost more than they saved: about 14,000 in 628 files, four in ten of the files mounting a page or a component to check its look, layout, motion, texts, labels or wiring. The minutes of one CI run were not the trouble. The trouble was the loop around it: every change to a page had an agent find, rewrite and rerun the tests of its look, which an agent looks at once anyway before a spec merges and Chris looks at on staging.

So tests guard the core only:

- **Logic with real branches**, as plain functions (`test/unit/`) and in the realtime Worker (`realtime/test/`).
- **A route's data and permissions**, its migrations and its races (`test/integration/`).
- **A guard** that keeps a credential, a secret of the game (the Hidden wheel, the Votes of a Veto window, the notes, the Clips, the Winner before the Award ceremony), a destructive action or the production build (`test/build/`) in bounds.

Look, layout, motion, texts, wording, a11y attributes and wiring get no test. Of the files that mount something (`test/nuxt/`) those stay that are the only test of logic in the client: the stores and composables, the queues, the reconnects, the clocks, and the guards below.

COMPIES has no browser end-to-end tests, and gets none.

Rejected:

- **Keeping the tests of look and motion because they are fast.** Each has to be rewritten whenever the look changes on purpose, and it changes with every Release.
- **More shards.** They shorten a run, not the loop around it.
- **A smoke test in a browser**, as malkochen and winnies have one. The integration tests hold the routes and the build tests the built server; a browser suite would be new upkeep for a repo that has done without one.

## Consequences

- A spec asks for a test in `test/unit/` or `test/integration/`. One that mounts something is for client logic that no plain function can hold.
- A test outside the core that a change would have to rewrite is deleted with that change.
- Nothing checks contrast, the tokens' values, focus order, labels, reduced motion, the easings and durations of `04-motion.md`, the glossary's retired words, the credits of the sounds or the Tour's markers any more. Lint still refuses a font size or radius off the scale and a Lucide icon that has a drawn counterpart.
- These guards live only in a test that mounts something, so it stays:
  - the hold before a deletion (`hold-to-confirm`), and what it stands in front of: deleting an account, a User or an Event, removing a Member, a Session or a Slot with Votes, a new Invite link, finishing an Event early;
  - the question before a Profile picture goes, a Game share ends or a provider is disconnected;
  - a lost login clears what the browser kept (until 0.42.0 also that signing out drops the device's push registration first, #1176);
  - the coin's side, the Hidden wheel's games and the Winner stay off the page and out of the sounds until their moment. The Event read carries the coin's side early (ADR 0013), so only the page keeps it;
  - formatted notes put out no markup and no `javascript:` link (ADR 0019);
  - the demo sends nothing (ADR 0017), and Feedback sends the pattern of the page it opened over, never the page's real address.
- The required check stays `check`, and `attribution` keeps its name. The suite runs in three shards instead of four, so the check `test (4)` is gone; most of its time is the integration tests, which stay.
