import { useSyncExternalStore } from 'react'
// Phone-width breakpoint shared by the map panels. Must match the
// `@media (max-width: 600px)` block in components/roadCards.css.
export const NARROW_SCREEN_MAX_PX = 600

const matches = (query: string): boolean =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia(query).matches

/** True on a phone-width viewport (false where matchMedia is unavailable). */
export const isNarrowScreen = (): boolean => matches(`(max-width: ${NARROW_SCREEN_MAX_PX}px)`)

/** Live phone-width flag: re-renders when the viewport crosses the breakpoint. */
const subscribe = (onChange: () => void) => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {}
  const query = window.matchMedia(`(max-width: ${NARROW_SCREEN_MAX_PX}px)`)
  query.addEventListener?.('change', onChange)
  return () => query.removeEventListener?.('change', onChange)
}
export const useNarrowScreen = (): boolean => useSyncExternalStore(subscribe, isNarrowScreen, () => false)
