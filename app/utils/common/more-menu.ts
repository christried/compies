import type { Component } from 'vue'

/** What the rule reads of a menu entry (MoveToMenuList's `MoveTarget`). */
interface MenuEntry {
  icon?: Component
  hold?: () => Promise<boolean>
  danger?: boolean
  reason: string | null
}

export type MoreMenuShape<T extends MenuEntry> = { kind: 'none' } | { kind: 'button', entry: T & { icon: Component } } | { kind: 'menu' }

/**
 * What a „…“ trigger shows for its entries (#872, spec #1037 § A menu with one entry): nothing for none; for exactly one plain entry
 * that entry's own button, with its icon and its name; the menu otherwise. A destructive entry and a hold never become the button, so
 * nothing destructive stands in plain sight; neither does an entry without an icon (the button would have nothing to show) or with a
 * reason (only the menu reads it out). MoreMenu derives it at every render, so a Realtime change of the entries switches it.
 */
export function moreMenuShape<T extends MenuEntry>(entries: T[]): MoreMenuShape<T> {
  if (entries.length === 0) return { kind: 'none' }
  const [only] = entries
  if (entries.length === 1 && only && only.icon && !only.danger && !only.hold && only.reason === null) return { kind: 'button', entry: { ...only, icon: only.icon } }
  return { kind: 'menu' }
}
