import { ApolloClient, InMemoryCache, HttpLink, ApolloLink } from '@apollo/client'
import { SetContextLink } from '@apollo/client/link/context'
import { getAuthToken } from '../auth/tokenBridge'
import { researchHeaders } from '../research/storage'

// Attaches the Clerk session token when one is available; anonymous otherwise.
// A stored research-access code (modules/research) rides along as a header.
export const authLink = new SetContextLink(async prevContext => {
  const token = await getAuthToken()
  const research = researchHeaders()
  if (!token && Object.keys(research).length === 0) return prevContext
  return {
    ...prevContext,
    headers: {
      ...prevContext.headers,
      ...research,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
  }
})

// Apollo Client 4 only accepts a non-default errorPolicy in defaultOptions once
// it is declared here (type-level opt-in, keeps call sites' result types right).
// Apollo's documented augmentation pattern requires namespaces here.
/* eslint-disable @typescript-eslint/no-namespace */
declare module '@apollo/client' {
  export namespace ApolloClient {
    export namespace DeclareDefaultOptions {
      interface WatchQuery {
        errorPolicy: 'ignore'
      }
      interface Query {
        errorPolicy: 'all'
      }
    }
  }
}
/* eslint-enable @typescript-eslint/no-namespace */

// Dev: empty → relative "/graphql" (Vite proxy to :8000). Prod: the read-API
// origin, e.g. https://api.simaut.hu (frontend and API are separate deploys).
const API_URL = import.meta.env.VITE_API_URL ?? ''

export const client = new ApolloClient({
  link: ApolloLink.from([authLink, new HttpLink({ uri: `${API_URL}/graphql` })]),
  cache: new InMemoryCache(),
  defaultOptions: {
    watchQuery: {
      fetchPolicy: 'no-cache',
      errorPolicy: 'ignore',
    },
    query: {
      fetchPolicy: 'no-cache',
      errorPolicy: 'all',
    },
  },
})
