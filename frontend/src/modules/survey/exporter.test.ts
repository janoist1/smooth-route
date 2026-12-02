/// <reference types="node" />
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer'
import { CompressionStream as NativeCompressionStream } from 'node:stream/web'
import { gunzipSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SurveyExporter } from './exporter'
import { IndexedSurveyStorage } from './storage'
import { memoryIndexedDB } from './testing/fakeIndexedDB'
import { makeSession } from './testing/fixtures'

let storage: IndexedSurveyStorage
let exporter: SurveyExporter
const createUrl = vi.fn<(file: Blob) => string>(() => 'blob:survey')
const revokeUrl = vi.fn()
const share = vi.fn(async () => {})
const canShare = vi.fn(() => true)
beforeEach(async () => {
  const fake = memoryIndexedDB()
  vi.stubGlobal('indexedDB', fake.factory)
  vi.stubGlobal('IDBKeyRange', fake.keyRange)
  vi.stubGlobal('CompressionStream', undefined)
  vi.stubGlobal('Blob', NodeBlob)
  vi.stubGlobal('File', NodeFile)
  vi.stubGlobal('URL', { createObjectURL: createUrl, revokeObjectURL: revokeUrl })
  vi.stubGlobal('navigator', { canShare, share })
  vi.clearAllMocks()
  storage = new IndexedSurveyStorage()
  exporter = new SurveyExporter(storage)
  await storage.save({ ...makeSession(), status: 'interrupted' }, { gps: [[100, 47, 19, 5, null, null, null]], motion: [], events: [] })
})
afterEach(() => { exporter.dispose(); vi.unstubAllGlobals() })

describe('phone survey file export', () => {
  it('prepares a complete JSON file and invokes file sharing only on a separate call', async () => {
    const result = await exporter.prepare('trip')
    expect(result).toEqual({ url: 'blob:survey', filename: 'simaut-survey-2026-12-02T09-00-00-000Z.json', shareable: true })
    expect(share).not.toHaveBeenCalled()
    await exporter.share()
    const file = (share.mock.calls[0] as unknown as [ShareData])[0].files![0]
    expect(canShare).toHaveBeenCalledWith({ files: [file] })
    expect(JSON.parse(await file.text())).toMatchObject({ format: 'simaut-phone-survey', version: 1, header: { status: 'interrupted' }, gps: { rows: [[100, 47, 19, 5, null, null, null]] } })
    exporter.dispose()
    expect(revokeUrl).toHaveBeenCalledWith('blob:survey')
  })

  it('gzip-compresses when available and offers download without file sharing', async () => {
    vi.stubGlobal('CompressionStream', NativeCompressionStream)
    canShare.mockReturnValueOnce(false)
    const result = await exporter.prepare('trip')
    expect(result.filename).toMatch(/\.json\.gz$/)
    expect(result.shareable).toBe(false)
    const file = createUrl.mock.calls[0][0] as unknown as File
    expect(file.type).toBe('application/gzip')
    expect(JSON.parse(gunzipSync(new Uint8Array(await file.arrayBuffer())).toString()).format).toBe('simaut-phone-survey')
  })

  it('does not retain an export that finishes after the page is left', async () => {
    const read = storage.read.bind(storage)
    let finish!: () => void
    vi.spyOn(storage, 'read').mockImplementationOnce(async id => {
      await new Promise<void>(resolve => { finish = resolve })
      return read(id)
    })
    const prepared = exporter.prepare('trip')
    exporter.dispose()
    finish()
    await expect(prepared).rejects.toMatchObject({ name: 'AbortError' })
    expect(createUrl).not.toHaveBeenCalled()
  })
})
