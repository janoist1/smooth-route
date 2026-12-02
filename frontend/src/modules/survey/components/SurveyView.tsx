import { useState } from 'react'
import { useSurvey } from '../hooks'
import { LivePanel } from './LivePanel'
import { SessionList } from './SessionList'
import './survey.css'

export function SurveyView({ onBack }: { onBack: () => void }) {
  const survey = useSurvey()
  const [mount, setMount] = useState('')
  const [vehicle, setVehicle] = useState('')
  const [consent, setConsent] = useState(false)
  const active = ['starting', 'recording', 'stopping'].includes(survey.status)
  return (
    <main className="survey-page">
      <button type="button" onClick={onBack}>Vissza a térképhez</button>
      <h1>Útfelmérés</h1>
      <p>Az adatok ezen a telefonon maradnak, amíg nem exportálod őket. Nem készülnek képek.</p>
      {!active && <p>Indulás előtt rögzítsd a telefont stabil autós tartóba. Tartsd elöl ezt az oldalt, bekapcsolt képernyővel. A kezelést csak álló járműben végezd.</p>}
      {survey.error && <p role="alert" className="survey-error">{survey.error}</p>}
      {survey.warnings.length > 0 && <div role="status" className="survey-warning">{survey.warnings.map(warning => <p key={warning}>{warning}</p>)}</div>}
      {survey.stats.gaps > 0 && <p className="survey-warning">A felmérésben {survey.stats.gaps} adatszünet van. Ezeket a fájlban is megjelöltük.</p>}
      {!active && (
        <form onSubmit={event => { event.preventDefault() }}>
          <label>Tartó és elhelyezés (nem kötelező)
            <input maxLength={200} value={mount} onChange={event => setMount(event.target.value)} placeholder="Például: szélvédő, álló helyzet" />
          </label>
          <label>Jármű (nem kötelező)
            <input maxLength={200} value={vehicle} onChange={event => setVehicle(event.target.value)} placeholder="Például: típus, évjárat" />
          </label>
          <label className="survey-consent"><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} />
            Hozzájárulok a helyzetem és a mozgásadatok telefonon történő rögzítéséhez. Tudom, hogy az exportált fájl a teljes útvonalamat tartalmazza.
          </label>
          <button type="button" className="survey-primary" disabled={!consent || survey.loading} onClick={() => survey.start({ mount, vehicle })}>Rögzítés indítása</button>
        </form>
      )}
      <p role="status">{survey.status === 'starting' ? 'Engedélyek és helyi mentés előkészítése…' : survey.status === 'recording' ? 'Rögzítés folyamatban' : survey.status === 'stopping' ? 'Mentés folyamatban…' : 'A rögzítés leállítva'}</p>
      <LivePanel stats={survey.stats} />
      {active && <button type="button" className="survey-stop" disabled={survey.status === 'stopping'} onClick={survey.stop}>{survey.status === 'stopping' ? 'Mentés…' : 'Rögzítés leállítása'}</button>}
      {survey.loading && <p role="status">Mentett felmérések betöltése…</p>}
      {survey.busyId && <p role="status">Fájl előkészítése…</p>}
      {survey.download && <aside className="survey-export" aria-label="Előkészített export">
        <p>A fájl elkészült. Megosztáskor a teljes útvonal elhagyhatja a telefont.</p>
        <div className="survey-actions">
          {survey.download.shareable && <button type="button" onClick={survey.share}>Megosztás</button>}
          <a href={survey.download.url} download={survey.download.filename}>Fájl letöltése</a>
        </div>
      </aside>}
      <SessionList sessions={survey.sessions} busy={survey.busyId != null || active} onExport={survey.exportSession} onDelete={survey.deleteSession} />
      <p>A böngésző adatainak törlése a felméréseket is törli. Exportáld a megőrzendő utakat. Az export még nem vágja le az út elejét és végét.</p>
    </main>
  )
}
