import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// The Battle replay's prototype (app/dev/replay-prototype.vue, #1075) is for `pnpm dev` and the staging build, like the dev sign-in:
// the production build must carry neither its route nor its page. Run `pnpm test:build` (builds first; CI builds production).
const OUTPUT = resolve(import.meta.dirname, '../../.output')

describe('the replay prototype in the production build', () => {
  it('has no /dev/replay-prototype route or page', () => {
    const files = readdirSync(OUTPUT, { recursive: true, withFileTypes: true })
      .filter(entry => entry.isFile() && /\.(?:mjs|js|json|html)$/.test(entry.name))
      .map(entry => join(entry.parentPath, entry.name))
    expect(files.length).toBeGreaterThan(0)
    const carriers = files.filter(file => readFileSync(file, 'utf8').includes('replay-prototype'))
    expect(carriers).toEqual([])
  })
})
