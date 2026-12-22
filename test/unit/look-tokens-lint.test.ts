import { resolve } from 'node:path'
import { ESLint } from 'eslint'
import { describe, expect, it } from 'vitest'

// The repo's own ESLint config refuses a font size, line height or corner radius that is not on the scale (#1140, 01-tokens.md).
const eslint = new ESLint({ cwd: resolve(import.meta.dirname, '../..') })
const RULE = 'look/on-the-scale'

async function refused(code: string, filePath = 'app/components/common/Any.vue') {
  const [result] = await eslint.lintText(code, { filePath, warnIgnored: true })
  return result!.messages.filter(m => m.ruleId === RULE).map(m => m.message.match(/„(.+?)“/)?.[1])
}
const template = (attributes: string) => `<template>\n  <p ${attributes} />\n</template>\n`

describe('the lint rule for the type scale and the radii', () => {
  it.each([
    'text-[14px]', 'md:text-[1.5rem]', 'text-[clamp(20px,5vw,40px)]', 'text-[length:13px]',
    'leading-[1.3]', 'sideways:leading-[18px]',
    'rounded-[12px]', 'rounded-t-[11px]', 'md:rounded-[14px_14px_4px_14px]',
    '[font-size:13px]', '[border-radius:9px]', '[line-height:1.1]',
    'text-sm', 'text-2xl', 'rounded-2xl', 'rounded-t-3xl',
    // A line height behind the size's slash, Tailwind's looser leadings and one corner's longhand (review of 0.37).
    'text-ui/[18px]', 'text-ui/5', 'md:text-num-lg/none', 'text-display-xl/(--lh)',
    'leading-relaxed', 'leading-loose', '[border-top-left-radius:9px]', '[border-end-end-radius:4px]',
  ])('refuses %s in a class', async (name) => {
    expect(await refused(template(`class="flex ${name} font-bold"`))).toEqual([name.replace(/^[a-z]+:/, '')])
  })

  it.each([
    'text-ui', 'text-num-lg', 'leading-none', 'leading-5', 'rounded-card', 'rounded-t-xl', 'rounded-full',
    'text-[#151515]', 'text-[color:var(--cp-hot)]', 'text-[.86em]', 'text-[length:inherit]', 'text-(length:--note-fs)', 'h-[18px]', 'tracking-[.08em]',
    'text-ink/50', 'bg-hot/70', 'text-on-primary/80', 'leading-snug', 'leading-normal', 'aspect-16/9',
  ])('lets %s pass', async (name) => {
    expect(await refused(template(`class="${name}"`))).toEqual([])
  })

  it('reads a bound class: strings, templates and object keys', async () => {
    expect(await refused(template(':class="[on ? \'text-[14px]\' : `rounded-[9px] ${x}`, { \'leading-[1.1]\': on }]"')))
      .toEqual(['text-[14px]', 'rounded-[9px]', 'leading-[1.1]'])
  })

  it('reads class strings in script, in a component and in a module, and no comment', async () => {
    expect(await refused('<script setup lang="ts">\n// was text-[13px]\nconst SIZE = { md: \'h-11 text-[16px]\' }\n</script>\n')).toEqual(['text-[16px]'])
    expect(await refused('export const CHIP = `rounded-[7px] px-2`\n', 'app/utils/form/any.ts')).toEqual(['rounded-[7px]'])
  })

  it('names every value of a string once each', async () => {
    expect(await refused(template('class="text-[14px] md:text-[14px] rounded-[3px]"'))).toEqual(['text-[14px]', 'rounded-[3px]'])
  })

  it('allows a one-off only in the file that has it', async () => {
    const title = template('class="text-[clamp(32px,5vw,52px)]"')
    expect(await refused(title, 'app/components/ceremony/AwardCeremony.vue')).toEqual([])
    expect(await refused(title)).toEqual(['text-[clamp(32px,5vw,52px)]'])
  })
})
