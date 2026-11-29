import { flushPromises } from '@vue/test-utils'

// What the app's tooltip (AppTooltip, #873) says over an element, read the way a keyboard brings it: focus the element it sits in, read the
// teleported tooltip, blur. jsdom lays nothing out, so `cut` sets the element's measures: wider content than box (cut with „…“) or as wide (whole).
// Null when no tooltip shows.
export async function tooltipOf(target: Element | { element: Element }, options: { cut?: boolean } = {}): Promise<string | null> {
  const element = 'element' in target ? target.element : target
  const width = options.cut ? 240 : 120
  Object.defineProperty(element, 'scrollWidth', { value: width, configurable: true })
  Object.defineProperty(element, 'clientWidth', { value: 120, configurable: true })
  Object.defineProperty(element, 'scrollHeight', { value: 20, configurable: true })
  Object.defineProperty(element, 'clientHeight', { value: 20, configurable: true })
  // A key last, so the focus counts as the keyboard's (input-modality.ts); Shift moves nothing. A tooltip already open (a sheet's focused
  // close button) is not this element's.
  const open = new Set(document.querySelectorAll('[data-tooltip]'))
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift' }))
  element.dispatchEvent(new FocusEvent('focus'))
  await flushPromises()
  const shown = [...document.querySelectorAll('[data-tooltip]')].find(tip => !open.has(tip))
  const text = shown?.textContent?.trim() ?? null
  element.dispatchEvent(new FocusEvent('blur'))
  await flushPromises()
  return text
}
