import React, { useSyncExternalStore } from 'react'
import { gql } from '../graphql'
import { useQuery } from '@apollo/client/react'
import { ViewerContext } from './viewerContext'
import { isAuthSettled, subscribeAuthSettled } from './tokenBridge'

// Role comes from our users table (via the me query), not from Clerk:
// admins are promoted in the DB, so the token alone never grants admin UI.
const VIEWER_QUERY = gql(`
  query Viewer {
    me {
      clerkId
      email
      role
    }
  }
`)

// Query the optional capability separately so older backends can still sign
// in admins even if their schema predates the measurement layer.
const KOZUT_ACCESS = gql(`
  query ViewerKozutAccess {
    me {
      canViewKozut
    }
  }
`)

export const ViewerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { data, loading } = useQuery(VIEWER_QUERY, {
    fetchPolicy: 'no-cache',
    errorPolicy: 'all',
  })
  // Not settled = the lazily loaded Clerk island does not know the sign-in
  // state yet; RequireAdmin must not decide on an anonymous answer.
  const settled = useSyncExternalStore(subscribeAuthSettled, isAuthSettled, isAuthSettled)
  const identity = data?.me
  const isAdmin = identity?.role === 'admin'
  const { data: access } = useQuery(KOZUT_ACCESS, {
    skip: !settled || loading || !isAdmin,
    fetchPolicy: 'no-cache',
    errorPolicy: 'all',
  })
  const viewer = identity ? {
    ...identity,
    email: identity.email ?? null,
    canViewKozut: settled && !loading && isAdmin && access?.me?.canViewKozut === true,
  } : null
  return (
    <ViewerContext.Provider value={{ viewer, isAdmin, loading: loading || !settled }}>
      {children}
    </ViewerContext.Provider>
  )
}
