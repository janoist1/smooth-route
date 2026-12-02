import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IndexedSurveyStorage } from './storage'
import { memoryIndexedDB } from './testing/fakeIndexedDB'
import { makeSession } from './testing/fixtures'

let fake: ReturnType<typeof memoryIndexedDB>
beforeEach(() => {
  fake = memoryIndexedDB()
  vi.stubGlobal('indexedDB', fake.factory)
  vi.stubGlobal('IDBKeyRange', fake.keyRange)
})
afterEach(() => vi.unstubAllGlobals())

describe('raw IndexedDB survey storage', () => {
  it('persists ordered chunks and unfinished metadata across adapter reloads, then deletes only that trip', async () => {
    const storage = new IndexedSurveyStorage()
    await storage.save(makeSession())
    await storage.save(makeSession(), { gps: [], motion: [], events: [{ t: 20, type: 'gap', reason: 'hidden' }] }, 1)
    await storage.save(makeSession(), { gps: [[0, 47, 19, 5, null, null, null]], motion: [], events: [] }, 0)
    await storage.save(makeSession('other'))
    const reload = new IndexedSurveyStorage()
    expect(await reload.list()).toHaveLength(2)
    const { session, chunks } = await reload.read('trip')
    expect(session.status).toBe('recording')
    expect(chunks[0].gps).toHaveLength(1)
    expect(chunks[1].events[0].reason).toBe('hidden')
    await reload.remove('trip')
    expect((await reload.list()).map(s => s.header.id)).toEqual(['other'])
    expect(fake.stores.get('chunks')?.size).toBe(0)
    await expect(reload.read('trip')).rejects.toThrow('nem található')
  })

  it('aborts the checkpoint and its chunk atomically on storage failure', async () => {
    const storage = new IndexedSurveyStorage()
    await storage.save(makeSession())
    fake.failNextTransaction()
    await expect(storage.save({ ...makeSession(), bytes: 900 }, { gps: [], motion: [], events: [] }, 0)).rejects.toThrow()
    expect((await storage.read('trip')).session.bytes).toBe(100)
    expect((await storage.read('trip')).chunks).toHaveLength(0)
  })
})
