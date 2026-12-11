// Which research badge to show, from the API's researchAccess answer.

export type ResearchAccessStatus = {
  active: boolean
  source?: string | null
  codeRejected: boolean
}

type View = 'none' | 'code' | 'admin' | 'rejected'

/** What to show. Without an answer from the API (loading, error, an older
 * backend) a stored code keeps the plain badge, as before. */
export function badgeView(status: ResearchAccessStatus | null | undefined, hasCode: boolean): View {
  if (!status) return hasCode ? 'code' : 'none'
  if (status.source === 'code') return 'code'
  if (status.source === 'admin') return 'admin'
  if (status.codeRejected) return 'rejected'
  return 'none'
}
