// Personal research-access code (Magyar Közút data for invited participants).
// A participant opens `/?kutatas=<code>` once: the code moves to localStorage,
// leaves the address bar (and history), and rides on every API call as the
// X-Research-Access header. Storage can be missing or throw (private mode,
// blocked site data): then the page simply behaves like the public site.

export const RESEARCH_PARAM = 'kutatas'
export const RESEARCH_STORAGE_KEY = 'research.accessCode.v1'
export const RESEARCH_HEADER = 'x-research-access'
// Mirrors backend services/research_access.plausible_code.
const CODE_RE = /^[A-Za-z0-9_-]{22,128}$/

export function getResearchCode(): string | null {
  try {
    const code = window.localStorage.getItem(RESEARCH_STORAGE_KEY)
    return code && CODE_RE.test(code) ? code : null
  } catch {
    return null
  }
}

export function clearResearchCode(): void {
  try {
    window.localStorage.removeItem(RESEARCH_STORAGE_KEY)
  } catch {
    // nothing stored, nothing to clear
  }
}

/**
 * Take `?kutatas=<code>` from the URL: store a well-formed code and always
 * strip the parameter (history.replaceState, other params and hash kept).
 * Returns true when a code was stored.
 */
export function captureResearchCodeFromUrl(
  location: Pick<Location, 'href'> = window.location,
  history: Pick<History, 'replaceState' | 'state'> = window.history,
): boolean {
  const url = new URL(location.href)
  if (!url.searchParams.has(RESEARCH_PARAM)) return false
  const code = (url.searchParams.get(RESEARCH_PARAM) ?? '').trim()
  url.searchParams.delete(RESEARCH_PARAM)
  history.replaceState(history.state, '', `${url.pathname}${url.search}${url.hash}`)
  if (!CODE_RE.test(code)) return false
  try {
    window.localStorage.setItem(RESEARCH_STORAGE_KEY, code)
    return true
  } catch {
    return false
  }
}

/** Headers for an API call: the code when one is stored. */
export function researchHeaders(): Record<string, string> {
  const code = getResearchCode()
  return code ? { [RESEARCH_HEADER]: code } : {}
}
