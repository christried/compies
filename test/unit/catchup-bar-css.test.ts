import { describe, expect, it } from 'vitest'
import { clean, normalise, theme } from './css-tokens'

// The catch-up action bar's rise on a phone (24-aufholjagd § 04-motion addition: „the action bar slides up `translateY(100%) → 0` `dur-base` `ease-out`
// when the turn opens (reduced: instant)“). The seam is the stylesheet: a test environment computes no animation.
const css = normalise(clean(theme))

describe('animate-bar-in', () => {
  it('slides the bar up from its own height over dur-base on ease-out', () => {
    expect(css).toContain('--animate-bar-in: cp-veto-in var(--cp-dur-base) var(--cp-ease-out) both;')
    expect(css).toContain('@keyframes cp-veto-in { from { transform: translateY(100%); } }')
  })

  it('is instant under reduced motion, by the device and by the app’s own switch', () => {
    const device = css.match(/@media \(prefers-reduced-motion: reduce\) \{(.*?)\} \}/)?.[1] ?? ''
    expect(device).toMatch(/[^{}]*\.animate-bar-in[^{}]*\{ animation: none;/)
    expect(css).toMatch(/\[data-motion=reduced\] \.animate-bar-in[^{}]*\{ animation: none; \}/)
  })
})
