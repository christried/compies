import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { Pencil } from '@lucide/vue'
import { beforeEach, describe, expect, it } from 'vitest'
import IconButton from '~/components/common/IconButton.vue'

// The icon-only button says what it does in the app's tooltip (#873), not in a native `title`; `tooltip: false` shows none, for a button whose popover
// opens on hover (#616). Its label stays its one accessible name. When the tooltip shows is AppTooltip's (app-tooltip.test.ts).

const LABEL = 'Spiel bearbeiten'

async function focusByKeyboard(props: Record<string, unknown> = {}) {
  await mountSuspended(IconButton, { props: { icon: Pencil, label: LABEL, ...props }, attachTo: document.body })
  const button = document.querySelector<HTMLButtonElement>('button')!
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
  button.focus()
  await flushPromises()
  return button
}

const tooltip = () => document.querySelector<HTMLElement>('[data-tooltip]')

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('IconButton and its tooltip (#873)', () => {
  it('shows its label in the app tooltip and sets no native title', async () => {
    const button = await focusByKeyboard()

    expect(button.hasAttribute('title')).toBe(false)
    expect(button.getAttribute('aria-label')).toBe(LABEL)
    expect(tooltip()?.textContent?.trim()).toBe(LABEL)
  })

  it('shows no tooltip with `tooltip: false`', async () => {
    const button = await focusByKeyboard({ tooltip: false })

    expect(button.hasAttribute('title')).toBe(false)
    expect(tooltip()).toBeNull()
  })
})
