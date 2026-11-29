import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { clean, normalise } from './css-tokens'

// The breadcrumb's motion (#815, 22-breadcrumbs § States, CODING_STANDARDS § Motion): the link's colour over --cp-dur-fast; the pill's background
// and border over --cp-dur-fast, its shadow and the press over --cp-dur-instant; all on --cp-ease-snap. Hover and keyboard focus raise the pill, a
// press moves it 3 px. jsdom computes no cascade, so the numbers are pinned at the component's stylesheet.
const source = readFileSync(resolve(import.meta.dirname, '../../app/components/common/PageBreadcrumb.vue'), 'utf8')
const css = normalise(clean(source.match(/<style[^>]*>([\s\S]*)<\/style>/)![1]!))
const block = (selector: string) => {
  const start = css.indexOf(`${selector} {`)
  if (start < 0) throw new Error(`${selector} is not in PageBreadcrumb`)
  return css.slice(start, css.indexOf('}', start))
}

describe('the breadcrumb motion (#815)', () => {
  it('changes the link\'s colour over --cp-dur-fast on --cp-ease-snap', () => {
    expect(block('.crumb-link')).toContain('transition: color var(--cp-dur-fast) var(--cp-ease-snap)')
  })

  it('changes the pill\'s background and border over --cp-dur-fast, its shadow and place over --cp-dur-instant, on --cp-ease-snap', () => {
    expect(block('.crumb-pill')).toContain('transition: background-color var(--cp-dur-fast) var(--cp-ease-snap), border-color var(--cp-dur-fast) var(--cp-ease-snap), box-shadow var(--cp-dur-instant) var(--cp-ease-snap), transform var(--cp-dur-instant) var(--cp-ease-snap)')
  })

  it('raises the pill on hover and on keyboard focus alike: border, surface and shadow', () => {
    const raised = block('.crumb-link:hover .crumb-pill, .crumb-link:focus-visible .crumb-pill')

    expect(raised).toContain('border-color: var(--cp-line)')
    expect(raised).toContain('background-color: var(--cp-surface)')
    expect(raised).toContain('box-shadow: var(--cp-shadow-sm)')
  })

  it('animates a press: the pill moves 3 px and loses its shadow', () => {
    expect(block('.crumb-link:active .crumb-pill')).toContain('transform: translate(3px, 3px)')
    expect(block('.crumb-link:active .crumb-pill')).toContain('box-shadow: none')
  })
})
