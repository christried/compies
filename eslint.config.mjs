import pluginVueA11y from 'eslint-plugin-vuejs-accessibility'
import { onTheScale } from './eslint/on-the-scale.mjs'
import withNuxt from './.nuxt/eslint.config.mjs'

// One home per concern (CODING_STANDARDS.md): a second copy of these is an error, not a review comment.
const shownNameCopy = {
  selector: 'LogicalExpression[operator="??"][left.property.name="displayName"]',
  message: 'Use shownName() from shared/auth.ts.',
}
// Request bodies and queries are `unknown` until a parser has checked them.
const recordCast = {
  selector: 'TSAsExpression > TSTypeReference[typeName.name="Record"] > TSTypeParameterInstantiation > TSUnknownKeyword',
  message: 'Use asRecord() or isRecord() from shared/record.ts instead of a cast.',
}
// A duration token is a CSS <time> that the production build minifies (`360ms` → `.36s`); parsed as a number it ran
// every Web Animation for a fraction of a millisecond on production from 0.5 to 0.10 (#370). motionMs() parses the unit.
const durationToken = {
  selector: 'CallExpression[callee.name="motionToken"][arguments.0.value=/^--cp-dur-/]',
  message: 'Read a duration token with motionMs() from app/utils/common/motion.ts, which parses ms and s (#370).',
}
// A slug in a request address goes through the one helper that encodes it (#1168). `\u002F` is the slash, which the selector's regex cannot hold.
const slugInAddress = {
  selector: 'TemplateElement[value.raw=/^\\u002Fapi\\u002F(e|invite)\\u002F/]',
  message: 'Use eventRequestPath() or inviteRequestPath() from shared/links.ts.',
}
// Lucide icons that have an own drawing in app/utils/common/memphis-icons.ts (#1135): one thing has one picture, so the Lucide one is not imported again.
const redrawnIcons = ['Archive', 'Calendar', 'CalendarCheck', 'CalendarClock', 'CalendarDays', 'CalendarMinus', 'CalendarPlus', 'CalendarX', 'Coins', 'Crown', 'Dices', 'FerrisWheel', 'Flag', 'Gamepad2', 'House', 'Lock', 'Medal', 'MessageSquare', 'Play', 'Settings2', 'Shield', 'ShieldPlus', 'Timer', 'Trophy', 'User', 'UserPlus', 'Users']

export default withNuxt(
  {
    // Design handoff and its prototype scripts are reference material, not app code. The realtime Worker runs in
    // workerd with its own globals and its own typecheck and tests (realtime/package.json).
    ignores: ['docs/**', 'realtime/**'],
  },
  {
    // ADR 0005: no Vercel-only runtime APIs, so the app can move off Vercel cheaply.
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{ group: ['@vercel/*'], message: 'Vercel-only runtime APIs are not allowed (ADR 0005).' }],
      }],
    },
  },
  {
    // The one exception ADR 0005 amends (#202): waitUntil keeps the room publish alive on Vercel, in one file.
    files: ['server/utils/after-response.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{ group: ['@vercel/*', '!@vercel/functions'], message: 'Vercel-only runtime APIs are not allowed (ADR 0005); only @vercel/functions in server/utils/after-response.ts (#202).' }],
      }],
    },
  },
  {
    // The Vercel pattern of the block above is repeated, as a later block with the same rule replaces it.
    files: ['app/**'],
    rules: {
      'no-restricted-imports': ['error', {
        paths: [{ name: '@lucide/vue', importNames: redrawnIcons, message: 'This icon has an own drawing in app/utils/common/memphis-icons.ts (#1135).' }],
        patterns: [{ group: ['@vercel/*'], message: 'Vercel-only runtime APIs are not allowed (ADR 0005).' }],
      }],
    },
  },
  {
    files: ['app/**', 'server/**', 'shared/**'],
    ignores: ['shared/auth.ts'],
    rules: {
      'no-restricted-syntax': ['error', shownNameCopy, durationToken],
      'vue/no-restricted-syntax': ['error', shownNameCopy, durationToken],
    },
  },
  {
    // The selectors of the block above are repeated, as a later block with the same rule replaces it.
    files: ['app/**'],
    rules: {
      'no-restricted-syntax': ['error', shownNameCopy, durationToken, slugInAddress],
      'vue/no-restricted-syntax': ['error', shownNameCopy, durationToken, slugInAddress],
    },
  },
  {
    files: ['server/**', 'shared/**'],
    ignores: ['shared/auth.ts', 'shared/record.ts'],
    rules: { 'no-restricted-syntax': ['error', shownNameCopy, recordCast] },
  },
  {
    // The domain is pure: a file of server/domain/ imports from shared/ and its own folder, never from server/utils/, which reads and writes (#984).
    // The Vercel pattern of the block above is repeated, as a later block with the same rule replaces it.
    files: ['server/domain/**'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          { group: ['@vercel/*'], message: 'Vercel-only runtime APIs are not allowed (ADR 0005).' },
          { group: ['**/utils/*', '**/utils'], message: 'server/domain/ is pure: it imports nothing from server/utils/ (#984).' },
        ],
      }],
    },
  },
  {
    // An Event changes through changeEvent: it owns the transaction, the locked load and the step after the commit (#183).
    // A later block with the same rule replaces the one above for these files, so the selectors above are repeated.
    files: ['server/api/e/**'],
    rules: {
      'no-restricted-syntax': ['error', shownNameCopy, recordCast, {
        selector: 'CallExpression[callee.property.name="transaction"]',
        message: 'Change an Event through changeEvent() in server/utils/event-access.ts (#183).',
      }],
    },
  },
  {
    // Type sizes, line heights and radii are tokens (#1140); the short list of one-offs is in the rule's file.
    files: ['app/**'],
    plugins: { look: { rules: { 'on-the-scale': onTheScale } } },
    rules: { 'look/on-the-scale': 'error' },
  },
  // Accessibility of the Vue templates (a spinbutton that could not take focus reached the 1.3 review).
  ...pluginVueA11y.configs['flat/recommended'],
  {
    // A label names its control by nesting it or by `for`; either is enough.
    rules: { 'vuejs-accessibility/label-has-for': ['error', { required: { some: ['nesting', 'id'] } }] },
  },
  {
    // The mascot and the Standings keep their one-word names from the design handoff.
    files: ['app/components/compibert/Compibert.vue', 'app/components/standings/Leaderboard.vue'],
    rules: { 'vue/multi-word-component-names': 'off' },
  },
)
