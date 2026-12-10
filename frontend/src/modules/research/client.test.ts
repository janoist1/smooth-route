import { afterEach, describe, expect, it } from 'vitest'
import { ApolloLink, Observable, gql } from '@apollo/client'
import { authLink, client } from '../graphql/client'
import { RESEARCH_STORAGE_KEY } from './storage'

const CODE = 'Q'.repeat(32)

async function headersSent(): Promise<Record<string, string>> {
  let headers: Record<string, string> = {}
  const capture = new ApolloLink(operation => {
    headers = operation.getContext().headers ?? {}
    return new Observable(observer => { observer.next({ data: {} }); observer.complete() })
  })
  const link = ApolloLink.from([authLink, capture])
  await new Promise<void>((resolve, reject) => {
    ApolloLink.execute(link, { query: gql`{ me { role } }` }, { client }).subscribe({
      complete: resolve, error: reject,
    })
  })
  return headers
}

afterEach(() => window.localStorage.clear())

describe('GraphQL transport', () => {
  it('sends the research code as a header only when one is stored', async () => {
    expect(await headersSent()).not.toHaveProperty('x-research-access')
    window.localStorage.setItem(RESEARCH_STORAGE_KEY, CODE)
    expect(await headersSent()).toMatchObject({ 'x-research-access': CODE })
  })
})
