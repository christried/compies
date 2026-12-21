import { describe, expect, it } from 'vitest'
import { checkFeedback, FEEDBACK_HONEYPOT } from '~~/shared/feedback'

// The rules of a Feedback (#1144, spec #1143 § The rules), shared by the dialog before it sends and by the route again, so that what the dialog lets
// through christried-feedback takes (its docs/integrating.md). Made-up text and addresses only (agent-home docs/personal-data.md).

describe('the rules of a Feedback', () => {
  it('takes a Bug report as written, untrimmed, with the page it was sent from', () => {
    expect(checkFeedback({ kind: 'bug-report', text: '  Das Glücksrad bleibt hängen.\n', page: '/e/:slug' }))
      .toEqual({ ok: true, feedback: { kind: 'bug-report', text: '  Das Glücksrad bleibt hängen.\n', page: '/e/:slug' }, trapped: false })
  })

  it('refuses a text that is empty once trimmed, or no text, at the text', () => {
    expect(checkFeedback({ kind: 'idea', text: ' \n\t ' })).toEqual({ ok: false, field: 'text', problem: 'empty' })
    expect(checkFeedback({ kind: 'idea', text: '' })).toEqual({ ok: false, field: 'text', problem: 'empty' })
    expect(checkFeedback({ kind: 'idea' })).toEqual({ ok: false, field: 'text', problem: 'empty' })
    expect(checkFeedback({ kind: 'idea', text: 42 })).toEqual({ ok: false, field: 'text', problem: 'empty' })
  })

  it('takes 5000 characters as a person sees them and refuses one more: a letter with its accent counts once', () => {
    // „é“ written as e and the combining accent: two code units, one character.
    const accented = 'e\u0301'
    expect(checkFeedback({ kind: 'idea', text: accented.repeat(5000) })).toMatchObject({ ok: true })
    expect(checkFeedback({ kind: 'idea', text: accented.repeat(5001) })).toEqual({ ok: false, field: 'text', problem: 'long' })
    expect(checkFeedback({ kind: 'idea', text: `  ${'a'.repeat(5000)}  ` })).toMatchObject({ ok: true })
  })

  it('takes a Reply address on a Feedback message, trimmed', () => {
    expect(checkFeedback({ kind: 'message', text: 'Danke für den Abend!', replyAddress: ' lea.m+compies@post.example.org ' }))
      .toEqual({ ok: true, feedback: { kind: 'message', text: 'Danke für den Abend!', replyAddress: 'lea.m+compies@post.example.org' }, trapped: false })
  })

  it('leaves out an empty or blank Reply address, so the sender stays anonymous', () => {
    expect(checkFeedback({ kind: 'message', text: 'Hallo', replyAddress: '' })).toEqual({ ok: true, feedback: { kind: 'message', text: 'Hallo' }, trapped: false })
    expect(checkFeedback({ kind: 'message', text: 'Hallo', replyAddress: '   ' })).toEqual({ ok: true, feedback: { kind: 'message', text: 'Hallo' }, trapped: false })
    expect(checkFeedback({ kind: 'idea', text: 'Mehr Emotes', replyAddress: '' })).toEqual({ ok: true, feedback: { kind: 'idea', text: 'Mehr Emotes' }, trapped: false })
  })

  // The service takes 16384 bytes of UTF-8 JSON. The body the route sends, with `page` (200) and `appVersion` (50) at their longest, has
  // {"kind":"idea","text":"…","page":"…","appVersion":"…"}: 23 + 10 + 200 + 16 + 50 + 2 = 301 bytes around the text, so 16083 bytes of text fit.
  it('refuses a text whose body would pass 16384 bytes, though it has fewer than 5000 characters, at the text', () => {
    const pizza = '🍕'.repeat(4020) // 4 bytes each: 16080
    expect(checkFeedback({ kind: 'idea', text: `${pizza}abc` })).toMatchObject({ ok: true })
    expect(checkFeedback({ kind: 'idea', text: `${pizza}abcd` })).toEqual({ ok: false, field: 'text', problem: 'long' })
    expect(checkFeedback({ kind: 'idea', text: `${pizza}abc`, page: '/' })).toMatchObject({ ok: true })
  })

  it('refuses a Reply address that is none', () => {
    for (const replyAddress of ['lea@localhost', 'lea..m@example.org', 'lea example.org', 'lea@', 42, null]) {
      expect(checkFeedback({ kind: 'message', text: 'Hallo', replyAddress }), String(replyAddress)).toEqual({ ok: false, field: 'replyAddress', problem: 'invalid' })
    }
  })

  it('refuses a Reply address on a Bug report or an Idea, however valid, so that none travels with one', () => {
    expect(checkFeedback({ kind: 'bug-report', text: 'Kaputt', replyAddress: 'lea@example.org' })).toEqual({ ok: false, field: 'replyAddress', problem: 'invalid' })
    expect(checkFeedback({ kind: 'idea', text: 'Neu', replyAddress: 'lea@example.org' })).toEqual({ ok: false, field: 'replyAddress', problem: 'invalid' })
  })

  it('refuses a kind that is none of the three', () => {
    expect(checkFeedback({ kind: 'question', text: 'Hallo' })).toEqual({ ok: false, field: 'kind', problem: 'invalid' })
    expect(checkFeedback({ text: 'Hallo' })).toEqual({ ok: false, field: 'kind', problem: 'invalid' })
  })

  it('takes a page that starts with a slash, up to 200 characters, and leaves out an empty one', () => {
    expect(checkFeedback({ kind: 'idea', text: 'Neu', page: '/' })).toEqual({ ok: true, feedback: { kind: 'idea', text: 'Neu', page: '/' }, trapped: false })
    expect(checkFeedback({ kind: 'idea', text: 'Neu', page: `/${'a'.repeat(199)}` })).toMatchObject({ ok: true })
    expect(checkFeedback({ kind: 'idea', text: 'Neu', page: '' })).toEqual({ ok: true, feedback: { kind: 'idea', text: 'Neu' }, trapped: false })
  })

  it('refuses a page with a query, a fragment, a control character, without its slash, too long, or no text', () => {
    for (const page of ['/e/:slug?invite=1', '/profil#konto', '/pro\u0000fil', '/pro\nfil', 'profil', `/${'a'.repeat(200)}`, 42, null]) {
      expect(checkFeedback({ kind: 'idea', text: 'Neu', page }), String(page)).toEqual({ ok: false, field: 'page', problem: 'invalid' })
    }
  })

  it('refuses any other field by its name, and a body that is no object', () => {
    expect(checkFeedback({ kind: 'idea', text: 'Neu', mood: 'froh' })).toEqual({ ok: false, field: 'mood', problem: 'invalid' })
    expect(checkFeedback({ kind: 'idea', text: 'Neu', appVersion: '9.9.9' })).toEqual({ ok: false, field: 'appVersion', problem: 'invalid' })
    expect(checkFeedback('Neu')).toEqual({ ok: false, field: 'body', problem: 'invalid' })
    expect(checkFeedback(null)).toEqual({ ok: false, field: 'body', problem: 'invalid' })
    expect(checkFeedback([])).toEqual({ ok: false, field: 'body', problem: 'invalid' })
  })
  // The honeypot (#1145): a filled one marks a bot's request, which passes the rules but never travels on.
  it('names the honeypot so that no browser or password manager fills it in for a person', () => {
    // The words autofill heuristics match a field's name against (the HTML autocomplete tokens and the usual names of a contact form).
    expect(FEEDBACK_HONEYPOT).not.toMatch(/web|site|url|homepage|link|name|mail|phone|tel|address|street|city|zip|postal|company|organi[sz]ation|country|user|login|pass|card|birth|age|sex|gender|title|subject|message|comment/i)
  })

  it('marks a request with the honeypot filled as trapped and never carries the honeypot in the Feedback', () => {
    expect(checkFeedback({ kind: 'idea', text: 'Billige Uhren', [FEEDBACK_HONEYPOT]: 'https://spam.example.net' }))
      .toEqual({ ok: true, feedback: { kind: 'idea', text: 'Billige Uhren' }, trapped: true })
    expect(checkFeedback({ kind: 'idea', text: 'Ganz normal', [FEEDBACK_HONEYPOT]: '' }))
      .toEqual({ ok: true, feedback: { kind: 'idea', text: 'Ganz normal' }, trapped: false })
  })

  it('checks the rules before the honeypot, and refuses a honeypot that is no text', () => {
    expect(checkFeedback({ kind: 'idea', text: '', [FEEDBACK_HONEYPOT]: 'x' })).toEqual({ ok: false, field: 'text', problem: 'empty' })
    expect(checkFeedback({ kind: 'idea', text: 'Neu', [FEEDBACK_HONEYPOT]: 7 })).toEqual({ ok: false, field: FEEDBACK_HONEYPOT, problem: 'invalid' })
  })
})
