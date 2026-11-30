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
// 14-share-image-redesign.md and 26-ergebnis-bild-dunkel.md. The light version is held to the pixel to the picture of 0.31, the last
// before the dark one came (LIGHT_PNG_SHA256); the dark one's tree differs from the light one's in its colours alone.

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10]
const out = process.env.SHARE_IMAGE_OUT
const assets = fileShareAssets()

/** The size a PNG states in its IHDR chunk (bytes 16 to 23, big-endian). */
function sizeOf(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return { signature: [...bytes.slice(0, 8)], width: view.getUint32(16), height: view.getUint32(20) }
}

/**
 * The SHA-256 of each light picture as 0.31 rendered it (base 4c0fdb69), so the dark version cannot move a pixel of the light one (#686). A
 * change to the light picture on purpose (a font file, the layout) writes the new sums here, in the commit that changes it.
 */
const LIGHT_PNG_SHA256: Record<string, string> = {
  'kurz-wide': '1bf8a4b0c0cc1faead5c0faa6a3f511808e415b65270f0d514792e11d6ac8055',
  'kurz-square': 'aea86672691c2771861b13c4010a5e061360d99f5a1f8b99553da2f70849cd36',
  'lang-wide': '4cdadb213dc800f170c2804bebce3d21c79586d6c354659bc3e8e8eb8c1a050b',
  'lang-square': '36eac4807f1267b3ec524d75316cafa83dba676a5053c246001fc2f85eaf88d5',
  'tie2-wide': '088a7a580792bf306a3f33a7396388c445c56f98792c243bc109f29fcb7cdd9d',
  'tie2-square': 'de6576ca02f5b273c16de4b473c55e7269fc1f0db12e06c670738509f6728a79',
  'tie3-wide': '73f5b79d1de9396efa7f003938c695f9cf03ed0a616fc9cc6d644f2b2bec2cca',
  'tie3-square': '573f5a563aef5fd42053b03b33d15ba5c0f729629869f9f59d16b3378c433327',
  'tie5-wide': '2350bc18f30adfb039990dd084dd9a620d7560b4e913516e55b4d57f5fec4694',
  'tie5-square': '3b5d77e1e0047e1cff0104a88035065ea9756b52d69c2012504185f92b28ae44',
  'tie8-wide': 'bfcf66f76a242e78ad1db0da13a6d51729947519a4b89266b2d9ed487f856f02',
  'tie8-square': '94958fb83fa083287133c93bf0323f188766d13358cde4dfebaa7fe025996283',
  'ffa-wide': '18e1e84fe596b555cf394a988701836e05134a0226f46a4bfd9bd27225a9e08f',
  'ffa-square': 'a09bbef366ff83cdb54c314704ffd7f5006ab0ffd0a99947216b135d6b85540d',
  'ffaTie-wide': 'a75ee4990a43b7b13848d426874c00fd32436341cc42dfd4bfd8cef60b1607c8',
  'ffaTie-square': 'c2002ddd95b5b61b364ccedafa5e3edfb284b87c78d9b5bdb85005d9c08f8cea',
  'worst-wide': '5f7e608b4338e0719267743644d52ede36a2863ecd3cfb2ebf7c749bfa330728',
  'worst-square': '38a0e98ff12aa64afd9f454f9911ba53656e4f72a97045534d09e3d2567799b8',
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

    expect(style).toMatchObject({ background: '#17121d', color: '#f7efe1', border: '6px solid #f7efe1' })
  })
})
