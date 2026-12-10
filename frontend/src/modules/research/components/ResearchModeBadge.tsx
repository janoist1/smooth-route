import React from 'react'
import { FlaskConical } from 'lucide-react'
import { clearResearchCode, getResearchCode } from '../storage'
import './research.css'

/**
 * Small "Kutatási mód" pill while a research-access code is stored, with a way
 * out. Leaving clears the code and reloads, so no Közút-based data stays on
 * screen or in memory.
 */
const ResearchModeBadge: React.FC<{ onLeave?: () => void }> = ({ onLeave }) => {
  if (!getResearchCode()) return null
  const leave = () => {
    clearResearchCode()
    if (onLeave) onLeave()
    else window.location.reload()
  }
  return (
    <div className="research-badge" role="status" aria-label="Kutatási mód aktív">
      <FlaskConical size={14} aria-hidden="true" />
      <span>Kutatási mód</span>
      <button type="button" className="research-badge__leave" onClick={leave}>
        Kilépés
      </button>
    </div>
  )
}

export default ResearchModeBadge
