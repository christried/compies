import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { clean, normalise } from './css-tokens'

// The look and motion of the app's tooltip (#873, 18-notizen § NoteToolbar „Tooltip“ and § Motion, CODING_STANDARDS § Motion): 32 high, radius 8, ink fill,
// paper text 13 / 700, shadow-soft; in, opacity 0→1 and 4 px towards its anchor over --cp-dur-fast on --cp-ease-out, out over --cp-dur-instant on
// --cp-ease-in; under reduced motion the fade without the 4 px. jsdom computes no cascade, so the numbers are pinned at the component's stylesheet.
const source = readFileSync(resolve(import.meta.dirname, '../../app/components/common/AppTooltip.vue'), 'utf8')
const css = normalise(clean(source.match(/<style[^>]*>([\s\S]*)<\/style>/)![1]!))
const block = (selector: string) => {
  const start = css.indexOf(`${selector} {`)
  if (start < 0) throw new Error(`${selector} is not in AppTooltip`)
  return css.slice(start, css.indexOf('}', start))
}

describe('the tooltip look (#873)', () => {
  it('wears the Notes toolbar tooltip: ink fill, paper text 13 / 700, radius 8, 32 high, shadow-soft, never in the pointer\'s way', () => {
    const classes = source.match(/class="(cp-tip [^"]+)"/)![1]!.split(' ')

    expect(classes).toEqual(expect.arrayContaining(['bg-ink', 'text-paper', 'text-[13px]', 'font-bold', 'rounded-[8px]', 'py-1.5', 'leading-5', 'shadow-soft', 'pointer-events-none', 'fixed']))
  })
})

describe('the tooltip motion (#873)', () => {
  it('comes from 4 px away and transparent', () => {
    expect(block('.cp-tip-enter-from, .cp-tip-leave-to')).toContain('opacity: 0')
    expect(block('.cp-tip-enter-from, .cp-tip-leave-to')).toContain('transform: translateY(var(--tip-y))')
    expect(block('.cp-tip')).toContain('--tip-y: 4px')
    expect(block('.cp-tip[data-side=above]')).toContain('--tip-y: -4px')
  })

  it('arrives over --cp-dur-fast on --cp-ease-out and leaves over --cp-dur-instant on --cp-ease-in', () => {
    expect(block('.cp-tip-enter-active')).toContain('transition: opacity var(--cp-dur-fast) var(--cp-ease-out), transform var(--cp-dur-fast) var(--cp-ease-out)')
    expect(block('.cp-tip-leave-active')).toContain('transition: opacity var(--cp-dur-instant) var(--cp-ease-in), transform var(--cp-dur-instant) var(--cp-ease-in)')
  })

  it.each(['@media (prefers-reduced-motion: reduce) { .cp-tip {', '[data-motion=reduced] .cp-tip {'])('keeps the fade and drops the 4 px under reduced motion (%s)', (selector) => {
    const start = css.indexOf(selector)
    expect(start).toBeGreaterThan(-1)
    expect(css.slice(start, css.indexOf('}', start))).toContain('--tip-y: 0px')
  })
})
