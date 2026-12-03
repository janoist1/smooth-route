import { rqiLevel, rqiValue } from 'modules/ui'
import { useSuspectSegments } from '../hooks'
import type { SuspectSegmentList } from '../types'
import './suspectSegments.css'

const AREAS = [
  { area: 'BUDAPEST', title: 'Budapest' },
  { area: 'OTHER', title: 'Budapesten kívül' },
] as const

const groupByRoad = (items: SuspectSegmentList['items']) => {
  const groups = new Map<string, SuspectSegmentList['items']>()
  for (const item of items) {
    const name = item.roadName.trim() || 'Névtelen út'
    const group = groups.get(name) ?? []
    group.push(item)
    groups.set(name, group)
  }
  return [...groups]
}

export const SuspectSegmentsView = ({ labelHref }: { labelHref: (id: string) => string }) => {
  const { data, loading, error, retry } = useSuspectSegments()
  const fairLabel = rqiLevel(rqiValue('fair'))?.label_hu
  return (
    <main className="suspects-page">
      <div className="suspects-content">
        <h1>Gyanús szakaszok</h1>
        <p>
          Ezeket a főutakat a modell {fairLabel}nek vagy rosszabbnak becsüli, és még senki nem
          ellenőrizte őket. Budapesten a modell hajlamos alábecsülni az utakat, ezért ott segítenek
          a legtöbbet a címkék. Egy szakasz körülbelül 4 kép; a címke azonnal frissíti a térképet.
        </p>
        {loading && <p role="status">Szakaszok betöltése…</p>}
        {error && <div role="alert"><p>{error}</p><button onClick={() => retry()}>Újrapróbálás</button></div>}
        {data && AREAS.map(({ area, title }) => {
          const items = data.items.filter(s => s.area === area)
          const total = data.totals.find(t => t.area === area)
          const count = total?.count ?? 0
          const frames = total?.estimatedFrames ?? 0
          return (
            <section key={area} aria-label={title}>
              <h2>{title}</h2>
              <p>{count} szakasz · kb. {frames} kép · ~{Math.round(frames * 7 / 60)} perc</p>
              {count === 0 && <p>Nincs több gyanús szakasz.</p>}
              {items.length < count && <p>A listában az első {items.length} szakasz látható ebből a térségből.</p>}
              {groupByRoad(items).map(([name, segments]) => (
                <div className="suspects-road" key={name}>
                  <h3>{name} <small>({segments.length})</small></h3>
                  <ul>
                    {segments.map(s => (
                      <li key={s.id}>
                        <span>
                          {Math.round(s.lengthM)} m · modell: {rqiLevel(s.rqi)?.label_hu ?? 'Nincs adat'}
                          {s.score != null && ` (${s.score.toFixed(2).replace('.', ',')})`}
                        </span>
                        <a href={labelHref(s.id)} aria-label={`Címkézés: ${name}, ${s.id}`}>Címkézés</a>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </section>
          )
        })}
      </div>
    </main>
  )
}
