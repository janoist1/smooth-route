import type { SessionSummary, SurveyChunk } from './types'

export interface SurveyStorage {
  save(session: SessionSummary, chunk?: SurveyChunk, index?: number): Promise<void>
  list(): Promise<SessionSummary[]>
  read(id: string): Promise<{ session: SessionSummary; chunks: SurveyChunk[] }>
  remove(id: string): Promise<void>
}

/** Session checkpoints and chunks commit in one transaction. No trip-sized writes. */
export class IndexedSurveyStorage implements SurveyStorage {
  private database?: Promise<IDBDatabase>

  private open(): Promise<IDBDatabase> {
    if (!this.database) {
      this.database = new Promise((resolve, reject) => {
        const request = indexedDB.open('simaut-phone-survey', 1)
        let blocked = false
        request.onupgradeneeded = () => {
          request.result.createObjectStore('sessions', { keyPath: 'header.id' })
          request.result.createObjectStore('chunks', { keyPath: ['sessionId', 'index'] })
        }
        request.onsuccess = () => {
          if (blocked) { request.result.close(); return }
          request.result.onversionchange = () => { request.result.close(); this.database = undefined }
          resolve(request.result)
        }
        request.onerror = () => { this.database = undefined; reject(request.error) }
        request.onblocked = () => { blocked = true; this.database = undefined; reject(new Error('Zárd be az Útfelmérés többi megnyitott lapját.')) }
      })
    }
    return this.database
  }

  async save(session: SessionSummary, chunk?: SurveyChunk, index = 0): Promise<void> {
    const db = await this.open()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['sessions', 'chunks'], 'readwrite')
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
      tx.onerror = () => reject(tx.error)
      tx.objectStore('sessions').put(session)
      if (chunk) tx.objectStore('chunks').put({ sessionId: session.header.id, index, ...chunk })
    })
  }

  async list(): Promise<SessionSummary[]> {
    const db = await this.open()
    return new Promise((resolve, reject) => {
      const tx = db.transaction('sessions', 'readonly')
      const request = tx.objectStore('sessions').getAll()
      tx.oncomplete = () => resolve((request.result as SessionSummary[]).sort((a, b) => b.header.startEpochMs - a.header.startEpochMs))
      tx.onabort = () => reject(tx.error)
      tx.onerror = () => reject(tx.error)
    })
  }

  async read(id: string): Promise<{ session: SessionSummary; chunks: SurveyChunk[] }> {
    const db = await this.open()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['sessions', 'chunks'], 'readonly')
      const session = tx.objectStore('sessions').get(id)
      const chunks = tx.objectStore('chunks').getAll(IDBKeyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER]))
      tx.oncomplete = () => {
        if (!session.result) { reject(new Error('A felmérés már nem található ezen a telefonon.')); return }
        resolve({ session: session.result as SessionSummary, chunks: chunks.result as SurveyChunk[] })
      }
      tx.onabort = () => reject(tx.error)
      tx.onerror = () => reject(tx.error)
    })
  }

  async remove(id: string): Promise<void> {
    const db = await this.open()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['sessions', 'chunks'], 'readwrite')
      tx.objectStore('sessions').delete(id)
      tx.objectStore('chunks').delete(IDBKeyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER]))
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
      tx.onerror = () => reject(tx.error)
    })
  }
}

export const surveyStorage = new IndexedSurveyStorage()
