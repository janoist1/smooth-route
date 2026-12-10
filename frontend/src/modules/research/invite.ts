import { RESEARCH_PARAM } from './storage'

/** The invite link for a freshly issued code: `<origin>/#kutatas=<code>`.
 * A fragment never reaches a server, so the code stays out of request logs. */
export function inviteLink(code: string, origin: string = window.location.origin): string {
  return `${origin.replace(/\/+$/, '')}/#${RESEARCH_PARAM}=${encodeURIComponent(code)}`
}

/** Copy text; false when the clipboard is unavailable (the field stays
 * selectable for a manual copy). */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}
