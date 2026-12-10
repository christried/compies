import { describe, expect, it } from 'vitest'
import { inReminderWindow, pushMessageOf, reminderDueAt, pushRecipients, type PushMoment, type PushRegistrationRow } from '../../server/domain/push'

// What a Push message says and who gets it (#1087, spec #1085 § Sending, stories 10 to 12, 14 to 18, 20 to 22).

const event = { name: 'Freitags-Zocken', slug: 'k7Qm2xPa', phase: 'date_set' as const, deletedAt: null }
const sessionId = '6f2c1d1e-0000-4000-8000-000000000001'

function moment(overrides: Partial<PushMoment> = {}): PushMoment {
  return { kind: 'date_set', sessionId, startsAt: new Date('2026-10-24T18:30:00Z'), causedBy: 'host', ...overrides }
}

describe('the text of a Push message', () => {
  it('names the Event and the Date when a Date is set, and opens the Event page', () => {
    expect(pushMessageOf(moment(), event)).toEqual({
      title: 'Freitags-Zocken',
      body: 'Termin steht: Sa 24.10. um 20:30 Uhr.',
      url: '/e/k7Qm2xPa',
      tag: `session-${sessionId}`,
    })
  })

  it('names the new Date of a Reschedule', () => {
    expect(pushMessageOf(moment({ kind: 'date_rescheduled', startsAt: new Date('2026-11-06T18:00:00Z') }), event).body).toBe('Neuer Termin: Fr 06.11. um 19:00 Uhr.')
  })

  it('says that a new search for the Date has begun on a Reopen', () => {
    expect(pushMessageOf(moment({ kind: 'date_reopened', startsAt: null }), event).body).toBe('Neue Terminsuche: Der Termin ist wieder offen.')
  })

  it('says that the Session has begun on a start', () => {
    expect(pushMessageOf(moment({ kind: 'session_started' }), event).body).toBe('Die Session hat begonnen.')
  })

  it('says that the Session begins soon, with its Date, an hour before (#1088)', () => {
    expect(pushMessageOf(moment({ kind: 'reminder', causedBy: null }), event).body).toBe('Bald geht’s los: Sa 24.10. um 20:30 Uhr.')
  })

  it('keeps the same tag for every message of one Session, so a newer one replaces the older on the device', () => {
    const tags = (['date_set', 'date_rescheduled', 'date_reopened', 'session_started'] as const).map(kind => pushMessageOf(moment({ kind }), event).tag)
    expect(new Set(tags)).toEqual(new Set([`session-${sessionId}`]))
  })

  it('tells the time in Berlin across the change of the clocks in autumn', () => {
    // 2026-10-25 03:00 summer time becomes 02:00 winter time: the same UTC hour is one Berlin hour earlier after it.
    expect(pushMessageOf(moment({ startsAt: new Date('2026-10-24T18:30:00Z') }), event).body).toBe('Termin steht: Sa 24.10. um 20:30 Uhr.')
    expect(pushMessageOf(moment({ startsAt: new Date('2026-10-25T18:30:00Z') }), event).body).toBe('Termin steht: So 25.10. um 19:30 Uhr.')
  })

  it('tells the time in Berlin across the change of the clocks in spring', () => {
    expect(pushMessageOf(moment({ startsAt: new Date('2027-03-27T19:30:00Z') }), event).body).toBe('Termin steht: Sa 27.03. um 20:30 Uhr.')
    expect(pushMessageOf(moment({ startsAt: new Date('2027-03-28T19:30:00Z') }), event).body).toBe('Termin steht: So 28.03. um 21:30 Uhr.')
  })

  it('names no person, whoever caused it', () => {
    const named = { name: 'Hostess', email: 'host@example.com' }
    for (const kind of ['date_set', 'date_rescheduled', 'date_reopened', 'session_started'] as const) {
      const text = JSON.stringify(pushMessageOf(moment({ kind, causedBy: 'Hostess' }), event))
      expect(text).not.toContain(named.name)
      expect(text).not.toContain(named.email)
    }
  })

  it('keeps an Event name with replacement patterns as typed', () => {
    expect(pushMessageOf(moment(), { ...event, name: 'Zocken $& {day}' }).title).toBe('Zocken $& {day}')
  })
})

describe('who gets a Push message', () => {
  const registration = (userId: string, device = 1): PushRegistrationRow => ({ userId, endpoint: `https://fcm.googleapis.com/fcm/send/${userId}-${device}`, p256dh: 'B', auth: 'a' })
  const endpoints = (rows: readonly PushRegistrationRow[]) => rows.map(row => row.endpoint)

  it('leaves out the Member who caused it and sends to every other device of the Members', () => {
    const rows = [registration('host'), registration('kim'), registration('kim', 2), registration('lu')]
    expect(endpoints(pushRecipients(event, rows, 'host'))).toEqual([rows[1]!.endpoint, rows[2]!.endpoint, rows[3]!.endpoint])
  })

  it('sends to the Host like anyone else when nobody caused it', () => {
    const rows = [registration('host'), registration('kim')]
    expect(endpoints(pushRecipients(event, rows, null))).toEqual(endpoints(rows))
  })

  it('sends nothing when only the Member who caused it has a device', () => {
    expect(pushRecipients(event, [registration('host'), registration('host', 2)], 'host')).toEqual([])
  })

  it('sends nothing when no Member has a device', () => {
    expect(pushRecipients(event, [], 'host')).toEqual([])
  })

  it('sends nothing for a Deleted Event', () => {
    expect(pushRecipients({ ...event, deletedAt: new Date('2026-10-01T10:00:00Z') }, [registration('kim')], 'host')).toEqual([])
  })

  it('sends nothing for a finished Event', () => {
    expect(pushRecipients({ ...event, phase: 'finished' }, [registration('kim')], 'host')).toEqual([])
  })
})

describe('the reminder\'s window (#1088)', () => {
  const startsAt = new Date('2026-10-24T18:30:00Z')
  const before = (minutes: number) => new Date(startsAt.getTime() - minutes * 60_000)

  it('holds a Date at most an hour ahead and later than now', () => {
    expect(inReminderWindow(startsAt, before(60))).toBe(true)
    expect(inReminderWindow(startsAt, before(1))).toBe(true)
  })

  it('holds neither a Date more than an hour ahead nor one that has come', () => {
    expect(inReminderWindow(startsAt, before(61))).toBe(false)
    expect(inReminderWindow(startsAt, before(0))).toBe(false)
    expect(inReminderWindow(startsAt, before(-5))).toBe(false)
  })
})

describe('when the reminder of new Dates is due, which the Worker\'s timer waits for', () => {
  const now = new Date('2026-10-24T12:00:00Z')
  const hoursAhead = (hours: number) => new Date(now.getTime() + hours * 60 * 60_000)

  it('is an hour before the earliest Date', () => {
    expect(reminderDueAt([hoursAhead(5), hoursAhead(3), null], now)).toEqual(hoursAhead(2))
  })

  it('is never for a Date in the window, which a write marks as reminded at once, nor for none', () => {
    expect(reminderDueAt([hoursAhead(0.5)], now)).toBeNull()
    expect(reminderDueAt([hoursAhead(1)], now)).toBeNull()
    expect(reminderDueAt([null], now)).toBeNull()
    expect(reminderDueAt([], now)).toBeNull()
  })

  it('leaves a Date in the window out and takes the next', () => {
    expect(reminderDueAt([hoursAhead(0.5), hoursAhead(4)], now)).toEqual(hoursAhead(3))
  })
})
