import { describe, expect, it } from 'vitest'
import { build, clean, colour, contrast, dark, light, theme, themeBlock, tokens } from './css-tokens'

// Dunkel „Gedruckt“ (#1139, 28-gedrucktes-dunkel.md): a neutral near-black paper, ink edges and ink shadows, cream outlines only where the ink would vanish,
// and one orange shadow. The seam is the token file and the stylesheet as text, as in the other Dunkel tests: jsdom computes no cascade.
const value = (block: string, name: string) => clean(block).match(new RegExp(`--${name}:\\s*([^;]+);`))?.[1]?.trim()
const channels = (hex: string) => [1, 3, 5].map(at => Number.parseInt(hex.slice(at, at + 2), 16))
const TONES = ['success', 'warning', 'error', 'info']
const GROUNDS = ['paper', 'paper-2', 'surface', 'surface-2']

describe('the paper of Dunkel', () => {
  it.each(GROUNDS)('%s is neutral: no channel stands out', (ground) => {
    const rgb = channels(colour(dark, `cp-${ground}`))
    expect(Math.max(...rgb) - Math.min(...rgb)).toBeLessThanOrEqual(10)
  })

  it('has the dot grid of Hell and no spotlight', () => {
    expect(value(dark, 'cp-tex-size')).toBe(value(light, 'cp-tex-size'))
    expect(value(dark, 'cp-tex-image')).toMatch(/^radial-gradient\(rgba\(247,239,225,\.\d+\) 1\.4px, transparent 1\.6px\)$/)
  })
})

describe('shadows', () => {
  it.each(['sm', 'btn', 'card', 'float', 'lift'])('--cp-shadow-%s is ink in Dunkel', (name) => {
    expect(value(dark, `cp-shadow-${name}`)).toMatch(new RegExp(`0 ${colour(dark, 'cp-shadow-ink')}$`))
  })

  it('are orange only for the card in focus and a dialog', () => {
    const orange = [...clean(dark).matchAll(/--cp-shadow-([a-z]+):[^;]*#ff5a36/g)].map(match => match[1])
    expect(orange).toEqual(['now', 'modal'])
  })
})

describe('the two outlines', () => {
  it('are one ink in Hell, and ink and cream in Dunkel', () => {
    expect(colour(light, 'cp-edge')).toBe(colour(light, 'cp-line'))
    expect(colour(dark, 'cp-edge')).toBe(colour(dark, 'cp-shadow-ink'))
    expect(colour(dark, 'cp-line')).toBe(colour(dark, 'cp-ink'))
  })

  it.each(['light', 'dark'])('the line on a neutral ground is the line of the look (%s)', (look) => {
    const block = look === 'light' ? light : dark
    expect(colour(block, 'cp-line-rest')).toBe(colour(block, 'cp-line'))
  })

  // Every colour that has an ink of its own is a fill on which cream would glow and the ink shows.
  const fills = [...clean(theme).matchAll(/--color-on-([a-z]+):/g)].map(match => match[1]!)
  it.each([...new Set([...fills, 'mint', 'pop', 'cobalt'])])('bg-%s turns the line into the edge', (fill) => {
    expect(themeBlock(new RegExp(`@utility bg-${fill}`)) ?? clean(theme)).toContain(`@utility bg-${fill} { --cp-line: var(--cp-edge); --cp-icon-fill: var(--cp-icon-fill-on-colour); }`)
  })

  it.each(GROUNDS)('bg-%s turns it back', (ground) => {
    expect(clean(theme)).toContain(`@utility bg-${ground} { --cp-line: var(--cp-line-rest); --cp-icon-fill: var(--cp-primary); }`)
  })

  it('keeps the colour of a fill beside the line it sets, also under a variant', async () => {
    const css = await build('@theme inline {\n  --color-hot: var(--cp-hot);\n}\n@utility bg-hot { --cp-line: var(--cp-edge); }', ['hover:bg-hot'])
    expect(css).toContain('--cp-line: var(--cp-edge)')
    expect(css).toContain('background-color: var(--cp-hot)')
  })
})

// The own icons (#1135, 30-eigene-icons.md): a line in the text's colour, one flat fill, and a mark on the fill that is always ink.
describe('the own icons', () => {
  it('have a mark that reads on the fill in both looks, on paper and on a colour', () => {
    expect(value(light, 'cp-icon-mark')).toBe('currentColor')
    expect(contrast(colour(dark, 'cp-icon-mark'), colour(dark, 'cp-primary'))).toBeGreaterThanOrEqual(4.5)
    expect(contrast(colour(dark, 'cp-icon-mark'), colour(light, 'cp-icon-fill-on-colour'))).toBeGreaterThanOrEqual(4.5)
  })

  it('are a bare line on a control that is off', () => {
    expect(clean(theme)).toContain(`:is(:disabled, [aria-disabled="true"]) .lucide { --cp-icon-fill: none; --cp-icon-mark: currentColor; }`)
  })
})

describe.each([['Hell', light], ['Dunkel', dark]])('text in %s reads at 4.5:1 or more', (_look, block) => {
  const on = (text: string, ground: string) => contrast(colour(block, `cp-${text}`), colour(block, `cp-${ground}`))

  it.each(GROUNDS)('on %s', (ground) => {
    for (const text of ['ink', 'ink-2', ...TONES.map(tone => `${tone}-fg`)]) expect(on(text, ground), text).toBeGreaterThanOrEqual(4.5)
  })

  it.each(['primary', 'hot', ...TONES])('on the fill %s', (fill) => {
    expect(on(`on-${fill}`, fill)).toBeGreaterThanOrEqual(4.5)
  })

  // `bg-<tone>-tint` is 15 % of the tone on the surface (compies-theme.css).
  it.each(TONES)('on the %s tint', (tone) => {
    const [over, under] = [channels(colour(block, `cp-${tone}`)), channels(colour(block, 'cp-surface'))]
    const tint = `#${over.map((part, i) => Math.round(part * 0.15 + under[i]! * 0.85).toString(16).padStart(2, '0')).join('')}`
    for (const text of ['ink', 'ink-2', `${tone}-fg`]) expect(contrast(colour(block, `cp-${text}`), tint), text).toBeGreaterThanOrEqual(4.5)
  })
})

it('has no purple ink left in the token file', () => {
  expect(clean(tokens)).not.toMatch(/#17121d|#221b2b|#0b0810/)
})
