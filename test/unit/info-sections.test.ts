import { describe, expect, it } from 'vitest'
import { INFO_SECTIONS, INFO_TOPICS, infoSections, pickBanHowLines } from '../../app/utils/setup/info-sections'
import de from '~~/i18n/locales/de.json'

// InfoSheet shows what the table lists, so a typo in de.json must fail here instead of silently dropping a section (D6).

function textAt(path: string): unknown {
  return path.split('.').reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], de)
}

describe('INFO_SECTIONS', () => {
  it.each(INFO_TOPICS)('has the heading and every paragraph of „%s“ in de.json', (topic) => {
    expect(INFO_SECTIONS[topic].length).toBeGreaterThan(0)
    for (const { section, parts } of INFO_SECTIONS[topic]) {
      expect(textAt(`setup.info.sections.${section}`), `heading of ${section}`).toEqual(expect.any(String))
      for (const part of parts) {
        expect(textAt(`setup.info.${topic}.${part}`), `${topic}.${part}`).toEqual(expect.any(String))
      }
    }
  })
})

// „So wird gespielt“ of Pick & Ban (#1071): five lines, the second in its free-for-all form without a team.
describe('pickBanHowLines', () => {
  it.each([false, true])('has five lines in de.json (free-for-all: %s)', (ffa) => {
    const lines = pickBanHowLines(ffa)
    expect(lines).toHaveLength(5)
    for (const line of lines) expect(textAt(line), line).toEqual(expect.any(String))
  })

  it('names no team in free-for-all', () => {
    for (const line of pickBanHowLines(true)) expect(textAt(line)).not.toMatch(/Team/)
    expect(textAt(pickBanHowLines(false)[1]!)).toMatch(/Im Team/)
  })
})

// Free-for-all (#1057, spec #1053 story 28): a paragraph that speaks of a team has a form without one.
describe('infoSections in free-for-all', () => {
  it('is the table itself in Teams', () => {
    for (const topic of INFO_TOPICS) expect(infoSections(topic, false)).toEqual(INFO_SECTIONS[topic])
  })

  it.each(INFO_TOPICS)('has every paragraph of „%s“ in de.json, and none that names a team', (topic) => {
    for (const { parts } of infoSections(topic, true)) {
      for (const part of parts) {
        const text = textAt(`setup.info.${topic}.${part}`)
        expect(text, `${topic}.${part}`).toEqual(expect.any(String))
        if (topic !== 'teams') expect(text, `${topic}.${part}`).not.toMatch(/Team/)
      }
    }
  })

  it('explains the Lucky Wheel\'s Vetoes without „Im Team“', () => {
    expect(infoSections('wheel', true)[0]).toEqual({ section: 'how', parts: ['howFfa', 'vetoHidden'] })
  })
})
