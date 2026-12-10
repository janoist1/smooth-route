import React, { Suspense, lazy } from 'react'
import { authEnabled } from './config'
import { cancelAuthFallback, expectSession, setAuthSettled } from './tokenBridge'
import { initClerkGate, useClerkWanted } from './clerkGate'

// Clerk (~90 kB) is not in the first download: the island loads in its own
// chunk right after the app starts, beside the app rather than around it.
// A failed chunk fetch (offline, blocker, stale deploy) must not blank the app:
// fall back to an empty island and settle as anonymous.
const ClerkIsland = lazy(() =>
  import('./ClerkIsland').catch(() => {
    cancelAuthFallback()
    expectSession(false)
    setAuthSettled(true)
    const Empty: React.FC = () => null
    return { default: Empty }
  }),
)

if (authEnabled && typeof document !== 'undefined') {
  // Clerk only for the admin area or a signed-in browser (clerkGate.ts).
  initClerkGate(document.cookie, window.location.pathname)
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const wanted = useClerkWanted()
  return (
    <>
      {children}
      {authEnabled && wanted && (
        <Suspense fallback={null}>
          <ClerkIsland />
        </Suspense>
      )}
    </>
  )
}
