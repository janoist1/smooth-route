import { streetViewEmbedUrl } from './segments/geometry'
import type { PathMidpoint } from './segments/geometry'

export const CAPTURE_PREVIEW_TITLE = 'Utcaképfelvétel előnézete'
export const CAPTURE_LINK_LABEL = 'Felvétel megnyitása'

const STREET_VIEW_TITLE = 'Street View előnézet'
export const STREET_VIEW_FLIP_LABEL = 'Másik irány'
export const STREET_VIEW_LINK_LABEL = 'Megnyitás Street View-ban'

export function getStreetViewEmbedKey(): string | undefined {
  const key: unknown = import.meta.env.VITE_GOOGLE_MAPS_EMBED_KEY
  return typeof key === 'string' ? key.trim() || undefined : undefined
}

export function createStreetViewPreview(key: string, { lat, lng, heading }: PathMidpoint): HTMLElement {
  const preview = document.createElement('div')
  preview.className = 'street-view-preview'

  const iframe = document.createElement('iframe')
  iframe.setAttribute('title', STREET_VIEW_TITLE)
  iframe.setAttribute('loading', 'lazy')
  iframe.setAttribute('allowfullscreen', '')
  iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin')
  iframe.setAttribute('src', streetViewEmbedUrl(key, lat, lng, heading))

  const flip = document.createElement('button')
  flip.type = 'button'
  flip.className = 'sr-btn'
  flip.textContent = STREET_VIEW_FLIP_LABEL
  let reversed = false
  flip.addEventListener('click', () => {
    reversed = !reversed
    iframe.setAttribute('src', streetViewEmbedUrl(key, lat, lng, heading + (reversed ? 180 : 0)))
  })

  preview.append(iframe, flip)
  return preview
}
