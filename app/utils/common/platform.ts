// What the browser tells about the device: the Apple save shortcut, the platform and whether the app is installed.

/** Whether a user agent string names an Apple platform, where the save shortcut is ⌘ (#465). */
export function isApplePlatform(userAgent: string): boolean {
  return /Macintosh|iPhone|iPad|iPod/.test(userAgent)
}

export type Platform = 'ios' | 'android' | 'computer'

/**
 * The device's platform (#676; the install hint on Home and push, #1089). iPhone and iPad by the user agent, an iPad that reports itself as a Mac by its
 * touch points; any other device whose primary pointer is coarse is Android's case (a phone is its pointer, the user agent is not consulted); the rest is a computer.
 */
export function platformOf(device: { userAgent: string, maxTouchPoints: number, coarsePointer: boolean }): Platform {
  if (/iPhone|iPad/.test(device.userAgent) || (device.userAgent.includes('Macintosh') && device.maxTouchPoints > 1)) return 'ios'
  return device.coarsePointer ? 'android' : 'computer'
}

/** Safari's own flag for a page opened from the Home screen; not in the DOM typings. */
type StandaloneNavigator = Navigator & { standalone?: boolean }

/** This browser's platform and whether the page runs as the installed app. Browser only: call it after mount, so the server render never depends on it. */
export function readDevice(): { platform: Platform, installed: boolean } {
  const query = (text: string) => typeof window.matchMedia === 'function' && window.matchMedia(text).matches
  return {
    platform: platformOf({ userAgent: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints, coarsePointer: query('(pointer: coarse)') }),
    installed: query('(display-mode: standalone)') || (navigator as StandaloneNavigator).standalone === true,
  }
}
