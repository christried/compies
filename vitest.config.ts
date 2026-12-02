import { fileURLToPath } from 'node:url'
import { defineVitestProject } from '@nuxt/test-utils/config'
import { defineConfig } from 'vitest/config'

// Several test runs often share one machine (parallel worktrees), and under that load a test can pass the default 5 s and
// pass alone. Each project sets this itself: an inline project does not inherit the root's `test` options.
const TEST_TIMEOUT = 30_000

export default defineConfig({
  test: {
    projects: [
      // Pure domain rules. App utils import shared code through Nuxt's `~~` alias and each other through `~`, so both
      // are set here too (#376).
      {
        resolve: { alias: { '~~': fileURLToPath(new URL('.', import.meta.url)), '~': fileURLToPath(new URL('./app', import.meta.url)) } },
        test: { name: 'unit', include: ['test/unit/**/*.test.ts'], environment: 'node', testTimeout: TEST_TIMEOUT },
      },
      // HTTP handlers against PGlite with the committed migrations applied. The PGlite load in `beforeAll` can pass the
      // default 10 s when several test runs share a machine, hence the longer hook timeout.
      // The setup file pins the platform's draw of a spin's length (#520), so the files that move the clock to `SPIN.stop` stay deterministic.
      { test: { name: 'integration', include: ['test/integration/**/*.test.ts'], environment: 'node', testTimeout: TEST_TIMEOUT, hookTimeout: 30_000, setupFiles: ['test/integration/setup.ts'] } },
      // Components and pages inside a Nuxt runtime. The setup file unmounts what each test mounted.
      await defineVitestProject({
        test: { name: 'nuxt', include: ['test/nuxt/**/*.test.ts'], environment: 'nuxt', testTimeout: TEST_TIMEOUT, setupFiles: ['test/nuxt/setup.ts'] },
      }),
    ],
  },
})
