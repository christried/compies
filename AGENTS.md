# COMPIES

Game nights for groups of friends. Nuxt 4, Tailwind v4, Drizzle on Neon Postgres, Vitest.

- Terms: `GLOSSARY.md`. Decisions: `docs/adr/`. Code rules: `CODING_STANDARDS.md`. Setup: `README.md`.
- Path to production (ADR 0007): feature branch, PR into `staging`, Release PR into `main`.
  Both branches are protected: every change arrives through a PR and the CI check `check` must pass.
- Tests guard the core only, no look, motion, text or wiring (ADR 0024): `CODING_STANDARDS.md` § Tests.
- Merging into `main` and anything that touches production data needs Chris's approval.
- **No live test before January 2027** (Chris, 2026-12-23): Neon's quota is used up, and until then neither the plan nor the database changes.
  Staging's build fails at its migration. Work still merges into `staging` on green CI; checking it there and the Release wait (`README.md` § Deploy).
- Migrations run in the Vercel build: merging into `staging` migrates staging, merging into `main` migrates production.
