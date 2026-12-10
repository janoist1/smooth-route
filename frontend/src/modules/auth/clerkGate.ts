// When the Clerk island loads. Anonymous visitors never download Clerk and
// never see a sign-in button: it loads only in the admin area (/admin…) or
// when a Clerk session cookie says this browser is signed in. Once loaded it
// stays (a signed-in admin keeps the user button on the map too).
import { useSyncExternalStore } from 'react'
import { authEnabled } from './config'
import { expectSession, hasClerkSessionCookie, setAuthSettled, startAuthFallback } from './tokenBridge'

type Listener = () => void

export const ADMIN_AREA_PREFIX = '/admin'

export const isAdminAreaPath = (pathname: string): boolean =>
  pathname === ADMIN_AREA_PREFIX || pathname.startsWith(`${ADMIN_AREA_PREFIX}/`)

let wanted = false
let inAdminArea = false
const listeners = new Set<Listener>()
const emit = () => listeners.forEach(listener => listener())

const subscribe = (listener: Listener) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Ask for the Clerk island. Until it knows the sign-in state the viewer is
 * "loading"; a likely-signed-in visitor's early requests wait for the token. */
export const requestClerk = (sessionLikely = false): void => {
  if (!authEnabled || wanted) return
  wanted = true
  setAuthSettled(false)
  expectSession(sessionLikely)
  // If Clerk never loads (blocked CDN, offline), stop waiting: anonymous.
  startAuthFallback()
  emit()
}

/** RequireAdmin reports whether an admin-area page is on screen. */
export const setInAdminArea = (value: boolean): void => {
  if (value) requestClerk()
  if (inAdminArea === value) return
  inAdminArea = value
  emit()
}

export const useClerkWanted = (): boolean => useSyncExternalStore(subscribe, () => wanted, () => false)
export const useInAdminArea = (): boolean => useSyncExternalStore(subscribe, () => inAdminArea, () => false)

/** App start: decide from the cookie and the first URL. */
export const initClerkGate = (cookie: string, pathname: string): void => {
  const session = hasClerkSessionCookie(cookie)
  if (session || isAdminAreaPath(pathname)) requestClerk(session)
}

/** Tests only. */
export const resetClerkGate = (): void => {
  wanted = false
  inAdminArea = false
  emit()
}
