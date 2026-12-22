// Applies the admin list (ADMIN_PROVIDER_IDS) to every User: the last step of every deployment (`pnpm db:admins` in vercel.json, ADR 0002, #1172), after the
// migrations and after the build, so a build that fails changes no role. It fails, and the deployment with it, when the database cannot be written. It
// prints counts only, no id. What it writes is `syncAllPermissions`, the rule of the sign-in.
import './ts-imports.mjs'
import { Pool } from '@neondatabase/serverless'
import { drizzle } from 'drizzle-orm/neon-serverless'

// Vercel sets the variables directly; a local run reads .env, as drizzle.config.ts does.
try {
  process.loadEnvFile()
}
catch {
  // no .env file
}

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set.')

const { syncAllPermissions } = await import('../server/utils/permissions.ts')
const pool = new Pool({ connectionString: process.env.DATABASE_URL })
try {
  const { holders, taken } = await syncAllPermissions(drizzle({ client: pool }))
  console.log(`Platform admin role applied: ${holders} on the list hold it, ${taken} lost it.`)
}
finally {
  await pool.end()
}
