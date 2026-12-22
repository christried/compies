import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { createError, readBody } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import FeedbackDialog from '~/components/shell/FeedbackDialog.vue'
import { FEEDBACK_HONEYPOT } from '~~/shared/feedback'
import { useFeedback } from '~/composables/shell/useFeedback'
import { kitty, signInAs } from './auth'
import { shownToasts } from './event-page'

// The Feedback dialog (#1144, spec #1143 stories 4 to 21): the sender picks a Feedback message, a Bug report or an Idea, writes, and for a
// Feedback message may give a Reply address; they learn only whether it arrived. The route is faked with `registerEndpoint`. The dialog is a
// sheet teleported to the body, so the tests query the document. Made-up text and addresses only (agent-home docs/personal-data.md).

const served = {
  canSend: true,
  posts: [] as unknown[],
  /** How the POST answers: arrived, a refusal of a field, the limit with its seconds, or not arrived. */
  answer: 'arrived' as 'arrived' | { field: string } | { retryAfter: number } | 'not-arrived',
  /** While set, the POST waits for it. */
  hold: null as Promise<void> | null,
}

registerEndpoint('/api/feedback', { method: 'GET', handler: () => ({ canSend: served.canSend }) })
registerEndpoint('/api/feedback', {
  method: 'POST',
  handler: async (event) => {
    served.posts.push(await readBody(event))
    if (served.hold) await served.hold
    const answer = served.answer
    if (answer === 'arrived') return { status: 'arrived' }
    if (answer === 'not-arrived') throw createError({ statusCode: 502, statusMessage: 'feedback_not_arrived' })
    if ('field' in answer) throw createError({ statusCode: 400, statusMessage: 'invalid_feedback', data: { field: answer.field } })
    throw createError({ statusCode: 429, statusMessage: 'rate_limited', data: { retryAfter: answer.retryAfter } })
  },
})

const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')
const kinds = () => [...dialog()!.querySelectorAll<HTMLButtonElement>('[role="radiogroup"] [role="radio"]')]
const kind = (label: string) => kinds().find(radio => radio.textContent?.trim() === label)!
const field = (label: string) => {
  const found = [...dialog()!.querySelectorAll('label')].find(item => item.textContent?.trim().startsWith(label))
  return found ? document.getElementById(found.htmlFor) as HTMLInputElement | HTMLTextAreaElement : null
}
const textArea = () => dialog()!.querySelector('textarea')!
const sendButton = () => [...dialog()!.querySelectorAll('button')].find(button => /Abschicken|Wird gesendet/.test(button.textContent ?? ''))!

async function type(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  input.value = value
  input.dispatchEvent(new Event('input'))
  await flushPromises()
}

async function click(element: HTMLElement) {
  element.click()
  await flushPromises()
}

/** Opens the dialog over `route`, as the footer's entry does, and waits until it knows whether it can send. */
async function openDialog(route = '/') {
  const wrapper = await mountSuspended(FeedbackDialog, { route, attachTo: document.body })
  useFeedback().show()
  await vi.waitFor(() => expect(dialog()).not.toBeNull())
  await flushPromises()
  return wrapper
}

beforeEach(() => {
  document.body.innerHTML = ''
  useFeedback().open.value = false
  useState('toasts').value = []
  signInAs(kitty)
  served.canSend = true
  served.posts = []
  served.answer = 'arrived'
  served.hold = null
})

describe('the Feedback dialog', () => {
  it('has the Reply address field for a Feedback message only, never filled in, and clears it when the kind changes', async () => {
    await openDialog()
    const address = field('Antwortadresse')!
    expect(address.value).toBe('')
    expect(address.getAttribute('type')).toBe('email')

    await type(address, 'mo@example.org')
    await click(kind('Fehler'))
    expect(field('Antwortadresse')).toBeNull()
    await click(kind('Idee'))
    expect(field('Antwortadresse')).toBeNull()

    await click(kind('Nachricht'))
    expect(field('Antwortadresse')!.value).toBe('')
  })

  it('sends the kind, the text and the pattern of the page it opened over, never its real address, then thanks and closes', async () => {
    await openDialog('/e/freitags-zocken-AbCdEfGh')
    await click(kind('Fehler'))
    await type(textArea(), 'Das Glücksrad bleibt hängen.')

    await click(sendButton())

    await vi.waitFor(() => expect(dialog()).toBeNull())
    expect(served.posts).toEqual([{ kind: 'bug-report', text: 'Das Glücksrad bleibt hängen.', page: '/e/:slug' }])
    expect(shownToasts()).toEqual([expect.objectContaining({ tone: 'success', text: 'Danke! Dein Feedback ist angekommen.' })])
  })

  it('shows a field the server refused at that field', async () => {
    await openDialog()
    served.answer = { field: 'replyAddress' }
    await type(textArea(), 'Hallo')
    await type(field('Antwortadresse')!, 'mo@example.org')

    await click(sendButton())

    await vi.waitFor(() => expect(field('Antwortadresse')!.getAttribute('aria-invalid')).toBe('true'))
    expect(dialog()!.textContent).toContain('Das ist keine E-Mail-Adresse.')
    expect(textArea().getAttribute('aria-invalid')).toBeNull()
  })

  it('disables the send button while the Feedback is on its way, so it goes once', async () => {
    await openDialog()
    let release = () => {}
    served.hold = new Promise<void>((resolve) => {
      release = resolve
    })
    await type(textArea(), 'Einmal bitte')

    await click(sendButton())
    await vi.waitFor(() => expect(served.posts).toHaveLength(1))
    expect(sendButton().getAttribute('aria-disabled')).toBe('true')
    expect(sendButton().textContent).toContain('Wird gesendet …')
    await click(sendButton())

    release()
    await vi.waitFor(() => expect(dialog()).toBeNull())
    expect(served.posts).toHaveLength(1)
  })

  // The honeypot (#1145, spec #1143 story 32): a field a person never sees, hears or reaches; a bot that fills it is sent on as one.
  describe('the honeypot', () => {
    const honeypot = () => dialog()!.querySelector<HTMLInputElement>(`input[name="${FEEDBACK_HONEYPOT}"]`)!

    it('is hidden from people and assistive technology and never focusable', async () => {
      await openDialog()
      const input = honeypot()

      const hidden = input.closest('[aria-hidden="true"]')!
      expect(hidden).not.toBeNull()
      expect(hidden.hasAttribute('inert')).toBe(true)
      expect(input.getAttribute('tabindex')).toBe('-1')
      expect(input.getAttribute('autocomplete')).toBe('off')
      // Password managers keep out of it: 1Password, LastPass, Bitwarden and Dashlane each by their own attribute.
      expect(input.hasAttribute('data-1p-ignore')).toBe(true)
      expect(input.getAttribute('data-lpignore')).toBe('true')
      expect(input.hasAttribute('data-bwignore')).toBe(true)
      expect(input.getAttribute('data-form-type')).toBe('other')
      expect(input.labels?.length ?? 0).toBe(0)
      const reachable = [...dialog()!.querySelectorAll<HTMLElement>('input, textarea, button')].filter(element => !element.closest('[inert]'))
      expect(reachable).not.toContain(input)
    })

    it('sends nothing of an empty honeypot, as a person leaves it', async () => {
      await openDialog()
      await type(textArea(), 'Ganz normal')

      await click(sendButton())

      await vi.waitFor(() => expect(dialog()).toBeNull())
      expect(served.posts).toEqual([{ kind: 'message', text: 'Ganz normal', page: '/' }])
    })

    it('sends what a bot filled in, for the server to recognise it', async () => {
      await openDialog()
      await type(textArea(), 'Billige Uhren')
      await type(honeypot(), 'https://spam.example.net')

      await click(sendButton())

      await vi.waitFor(() => expect(dialog()).toBeNull())
      expect(served.posts).toEqual([{ kind: 'message', text: 'Billige Uhren', page: '/', [FEEDBACK_HONEYPOT]: 'https://spam.example.net' }])
    })
  })
})
