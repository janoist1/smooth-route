import React, { useEffect, useState } from 'react'
import { useQuery } from '@apollo/client/react'
import { FlaskConical } from 'lucide-react'
import { gql } from '../../graphql'
import { clearResearchCode, getResearchCode } from '../storage'
import { badgeView, type ResearchAccessStatus } from '../badgeView'
import './research.css'

const RESEARCH_ACCESS = gql(`
  query ResearchAccess {
    researchAccess {
      active
      source
      codeRejected
    }
  }
`)

/**
 * "Kutatási mód" pill. A participant's badge has "Kilépés", which clears the
 * code and reloads, so no Közút-based data stays on screen or in memory. A
 * signed-in admin gets the data without a code ("admin" badge). A code the API
 * rejects (unknown / revoked) is dropped, and the badge says so instead of
 * claiming research mode.
 */
export const ResearchModeBadgeView: React.FC<{
  status?: ResearchAccessStatus | null
  onLeave?: () => void
}> = ({ status, onLeave }) => {
  const [dismissed, setDismissed] = useState(false)
  const view = badgeView(status, Boolean(getResearchCode()))
  const rejected = Boolean(status?.codeRejected)

  useEffect(() => {
    if (rejected) clearResearchCode()
  }, [rejected])

  if (view === 'none' || dismissed) return null
  if (view === 'rejected') {
    return (
      <div className="research-badge research-badge--warn" role="status" aria-label="A kutatási kód érvénytelen">
        <FlaskConical size={14} aria-hidden="true" />
        <span>A kutatási kód már nem érvényes</span>
        <button type="button" className="research-badge__leave" onClick={() => setDismissed(true)}>
          Bezárás
        </button>
      </div>
    )
  }
  const leave = () => {
    clearResearchCode()
    if (onLeave) onLeave()
    else window.location.reload()
  }
  return (
    <div className="research-badge" role="status" aria-label="Kutatási mód aktív">
      <FlaskConical size={14} aria-hidden="true" />
      <span>{view === 'admin' ? 'Kutatási mód · admin' : 'Kutatási mód'}</span>
      {view === 'code' && (
        <button type="button" className="research-badge__leave" onClick={leave}>
          Kilépés
        </button>
      )}
    </div>
  )
}

const ResearchModeBadge: React.FC = () => {
  const { data } = useQuery(RESEARCH_ACCESS, { fetchPolicy: 'no-cache', errorPolicy: 'all' })
  return <ResearchModeBadgeView status={data?.researchAccess} />
}

export default ResearchModeBadge
