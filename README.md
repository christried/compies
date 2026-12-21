# COMPIES

Game nights for groups of friends. The MVP covers date coordination only; see issue #1 for the spec, `GLOSSARY.md` for the terms and `docs/adr/` for the decisions.

Stack: Nuxt 4, Tailwind v4, Drizzle on Neon Postgres, Vitest. Details in `docs/research/`.

## Run locally

Requirements: Node 24 (`.nvmrc`) and pnpm (the version is pinned in `package.json`; `corepack enable` picks it up).

1. Install: `pnpm install`
2. Create your own Neon dev branch, so you never touch staging or production data. In the Neon console open the COMPIES project, go to **Branches → New branch**, branch from `main` and name it `dev-<your name>`. Copy its connection string.
3. Copy `.env.example` to `.env` and set the env vars:

   | Variable | What |
   |---|---|
   | `DATABASE_URL` | Connection string of your Neon dev branch |
   | `BETTER_AUTH_URL` | Origin the app runs on: `http://localhost:3000` locally |
   | `BETTER_AUTH_SECRET` | Random string, at least 32 characters (`openssl rand -base64 32`) |
   | `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` | Discord OAuth app; its redirect URIs include `<origin>/api/auth/callback/discord` |
   | `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET` | Twitch OAuth app; its redirect URIs include `<origin>/api/auth/callback/twitch` |
   | `ADMIN_PROVIDER_IDS` | The Platform admin: `discord:<user id>,twitch:<user id>` (ADR 0002); also gets the Host permission, which is otherwise granted in the app |
   | `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | Cloudflare account id and R2 API token (object read and write) for game images |
   | `R2_BUCKET` | Bucket of this environment: `compies-staging` or `compies-production` |
   | `R2_JURISDICTION` | Optional: `eu` when the buckets use the EU jurisdiction, else empty |
   | `REALTIME_URL` | The realtime Worker the Event page connects to: `http://localhost:8787` locally, the `*.workers.dev` URL of the staging or production Worker in Vercel (read at build time). Empty: no live connection, the page polls every 15 s |
   | `ROOM_TOKEN_SECRET` | Random string that signs the 60-second room token; the Worker holds the same value |
   | `ROOM_INTERNAL_SECRET` | Random string that signs the calls from the app to the Worker; the Worker holds the same value |
   | `ROOM_TOKEN_SECRET_PREVIOUS`, `ROOM_INTERNAL_SECRET_PREVIOUS` | Optional, only while a key rotates: the old value, accepted next to the new one (the Worker reads them) |
   | `VAPID_PUBLIC_KEY` | Public half of the app's key pair for Push messages (VAPID, base64url, 87 characters), read at build time; the page subscribes with it (`runtimeConfig.public.vapidPublicKey`; the server's sender reads the same name, so set no other). Empty: push is unavailable, nothing fails |
   | `VAPID_PRIVATE_KEY` | Private half of that pair (base64url `d`, 43 characters); the server signs and encrypts Push messages with it. Empty: nothing is sent |
   | `PUSH_REMINDER_SECRET` | Random string that signs the realtime Worker's call to the reminder route, made when the next reminder is due (#1088); the Worker holds the same value. Empty: the route refuses every call, no reminder is sent |
   | `FEEDBACK_URL` | christried-feedback, the shared service the server forwards a Feedback to (#1144): `https://feedback.christried.me` in every environment |
   | `FEEDBACK_KEY` | This environment's Caller's key for christried-feedback, sent by the server only; the same value as the service's `CALLER_KEY_COMPIES_PRODUCTION` or `CALLER_KEY_COMPIES_STAGING` (christried-feedback `docs/integrating.md`). Empty: the Feedback dialog shows with its send button off and the route sends nothing |

   The admin list applies at each sign-in, so a change takes effect at that User's next sign-in.

   The two VAPID variables and `PUSH_REMINDER_SECRET` are set in Vercel, each environment with its own values (Production, and Preview limited to the git branch `staging`; #1086 walks through it). Leave them empty locally: there is no service worker in `pnpm dev`, so push can only be tried on a build (`pnpm build && pnpm preview`) or on staging.

   `FEEDBACK_URL` and `FEEDBACK_KEY` are set in Vercel, each environment with its own key (Production, and Preview limited to the git branch `staging`). Leave the key empty locally; tests fake the service, so CI needs neither.

   The R2 variables are set in Vercel, not in your `.env` (#139): for the Production environment with `R2_BUCKET=compies-production`, and for the Preview environment limited to the git branch `staging` with `R2_BUCKET=compies-staging`. The API token needs Object Read & Write on both buckets, which stay private. Image upload needs them; tests use an in-memory store, so leave them empty locally.

4. Apply the migrations to your branch: `pnpm db:migrate`
5. Start the dev server: `pnpm dev`, then open http://localhost:3000. `GET /api/health` answers `{"status":"ok"}` when the database is reachable and migrated. To sign in without Discord or Twitch, open http://localhost:3000/api/dev/sign-in?as=host (or `member`, `admin`; `&to=/bibliothek` picks the page, `&appearance=dark` the Appearance, or `system`, `light`; `&name=unset` leaves the Display name empty, for Profile setup). The route exists in the dev server and the staging build only, never in production.

## Realtime (the Worker in `realtime/`)

The Event page updates live through a Cloudflare Worker with one PartyServer room per Event (ADR 0012, ADR 0013). It is its own install with its own lockfile, so Vercel never installs wrangler. To try it locally:

1. `pnpm --dir realtime install --frozen-lockfile`
2. Copy `realtime/.dev.vars.example` to `realtime/.dev.vars` and give `ROOM_TOKEN_SECRET` and `ROOM_INTERNAL_SECRET` the same values as in your `.env`. Set `REALTIME_URL=http://localhost:8787` in `.env`.
3. `pnpm dev:realtime` (wrangler dev on port 8787) next to `pnpm dev`. Open an Event in two browsers: a Vote shows in the other at once.

### Deploying the Worker

`.github/workflows/realtime-deploy.yml` deploys it: a push to `staging` deploys `compies-rt-staging`, a push to `main` deploys `compies-rt`, each only when the push touches `realtime/` or a `shared/` file the Worker imports. A production deploy drops every open socket. To deploy by hand, run the workflow from the Actions tab: `target` picks the Worker.

The workflow needs these GitHub Actions secrets:

| Secret | What |
|---|---|
| `CLOUDFLARE_API_TOKEN` | Token from the template „Edit Cloudflare Workers“, scoped to the account. Without it staging skips the deploy with a warning and production fails |
| `CLOUDFLARE_ACCOUNT_ID` | The Cloudflare account that owns the Workers |

Each Worker's own `ROOM_TOKEN_SECRET` and `ROOM_INTERNAL_SECRET` are Worker secrets (`wrangler secret put … --env staging|production`, from `realtime/`), and the same pair, with `REALTIME_URL`, is set in Vercel per environment.

The reminder an hour before a Session (#1088, ADR 0013): each Worker's timer, the `ReminderTimer` Durable Object, posts to the app's `/api/push/reminders` at `APP_URL`, a committed var per environment in `realtime/wrangler.jsonc`, when the next reminder is due. The app's answer says when that is, a write that sets a Date wakes the timer earlier (`POST /reminders` on the Worker, signed with `ROOM_INTERNAL_SECRET`), and an hourly Cron Trigger (`triggers` in the same file) makes it call when it has not for a day. While no reminder is due, the app and Neon are woken once a day. The call is signed with `PUSH_REMINDER_SECRET`, a Worker secret with the same value as in Vercel; without it the timer does nothing. Staging sits behind Vercel Authentication, so the staging Worker also has the secret `VERCEL_PROTECTION_BYPASS` (Vercel → Deployment Protection → Protection Bypass for Automation), sent as `x-vercel-protection-bypass`. `scripts/push-setup.sh` walks through both. Locally: put `PUSH_REMINDER_SECRET` in `realtime/.dev.vars` and `.env`, run `wrangler dev --test-scheduled` from `realtime/`, then `curl "http://localhost:8787/__scheduled?cron=0+*+*+*+*"`.

Without the Worker the page polls every 15 s, as before. The Worker's checks: `pnpm --dir realtime typecheck` and `pnpm --dir realtime test` (workerd). To rotate a secret, set the new value in Vercel and as the Worker's secret, and the old one as the Worker's `ROOM_TOKEN_SECRET_PREVIOUS` or `ROOM_INTERNAL_SECRET_PREVIOUS` until open tokens and calls have expired.

## Database changes

Edit `server/db/schema.ts`, then run `pnpm db:generate` and commit the generated SQL in `drizzle/`. Apply it with `pnpm db:migrate`. Never use `drizzle-kit push` against a shared branch.

## Checks

| Command | What |
|---|---|
| `pnpm typecheck` | `nuxt typecheck` (vue-tsc) over app, server, tests and configs |
| `pnpm lint` | ESLint (`@nuxt/eslint`, stylistic rules) |
| `pnpm knip` | Unused files, exports and dependencies (`knip.jsonc`); an export only a test uses counts as unused |
| `pnpm test` | All Vitest projects; `pnpm vitest --project unit` (or `integration`, `nuxt`) runs one |

The test projects:

- `unit` (`test/unit/`): pure domain rules from `server/domain/`.
- `integration` (`test/integration/`): server handlers called over HTTP against an in-memory PGlite with the committed migrations applied, via `test/integration/harness.ts`. No Neon needed. Server code imports `h3` and its own modules explicitly instead of relying on Nitro auto-imports, so these tests can load it.
- `nuxt` (`test/nuxt/`): pages and components in a Nuxt runtime.

CI runs all three checks on pull requests into and pushes to `staging` and `main`, and the Worker's typecheck and tests (`realtime/`) after them.

## Deploy

Only `staging` and `main` build on Vercel (`vercel.json`); feature branches don't deploy (ADR 0007).

| Branch | URL | Database |
|---|---|---|
| `staging` | https://staging.compies.christried.me (behind Vercel login) | Neon `staging` branch |
| `main` | https://compies.christried.me | Neon `main` branch |

Flow: feature branch cut from `staging` → PR into `staging` → check on staging → release PR `staging` → `main`. Both branches are protected: changes land only through a PR with green CI, and force pushes are blocked.

The Vercel build command is `pnpm db:migrate && pnpm build`, so each deploy first applies the committed migrations to that environment's `DATABASE_URL`. drizzle-kit runs all pending migrations in one transaction. If one fails, nothing is applied, the build fails, and the previous deployment keeps serving. Fix forward with a new migration; never edit a migration that has already run on staging.

ESLint rejects `@vercel/*` imports, because the app must not depend on Vercel-only runtime APIs (ADR 0005).
