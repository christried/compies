import { Download, Trash2 } from '@lucide/vue'
import { describe, expect, it } from 'vitest'
import { moreMenuShape } from '~/utils/common/more-menu'

// What a „…“ trigger shows for its entries (#872): nothing for none, the entry's own button for one plain entry, and the menu otherwise.
// A destructive entry and a hold never stand in plain sight: their menu stays.
const calendar = { key: 'calendar', label: 'Session 1 in den Kalender', icon: Download, reason: null }
const reschedule = { key: 'reschedule', label: 'Verschieben', reason: null }

describe('moreMenuShape (#872)', () => {
  it('shows nothing for no entry', () => {
    expect(moreMenuShape([])).toEqual({ kind: 'none' })
  })

  it('turns one plain entry into its own button', () => {
    expect(moreMenuShape([calendar])).toEqual({ kind: 'button', entry: calendar })
  })

  it('keeps the menu for one destructive entry', () => {
    expect(moreMenuShape([{ key: 'removeAccount', label: 'Konto löschen', icon: Trash2, reason: null, danger: true }])).toEqual({ kind: 'menu' })
  })

  it('keeps the menu for one hold entry', () => {
    expect(moreMenuShape([{ key: 'remove', label: 'Entfernen', icon: Trash2, reason: null, hold: async () => true }])).toEqual({ kind: 'menu' })
  })

  it('keeps the menu for one entry without an icon, which a button could not show, and for one with a reason, which only the menu reads out', () => {
    expect(moreMenuShape([{ key: 'removeImage', label: 'Profilbild entfernen', reason: null }])).toEqual({ kind: 'menu' })
    expect(moreMenuShape([{ ...calendar, reason: 'Noch kein Termin' }])).toEqual({ kind: 'menu' })
  })

  it('keeps the menu for several entries', () => {
    expect(moreMenuShape([calendar, reschedule])).toEqual({ kind: 'menu' })
  })
})
