// The bindings of the Worker (wrangler.jsonc, secrets) as PartyServer and `cloudflare:workers` see them.
declare namespace Cloudflare {
  interface GlobalProps {
    /** Types `exports.default.fetch` in the tests. */
    mainModule: typeof import('./index')
  }
  interface Env {
    EventRoom: DurableObjectNamespace<import('./room').EventRoom>
    /** Comma-separated origins that may open a socket: the app's origin, plus localhost in dev. */
    ALLOWED_ORIGINS: string
    /** `eu` on the deployed Workers; unset in dev and tests, where workerd has no jurisdictions. */
    JURISDICTION?: DurableObjectJurisdiction
    ROOM_TOKEN_SECRET: string
    ROOM_INTERNAL_SECRET: string
    ROOM_TOKEN_SECRET_PREVIOUS?: string
    ROOM_INTERNAL_SECRET_PREVIOUS?: string
    /** The app the timer calls (#1088): a committed var per environment in wrangler.jsonc. */
    APP_URL?: string
    /** Signs the timer's call to the app's reminder route; the app (Vercel) holds the same value. Unset: the timer does nothing. */
    PUSH_REMINDER_SECRET?: string
    /** Staging only: Vercel's Protection Bypass for Automation, sent as `x-vercel-protection-bypass`, since staging sits behind Vercel Authentication. */
    VERCEL_PROTECTION_BYPASS?: string
  }
}
