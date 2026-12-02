import type { SessionSummary } from '../types'
import { duration } from '../formatting'

interface Props {
  sessions: SessionSummary[]
  busy: boolean
  onExport: (id: string) => void
  onDelete: (id: string) => void
}

export function SessionList({ sessions, busy, onExport, onDelete }: Props) {
  return (
    <section aria-labelledby="survey-sessions">
      <h2 id="survey-sessions">Mentett felmérések</h2>
      {sessions.length === 0 && <p>Még nincs mentett felmérés ezen a telefonon.</p>}
      <ul className="survey-sessions">
        {sessions.map(session => (
          <li key={session.header.id}>
            <p><time dateTime={session.header.startTime}>{new Date(session.header.startTime).toLocaleString('hu-HU')}</time></p>
            <p>{duration(session.durationMs)} · {(session.bytes / 1024).toLocaleString('hu-HU', { maximumFractionDigits: 1 })} kB (kb.)
              {session.status === 'interrupted' && <strong> · megszakadt</strong>}
              {session.status === 'recording' && <strong> · folyamatban</strong>}
            </p>
            <div className="survey-actions">
              <button type="button" disabled={busy || session.status === 'recording'} onClick={() => onExport(session.header.id)}>Exportálás</button>
              <button type="button" disabled={busy || session.status === 'recording'} onClick={() => onDelete(session.header.id)}>Törlés</button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
