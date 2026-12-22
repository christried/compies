import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import de from '~~/i18n/locales/de.json'
import { renderShareImage, shareTree } from '../../server/utils/share-render'
import { fileShareAssets } from '../../server/utils/share-assets'
import { SHARE_FORMATS, SHARE_LOOKS, shareImageModel, SHARE_SIZE, type ShareFormat, type ShareLook } from '../../shared/share-image'
import { SHARE_PALETTES } from '../../shared/share-palette'
import { TEAM_COLORS } from '../../shared/team-colors'
import { SHARE_CASES } from './share-image-fixtures'

// The Share image renders (#510): every case of SHARE_CASES in both formats gives a PNG of the right size, so the long names, the 8 Parties,
// the 12 games and the Tie cannot break the renderer, in both versions (#686). The pixels are judged by eye: with SHARE_IMAGE_OUT=<folder> set,
// each picture is also written as <folder>/<case>-<format>-<look>.png (without it nothing is written), to be read against
// 14-share-image-redesign.md and 26-ergebnis-bild-dunkel.md. The dark version's tree differs from the light one's in its colours alone.

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10]
const out = process.env.SHARE_IMAGE_OUT
const assets = fileShareAssets()

/** The size a PNG states in its IHDR chunk (bytes 16 to 23, big-endian). */
function sizeOf(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return { signature: [...bytes.slice(0, 8)], width: view.getUint32(16), height: view.getUint32(20) }
}

const copy = { share: de.share, team: de.team, common: { deletedUser: de.common.deletedUser } }
const modelOf = (name: string, format: ShareFormat, look: ShareLook) => shareImageModel(SHARE_CASES[name]!, format, copy, look)!
const pictures = { head: 'data:head', burst: 'data:burst', figure: 'data:figure' }

describe('renderShareImage', () => {
  const cases = Object.keys(SHARE_CASES).flatMap(name => SHARE_FORMATS.flatMap(format => SHARE_LOOKS.map(look => [name, format, look] as const)))

  it.each(cases)('draws %s as a PNG of the %s size, %s', async (name, format, look) => {
    const bytes = await renderShareImage(modelOf(name, format, look), assets)

    expect(sizeOf(bytes)).toEqual({ signature: PNG_SIGNATURE, ...SHARE_SIZE[format] })
    if (out) {
      mkdirSync(out, { recursive: true })
      writeFileSync(join(out, `${name}-${format}-${look}.png`), bytes)
    }
  }, 30_000)
})

const HEX = /#[0-9a-f]{6}\b/gi

/** Every string in the tree, in order; the tree is plain objects, arrays and strings. */
function stringsOf(node: unknown): string[] {
  if (typeof node === 'string') return [node]
  if (Array.isArray(node)) return node.flatMap(stringsOf)
  if (node && typeof node === 'object') return Object.values(node).flatMap(stringsOf)
  return []
}

/** The tree with every hex colour replaced by one word: what is left is everything but the colours. */
const withoutColours = (node: unknown): unknown => JSON.parse(JSON.stringify(node).replace(HEX, '#colour'))

describe('shareTree, the light and the dark version (#686)', () => {
  const cases = Object.keys(SHARE_CASES).flatMap(name => SHARE_FORMATS.map(format => [name, format] as const))
  const teamHexes = TEAM_COLORS.flatMap(({ fill, ink }) => [fill, ink])

  it.each(cases)('of %s, %s, differ in their colours alone', (name, format) => {
    const light = shareTree(modelOf(name, format, 'light'), pictures)
    const dark = shareTree(modelOf(name, format, 'dark'), pictures)

    expect(withoutColours(dark)).toEqual(withoutColours(light))
    expect(dark).not.toEqual(light)
  })

  it.each(cases)('of %s, %s, draw each with its own palette and the Team colours, nothing else', (name, format) => {
    for (const look of SHARE_LOOKS) {
      const allowed = new Set([...Object.values(SHARE_PALETTES[look]), ...teamHexes].map(hex => hex.toLowerCase()))
      const used = stringsOf(shareTree(modelOf(name, format, look), pictures)).flatMap(text => text.match(HEX) ?? []).map(hex => hex.toLowerCase())
      expect(used.filter(hex => !allowed.has(hex))).toEqual([])
    }
  })

  it('draws the dark version on the dark paper, with a cream frame and the dark header', () => {
    const style = (shareTree(modelOf('kurz', 'wide', 'dark'), pictures).props as { style: Record<string, unknown> }).style

    expect(style).toMatchObject({ background: '#1c1b19', color: '#f7efe1', border: '6px solid #f7efe1' })
  })
})
