import { Pool } from '@neondatabase/serverless'
import { drizzle } from 'drizzle-orm/neon-serverless'
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core'
import type { H3Event } from 'h3'
import * as schema from '../db/schema'

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>

declare module 'h3' {
  interface H3EventContext {
    db?: Db
    dbPool?: Pool
  }
}

/**
 * The database for this request. A Neon Pool must not outlive its request (ADR 0005), so each
 * request gets its own, created on first use and ended by the `db` Nitro plugin. Tests set
 * `event.context.db` beforehand to run handlers against PGlite.
 */
export function useDb(event: H3Event): Db {
  if (!event.context.db) {
    const pool = new Pool({ connectionString: process.env.DATABASE_URL })
    event.context.dbPool = pool
    event.context.db = drizzle({ client: pool, schema })
  }
  return event.context.db
}

/**
 * Runs work on the database after the response (#1087, risk R1 of 0.34). The request's Pool ends with its response (the `db` Nitro plugin), so the
 * work opens a short-lived Pool of its own and ends it. A test's database (set in the context with no Pool of the request) outlives the request and
 * is used as it is. Call it while the request runs: once the response is out, the plugin has already cleared the request's Pool.
 */
export function dbAfterResponse(event: H3Event): <T>(work: (db: Db) => Promise<T>) => Promise<T> {
  const lasting = event.context.dbPool ? undefined : event.context.db
  if (lasting) return work => work(lasting)
  return async (work) => {
    const pool = new Pool({ connectionString: process.env.DATABASE_URL })
    try {
      return await work(drizzle({ client: pool, schema }))
    }
    finally {
      await pool.end()
    }
  }
}
