import { describe, expect, it } from 'vitest'
import { clean, theme, tokens } from './css-tokens'

// The fallback faces of the UI font (28-gedrucktes-dunkel.md § UI font): until Gabarito is there, a system font drawn at its width and in its line box, so the
// page does not jump at the swap. The numbers of Gabarito are the font file's (hhea, per em): ascent .94, descent .26, no line gap. jsdom loads no font, so
// the faces are read as text.
const ASCENT = 94
const DESCENT = 26

const faces = [...clean(theme).matchAll(/@font-face\s*\{([^}]*)\}/g)].map(([, body]) => {
  const value = (name: string) => body!.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1]?.trim() ?? ''
  const percent = (name: string) => Number.parseFloat(value(name))
  return { family: value('font-family').replaceAll('"', ''), weight: value('font-weight'), src: value('src'), size: percent('size-adjust'), ascent: percent('ascent-override'), descent: percent('descent-override'), gap: value('line-gap-override') }
})

describe('the fallback of Gabarito', () => {
  it.each(['Gabarito Fallback', 'Gabarito Fallback Android'])('„%s“ covers every weight, with a face for text and one for bold', (family) => {
    expect(faces.filter(face => face.family === family).map(face => face.weight)).toEqual(['400 599', '600 900'])
  })

  it('has the line box of Gabarito in every face, from a font on the device', () => {
    for (const face of faces) {
      expect(face.src).toMatch(/^local\(/)
      expect(face.src).not.toContain('url(')
      expect(face.ascent * face.size / 100).toBeCloseTo(ASCENT, 1)
      expect(face.descent * face.size / 100).toBeCloseTo(DESCENT, 1)
      expect(face.gap).toBe('0%')
    }
  })

  it('stands right behind Gabarito wherever the tokens name it', () => {
    const stacks = [...clean(tokens).matchAll(/--cp-font-[a-z]+:\s*([^;]*"Gabarito"[^;]*);/g)].map(match => match[1])
    expect(stacks).toHaveLength(4)
    for (const stack of stacks) expect(stack).toContain('"Gabarito", "Gabarito Fallback", "Gabarito Fallback Android", system-ui')
  })
})
