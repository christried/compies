import { createHash } from 'node:crypto'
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
// 14-share-image-redesign.md and 26-ergebnis-bild-dunkel.md. The light version is held to the pixel to the picture of 0.37, the first
// in Gabarito (LIGHT_PNG_SHA256); the dark one's tree differs from the light one's in its colours alone.

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10]
const out = process.env.SHARE_IMAGE_OUT
const assets = fileShareAssets()

/** The size a PNG states in its IHDR chunk (bytes 16 to 23, big-endian). */
function sizeOf(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return { signature: [...bytes.slice(0, 8)], width: view.getUint32(16), height: view.getUint32(20) }
}

/**
 * The SHA-256 of each light picture, written with Gabarito (#1136), so the dark version cannot move a pixel of the light one (#686). A
 * change to the light picture on purpose (a font file, the layout) writes the new sums here, in the commit that changes it.
 */
const LIGHT_PNG_SHA256: Record<string, string> = {
  'kurz-wide': '3030f2756bddd77eeea39ac6f958959ef483c0e25c6e4ff53d86607f35c8ced7',
  'kurz-square': 'b7d324870a83d6c58bca8715df9eecab797a9073aa760a5e510099e1e1b94cfb',
  'lang-wide': 'e7f24fb10457d062eef052af5f70ca1b2c5b22b7eec5df6969736b1916c81919',
  'lang-square': 'f49395508aeaa6d1b4fca1194208d5e051c9a39da1f61dd73bbfa215c77f370b',
  'tie2-wide': '1668e4a8d12c8267278ce954ba8ceedffef69dce37f4bd400400091a3bc46338',
  'tie2-square': '597a764f11be5a7ccc5dbb2cc1dc7de5873a5197a157d46468596b262ee046f7',
  'tie3-wide': 'f9fc1c6d8925594d9627ac19d1421b52457b08f019d714229c67c73f7024db3d',
  'tie3-square': '964f6d1f189569a7aa92ab4758ac87badc4975adefc697affb1a7d02fedb5bae',
  'tie5-wide': '63a9e116c89c8d83598b622afedc57bc5319c46f9d4fe8eabdcdf8272c80619a',
  'tie5-square': '1d511ab2c1993be9a0d7f928ffe95c7258016503dea82a91000ae9af901ac033',
  'tie8-wide': '86ff4ab6bb6c812f4804b2a23f550feee56a15c3f1c432f7e282c4bf84d79733',
  'tie8-square': 'ec6fd9da3de2d81fc745d6df17adb08ca0dfc138448ad0c533f8238a801eadee',
  'ffa-wide': '9de41a395af717e7fd5cfb767b3b6e4b3685c92968a1e5351b2cd53a91490d0a',
  'ffa-square': 'e8ac642f4bbabe82e407573234f3f55529ad1c1743848ed23849f185ad1544d6',
  'ffaTie-wide': '727c48d139d4b2bb6e3390e0ab4b631bc10177e3faec6d9f76178e72bfae447d',
  'ffaTie-square': 'c8db9ce300a1d5fa49d0807e19a6b8852e8ec56031f7cf986698589e2c98e4ed',
  'worst-wide': 'ac6ee5bc8ed8da78ee76c5afed77881090bd2d14eabebbc161d8e41f52e67bc2',
  'worst-square': '04c0e1b3f0e6ab042350038c0ba3c1a04c73e97f22b2d648383995e5e48b1f40',
}

const copy = { share: de.share, team: de.team, common: { deletedUser: de.common.deletedUser } }
const modelOf = (name: string, format: ShareFormat, look: ShareLook) => shareImageModel(SHARE_CASES[name]!, format, copy, look)!
const pictures = { head: 'data:head', burst: 'data:burst', dance: 'data:dance' }

describe('renderShareImage', () => {
  const cases = Object.keys(SHARE_CASES).flatMap(name => SHARE_FORMATS.flatMap(format => SHARE_LOOKS.map(look => [name, format, look] as const)))

  it.each(cases)('draws %s as a PNG of the %s size, %s', async (name, format, look) => {
    const bytes = await renderShareImage(modelOf(name, format, look), assets)

    expect(sizeOf(bytes)).toEqual({ signature: PNG_SIGNATURE, ...SHARE_SIZE[format] })
    if (look === 'light') expect(createHash('sha256').update(bytes).digest('hex')).toBe(LIGHT_PNG_SHA256[`${name}-${format}`])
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
