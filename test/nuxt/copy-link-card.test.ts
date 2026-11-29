import { mountSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, it, vi } from 'vitest'
import CopyLinkCard from '~/components/common/CopyLinkCard.vue'
import { useToast } from '~/composables/shell/useToast'

const url = 'http://localhost/e/freitags-zocken-k7q2-AbCdEfGhIjKl'

describe('CopyLinkCard', () => {
  it('shows the link and copies it to the clipboard with a confirmation', async () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    useState('toasts').value = []
    const page = await mountSuspended(CopyLinkCard, { props: { url, label: 'Einladungslink' } })

    expect(page.get('input').element.value).toBe(url)
    await page.get('button').trigger('click')

    expect(writeText).toHaveBeenCalledWith(url)
    expect(useToast().toasts.value.at(-1)?.text).toBe('Link kopiert')
  })

  it('shows the link in a read-only field that a click selects whole', async () => {
    const page = await mountSuspended(CopyLinkCard, { props: { url, label: 'Einladungslink' } })
    const field = page.get('input').element as HTMLInputElement

    expect(field.readOnly).toBe(true)
    await page.get('input').trigger('click')

    expect(field.selectionStart).toBe(0)
    expect(field.selectionEnd).toBe(url.length)
  })

  it('shows „Kopiert“ on the button once copied, until the link changes (#1 story 30)', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn(async () => {}) }, configurable: true })
    const page = await mountSuspended(CopyLinkCard, { props: { url, label: 'Einladungslink' } })
    expect(page.get('button').text()).toBe('Link kopieren')

    await page.get('button').trigger('click')
    await vi.waitFor(() => expect(page.get('button').text()).toBe('Kopiert'))

    await page.setProps({ url: 'http://localhost/e/freitags-zocken-k7q2-ZyXwVuTsRqPo' })
    expect(page.get('button').text()).toBe('Link kopieren')
  })

  it('names the field with the label it is given (#715)', async () => {
    const page = await mountSuspended(CopyLinkCard, { props: { url, label: 'Link zu deinen Spielen' } })

    expect(page.get('input').attributes('aria-label')).toBe('Link zu deinen Spielen')
  })
})
