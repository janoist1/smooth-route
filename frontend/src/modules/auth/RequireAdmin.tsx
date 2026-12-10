import React, { useEffect } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useViewer } from './viewerContext'
import { authEnabled } from './config'
import { isAdminAreaPath, setInAdminArea } from './clerkGate'
import { UserMenu } from './UserMenu'
import './auth.css'

/** Route guard for admin-only pages. UX only — the backend enforces the same
 * rule on every query/mutation these pages fire. In the admin area (/admin…)
 * a visitor who is not an admin gets the sign-in prompt instead of a redirect:
 * the only place the site shows a login UI. */
export const RequireAdmin: React.FC<{ children: React.ReactElement }> = ({ children }) => {
  const { viewer, isAdmin, loading } = useViewer()
  const { pathname } = useLocation()
  const adminArea = isAdminAreaPath(pathname)

  useEffect(() => {
    if (!adminArea) return
    setInAdminArea(true)
    return () => setInAdminArea(false)
  }, [adminArea])

  if (loading) return null
  if (isAdmin) return children
  if (!adminArea || !authEnabled) return <Navigate to="/" replace />
  return (
    <main className="admin-signin" aria-labelledby="admin-signin-title">
      <h1 id="admin-signin-title">Admin belépés</h1>
      <p>
        {viewer
          ? 'Ez a fiók nem admin. Jelentkezz ki, és lépj be az admin fiókkal.'
          : 'Ez az oldal csak adminoknak érhető el. Jelentkezz be az admin fiókoddal.'}
      </p>
      <UserMenu />
    </main>
  )
}
