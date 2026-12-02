import { encodeSession } from './encoding'
import { surveyStorage, type SurveyStorage } from './storage'
import type { SurveyState } from './types'

/** Preparing a file is asynchronous; sharing it is a separate, fresh user tap. */
export class SurveyExporter {
  private file?: File
  private url?: string
  private generation = 0

  private readonly storage: SurveyStorage
  constructor(storage: SurveyStorage = surveyStorage) { this.storage = storage }

  prepare = async (id: string): Promise<NonNullable<SurveyState['download']>> => {
    const generation = ++this.generation
    const { session, chunks } = await this.storage.read(id)
    let blob = new Blob([JSON.stringify(encodeSession(session, chunks))], { type: 'application/json' })
    let suffix = '.json'
    if (typeof CompressionStream !== 'undefined') {
      blob = await new Response(blob.stream().pipeThrough(new CompressionStream('gzip'))).blob()
      suffix += '.gz'
    }
    const filename = `simaut-survey-${session.header.startTime.replace(/[:.]/g, '-')}${suffix}`
    const file = new File([blob], filename, { type: suffix.endsWith('.gz') ? 'application/gzip' : 'application/json' })
    if (generation !== this.generation) throw new DOMException('Export cancelled', 'AbortError')
    this.dispose()
    this.file = file
    this.url = URL.createObjectURL(file)
    let shareable = false
    try { shareable = !!navigator.share && !!navigator.canShare?.({ files: [file] }) } catch { /* Download remains available. */ }
    return { url: this.url, filename, shareable }
  }

  share = async (): Promise<void> => {
    if (this.file) await navigator.share({ files: [this.file], title: 'Útfelmérés' })
  }

  dispose = () => {
    this.generation++
    if (this.url) URL.revokeObjectURL(this.url)
    this.url = undefined
    this.file = undefined
  }
}

export const surveyExporter = new SurveyExporter()
