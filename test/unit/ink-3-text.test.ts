import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { colour, contrast, dark, light } from './css-tokens'

// Text for reading takes `text-ink-2`, not `text-ink-3`: `--cp-ink-3` is the token for disabled text only and reads below 4.5:1 on a surface, in Dunkel (#409)
// and in Hell (#1139). The seam is the token file and the class strings as text: jsdom computes no cascade, so no test can read a rendered colour.
const app = resolve(import.meta.dirname, '../../app')

describe.each([['Hell', light], ['Dunkel', dark]])('text for reading in %s', (_look, block) => {
  it('cannot stay on ink-3', () => {
    expect(contrast(colour(block, 'cp-ink-3'), colour(block, 'cp-surface'))).toBeLessThan(4.5)
  })

  it('reads ink-2 on the surface and on the paper', () => {
    expect(contrast(colour(block, 'cp-ink-2'), colour(block, 'cp-surface'))).toBeGreaterThanOrEqual(4.5)
    expect(contrast(colour(block, 'cp-ink-2'), colour(block, 'cp-paper'))).toBeGreaterThanOrEqual(4.5)
  })
})

it('no text is ink-3 in Hell and ink-2 in Dunkel: text for reading is ink-2 in both', () => {
  const files = readdirSync(app, { recursive: true, encoding: 'utf8' }).filter(file => file.endsWith('.vue'))
  expect(files.filter(file => readFileSync(join(app, file), 'utf8').includes('dark:text-ink-2'))).toEqual([])
})
