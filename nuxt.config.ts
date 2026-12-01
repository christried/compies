import { copyFileSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import { addServerHandler, createResolver, defineNuxtModule, extendPages } from 'nuxt/kit'
import { carriesDevSignIn, isStagingBuild, stageBranding } from './stage'

// Staging names itself and wears tinted icons (#178). Production and local builds keep the defaults.
const staging = isStagingBuild()
const brand = stageBranding(staging)

export default defineNuxtConfig({
  modules: [
    '@nuxt/eslint', '@nuxtjs/i18n', '@nuxt/fonts',
    // Its client plugin imports a virtual module the Nuxt test environment cannot load;
    // test/build/pwa.test.ts checks the PWA against the production build instead.
    ...(process.env.VITEST ? [] : ['@vite-pwa/nuxt']),
    // The sign-in without Discord or Twitch (server/dev/sign-in.ts), in the builds carriesDevSignIn names (stage.ts, #247);
    // test/build/dev-sign-in.test.ts checks that no production build carries it.
    defineNuxtModule({
      meta: { name: 'dev-sign-in' },
      setup(_options, nuxt) {
        if (!carriesDevSignIn(nuxt.options.dev)) return
        addServerHandler({ route: '/api/dev/sign-in', method: 'get', handler: createResolver(import.meta.url).resolve('./server/dev/sign-in') })
      },
    }),
    // The Battle replay's prototype (#1075), since #684 a harness of the real replay with made-up data at /dev/replay-prototype, in the same builds as the dev sign-in:
    // the operator judges it on staging. test/build/replay-prototype.test.ts checks that no production build carries it.
    defineNuxtModule({
      meta: { name: 'replay-prototype' },
      setup(_options, nuxt) {
        if (!carriesDevSignIn(nuxt.options.dev)) return
        extendPages((pages) => {
          pages.push({ name: 'dev-replay-prototype', path: '/dev/replay-prototype', file: createResolver(import.meta.url).resolve('./app/dev/replay-prototype.vue') })
        })
      },
    }),
    // GSAP loads through `loadGsap()` on the lead before a run only (ADR 0015), and the notes editor through a lazy component where a note is edited
    // (#454). Vite's manifest marks the chunk of every dynamic import `prefetch`, and vue-bundle-renderer then writes `<link rel="prefetch">` for it on
    // every page that reaches the `import()`: the Event page does for both (ceremony layer; the stepper's create sheet holds the game form), so a
    // finished Event fetched 70 kB of GSAP although no run plays, and every Event page would fetch Tiptap. The installed app's splash (#674) is a lazy
    // component of app.vue, so every page reaches it, and only the first launch of a day shows it. Only these chunks lose the flag; other
    // prefetches stay. test/build/gsap-lazy.test.ts and test/build/notes-editor-lazy.test.ts check the hints the build renders.
    defineNuxtModule({
      meta: { name: 'lazy-chunks-no-prefetch' },
      setup(_options, nuxt) {
        // `src` is relative to the app folder for the app's own files (`components/notes/RichNotesEditor.vue`) and to the project for a package.
        const lazy = /(?:^|[\\/])(?:node_modules[\\/](?:gsap|@tiptap|prosemirror-[^\\/]+|linkifyjs|orderedmap|rope-sequence|w3c-keyname|crelt)[\\/]|components[\\/](?:notes[\\/]RichNotes(?:Editor|Toolbar|LinkControl)|shell[\\/]BootSplash)\.vue$|utils[\\/]notes[\\/]notes-extensions\.ts$|RichNotesEditor\.[^.\\/]+\.css$)/
        nuxt.hook('build:manifest', (manifest) => {
          for (const chunk of Object.values(manifest)) {
            // The editor's stylesheet is an entry of its own, with no `src`: it is named by its file.
            if (lazy.test(chunk.src ?? chunk.file ?? '')) chunk.prefetch = chunk.preload = false
          }
        })
      },
    }),
    // The Share image's PNG is made by resvg's WebAssembly (#313). Its binary ships with the server as storage `assets:resvg`, which
    // server/utils/share-assets.ts reads. It is copied out of node_modules into the build folder first: Nitro rewrites a path inside
    // node_modules to a package specifier, which the raw-asset loader cannot open (a Vercel-preset build failed on it).
    defineNuxtModule({
      meta: { name: 'resvg-wasm' },
      setup(_options, nuxt) {
        const dir = join(nuxt.options.buildDir, 'resvg')
        // After Nuxt has cleaned the build folder.
        nuxt.hook('build:before', () => {
          mkdirSync(dir, { recursive: true })
          copyFileSync(createRequire(import.meta.url).resolve('@resvg/resvg-wasm/index_bg.wasm'), join(dir, 'index_bg.wasm'))
        })
        nuxt.options.nitro.serverAssets ||= []
        nuxt.options.nitro.serverAssets.push({ baseName: 'resvg', dir })
      },
    }),
  ],
  // The three folders are sorted into areas (#459, CODING_STANDARDS.md § Folders): a component keeps its file name as its
  // name, with no prefix of its area's folder, and the composables and utils of every area are auto-imported as before.
  components: [{ path: '~/components', pathPrefix: false }],
  imports: { dirs: ['composables/**', 'utils/**'] },
  devtools: { enabled: true },

  app: {
    head: {
      htmlAttrs: { lang: 'de' },
      title: brand.name,
      // The manifest link comes from <NuxtPwaManifest /> in app.vue.
      link: [
        { rel: 'icon', type: 'image/svg+xml', href: `${brand.iconDir}/favicon.svg` },
        { rel: 'icon', type: 'image/png', sizes: '32x32', href: `${brand.iconDir}/favicon-32.png` },
        { rel: 'icon', type: 'image/png', sizes: '16x16', href: `${brand.iconDir}/favicon-16.png` },
        { rel: 'apple-touch-icon', sizes: '180x180', href: `${brand.iconDir}/apple-touch-icon.png` },
      ],
      meta: [
        { name: 'apple-mobile-web-app-title', content: brand.appleTitle },
      ],
    },
  },
  css: ['~/assets/css/main.css'],

  runtimeConfig: {
    public: {
      // Read by <StagingBadge /> (#178).
      staging,
      // The icon directory of the build (stage.ts): the install banner shows the icon the phone would install (#676).
      iconDir: brand.iconDir,
      // The realtime Worker the Event page connects to (#156). Empty: no live connection, the page polls. Vercel sets
      // either REALTIME_URL (read here at build time) or NUXT_PUBLIC_REALTIME_URL (Nuxt reads it at runtime).
      realtimeUrl: process.env.REALTIME_URL ?? '',
      // The public half of the app's key pair for Push messages (#672, VAPID, base64url), which the page subscribes with. Empty: the page treats push as
      // unavailable and nothing fails (decision 1 of 0.34). Vercel sets VAPID_PUBLIC_KEY, read here at build time and by the server's sender from
      // process.env; it is the one name (Nuxt's NUXT_PUBLIC_VAPID_PUBLIC_KEY would reach the page only, not the sender). The private half,
      // VAPID_PRIVATE_KEY, is the server's alone.
      vapidPublicKey: process.env.VAPID_PUBLIC_KEY ?? '',
    },
  },
  // The cue ids' leaf is imported explicitly and re-exported by sound-cues.ts, so the auto-import scan would see CUE_IDS twice (#828).
  ignore: ['app/utils/sound/cue-ids.ts'],

  compatibilityDate: '2026-10-22',
  vite: { plugins: [tailwindcss()] },
  typescript: { strict: true },

  eslint: { config: { stylistic: true } },

  // Resolved from the installed Fontsource packages at build time, never from a CDN or Google (GDPR).
  fonts: {
    provider: 'npm',
    npm: { remote: false },
    defaults: { subsets: ['latin', 'latin-ext'] },
    families: [
      { name: 'Lilita One', weights: [400], global: true },
      { name: 'Bungee', weights: [400], global: true },
      {
        name: 'Bricolage Grotesque',
        weights: ['400 800'],
        global: true,
        // The variable package names its face 'Bricolage Grotesque Variable'; naming the file maps it back.
        providerOptions: { npm: { package: '@fontsource-variable/bricolage-grotesque', file: 'opsz.css' } },
      },
      { name: 'JetBrains Mono', weights: [500, 700], global: true },
    ],
  },

  i18n: {
    defaultLocale: 'de',
    strategy: 'no_prefix',
    locales: [{ code: 'de', language: 'de-DE', file: 'de.json' }],
  },

  // Installable shell, offline fallback and Push messages (public/sw-push.js, #672); the service worker never caches API responses.
  pwa: {
    registerType: 'autoUpdate',
    manifest: {
      name: brand.name,
      short_name: brand.shortName,
      description: 'Spieleabende mit Glücksrad, Vetos und Siegerehrung.',
      lang: 'de',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      theme_color: '#fff3df',
      background_color: '#fff3df',
      icons: [
        { src: `${brand.iconDir}/icon-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: `${brand.iconDir}/icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: `${brand.iconDir}/icon-maskable-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        { src: '/icons/monochrome.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'monochrome' },
      ],
    },
    workbox: {
      // Pages are server-rendered per request, so there is no app shell to fall back to.
      navigateFallback: null,
      // The favicon the pages link, so an offline tab keeps the staging icon too.
      globPatterns: ['offline.html', `${brand.iconDir.slice(1)}/favicon.svg`],
      // The module adds Nuxt's build manifest; a cached copy would hide new deployments.
      globIgnores: ['_nuxt/builds/**'],
      // Keep URLs as they are: the module's default transform turns `offline.html` into `offline`
      // (meant for prerendered pages), which the server would answer with the SSR catch-all page.
      manifestTransforms: [async entries => ({ manifest: entries })],
      // The push and click handlers of Push messages (#672): a plain script in public/, imported by the generated service worker.
      importScripts: ['/sw-push.js'],
      runtimeCaching: [{
        // Navigations always go to the network; only a failed one gets the precached offline page.
        urlPattern: ({ request }) => request.mode === 'navigate',
        handler: 'NetworkOnly',
        options: { precacheFallback: { fallbackURL: '/offline.html' } },
      }],
    },
  },
})
