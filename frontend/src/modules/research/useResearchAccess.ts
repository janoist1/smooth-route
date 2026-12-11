import { useQuery } from '@apollo/client/react'
import { gql } from '../graphql'
import type { ResearchAccessStatus } from './badgeView'

// This request's research access (code / admin / public). Re-run with the
// other active queries when the sign-in state changes (ClerkIsland).
const RESEARCH_ACCESS = gql(`
  query ResearchAccess {
    researchAccess {
      active
      source
      codeRejected
    }
  }
`)

/** undefined until the API answers (or when it cannot: older backend, error). */
export function useResearchAccess(): ResearchAccessStatus | undefined {
  const { data } = useQuery(RESEARCH_ACCESS, { fetchPolicy: 'cache-and-network', errorPolicy: 'all' })
  return data?.researchAccess ?? undefined
}
