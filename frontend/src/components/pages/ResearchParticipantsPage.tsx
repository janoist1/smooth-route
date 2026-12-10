import React, { useState } from 'react'
import { useMutation, useQuery } from '@apollo/client/react'
import { Copy, Check, FlaskConical } from 'lucide-react'
import { gql } from 'modules/graphql'
import { accessProblems, copyText, inviteLink } from 'modules/research'
import type { AccessDb } from 'modules/research'
import MainLayout from '../MainLayout'
import './researchParticipants.css'

// Invited research participants (Magyar Közút data). Each environment keeps
// its own list: this page manages the backend it talks to (locally the local
// DB, live Neon). The backend allows it to Clerk admins only.

const PARTICIPANTS = gql(`
  query ResearchParticipants {
    researchParticipants {
      id
      name
      createdAt
      lastSeenAt
      revokedAt
      active
    }
  }
`)

// Which database the site's code check reads ("web") vs the one this page
// writes ("admin"). A mismatch means issued codes are never found.
const HEALTH = gql(`
  query ResearchAccessHealth {
    researchAccessHealth {
      connection
      host
      database
      user
      branch
      activeCodes
      error
    }
  }
`)

const CREATE = gql(`
  mutation CreateResearchParticipant($name: String!) {
    createResearchParticipant(name: $name) {
      code
      participant {
        id
        name
      }
    }
  }
`)

const REVOKE = gql(`
  mutation RevokeResearchParticipant($id: Int!) {
    revokeResearchParticipant(id: $id) {
      id
      active
    }
  }
`)

// DateTime arrives as an ISO string (the generated type is `unknown`).
const fmt = (iso: unknown): string =>
  typeof iso === 'string' && iso
    ? new Date(iso).toLocaleString('hu-HU', { dateStyle: 'short', timeStyle: 'short' })
    : '—'

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : 'Ismeretlen hiba'

interface Invite {
  name: string
  link: string
}

const InviteBox: React.FC<{ invite: Invite; onClose: () => void }> = ({ invite, onClose }) => {
  const [copied, setCopied] = useState<boolean | null>(null)
  return (
    <section className="rp-invite" aria-label="Új meghívó link">
      <p className="rp-invite-title">
        Meghívó link <strong>{invite.name}</strong> részére — <strong>csak most látható</strong>,
        küldd el privát csatornán.
      </p>
      <div className="rp-invite-row">
        <input
          className="rp-input"
          readOnly
          value={invite.link}
          aria-label="Meghívó link"
          onFocus={e => e.currentTarget.select()}
        />
        <button
          type="button"
          className="rp-btn rp-btn-primary"
          onClick={async () => setCopied(await copyText(invite.link))}>
          {copied ? <Check size={16} /> : <Copy size={16} />}
          {copied ? 'Másolva' : 'Másolás'}
        </button>
      </div>
      {copied === false && (
        <p role="alert" className="rp-error">A vágólap nem érhető el: jelöld ki és másold kézzel.</p>
      )}
      <button type="button" className="rp-btn" onClick={onClose}>Kész, elküldtem</button>
    </section>
  )
}

const AccessHealth: React.FC<{ rows: readonly AccessDb[] }> = ({ rows }) => {
  const problems = accessProblems(rows)
  if (rows.length === 0) return null
  return (
    <section className={problems.length ? 'rp-health rp-health-bad' : 'rp-health'} aria-label="Kódellenőrzés">
      {problems.length === 0 ? (
        <p>Kódellenőrzés rendben: az oldal ugyanazt az adatbázist olvassa ({rows[0].activeCodes ?? 0} aktív kód).</p>
      ) : (
        <>
          <p role="alert"><strong>A kiadott kódok nem fognak működni.</strong></p>
          <ul>{problems.map(p => <li key={p}>{p}</li>)}</ul>
        </>
      )}
      <details>
        <summary>Kapcsolatok</summary>
        <ul>
          {rows.map(r => (
            <li key={r.connection}>
              <strong>{r.connection === 'web' ? 'Kódellenőrzés (web)' : 'Admin írás'}</strong>:{' '}
              {[r.host, r.database, r.user, r.branch && `branch ${r.branch}`].filter(Boolean).join(' · ') || '—'}
              {' · '}aktív kódok: {r.activeCodes ?? '—'}
              {r.error && <> · hiba: {r.error}</>}
            </li>
          ))}
        </ul>
      </details>
    </section>
  )
}

const ResearchParticipantsPage: React.FC = () => {
  const { data, loading, error, refetch: refetchList } = useQuery(PARTICIPANTS, { fetchPolicy: 'no-cache' })
  const { data: health, refetch: refetchHealth } = useQuery(HEALTH, { fetchPolicy: 'no-cache', errorPolicy: 'all' })
  const refetch = () => Promise.all([refetchList(), refetchHealth()])
  const [create, { loading: creating }] = useMutation(CREATE)
  const [revoke] = useMutation(REVOKE)
  const [name, setName] = useState('')
  const [invite, setInvite] = useState<Invite | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const onCreate = async (event: React.FormEvent) => {
    event.preventDefault()
    setActionError(null)
    try {
      const result = await create({ variables: { name } })
      const created = result.data?.createResearchParticipant
      if (created) {
        setInvite({ name: created.participant.name, link: inviteLink(created.code) })
        setName('')
        await refetch()
      }
    } catch (e) {
      setActionError(errorText(e))
    }
  }

  const onRevoke = async (id: number, who: string) => {
    if (!window.confirm(`Visszavonod ${who} hozzáférését? A link ezután nem működik.`)) return
    setActionError(null)
    try {
      await revoke({ variables: { id } })
      await refetch()
    } catch (e) {
      setActionError(errorText(e))
    }
  }

  const participants = data?.researchParticipants ?? []
  return (
    <MainLayout>
      <main className="rp-page">
        <div className="rp-inner">
          <h1><FlaskConical size={22} aria-hidden /> Kutatási résztvevők</h1>
          <p className="rp-lead">
            A meghívott résztvevők a saját linkjükkel látják a Magyar Közút mérési adatait.
            A kód csak létrehozáskor látható; elveszett link helyett vonj vissza és hozz létre újat.
            Forrás: Magyar Közút Nonprofit Zrt. (kutatási felhasználás).
          </p>

          <form className="rp-form" onSubmit={onCreate}>
            <label htmlFor="rp-name">Név</label>
            <input
              id="rp-name"
              className="rp-input"
              value={name}
              maxLength={120}
              placeholder="pl. Kovács Anna"
              onChange={e => setName(e.target.value)}
            />
            <button type="submit" className="rp-btn rp-btn-primary" disabled={creating || !name.trim()}>
              Meghívó létrehozása
            </button>
          </form>

          {invite && <InviteBox invite={invite} onClose={() => setInvite(null)} />}
          {actionError && <p role="alert" className="rp-error">{actionError}</p>}

          {loading && !data && <p role="status" className="rp-muted">Betöltés…</p>}
          {error && <p role="alert" className="rp-error">Hiba a lista betöltésekor: {error.message}</p>}
          {data && participants.length === 0 && <p className="rp-muted">Még nincs meghívott résztvevő.</p>}
          {participants.length > 0 && (
            <table className="rp-table">
              <thead>
                <tr>
                  <th scope="col">Név</th>
                  <th scope="col">Létrehozva</th>
                  <th scope="col">Utoljára használta</th>
                  <th scope="col">Állapot</th>
                  <th scope="col"><span className="rp-sr">Művelet</span></th>
                </tr>
              </thead>
              <tbody>
                {participants.map(p => (
                  <tr key={p.id} className={p.active ? undefined : 'rp-revoked'}>
                    <td>{p.name}</td>
                    <td>{fmt(p.createdAt)}</td>
                    <td>{fmt(p.lastSeenAt)}</td>
                    <td>{p.active ? 'Aktív' : `Visszavonva ${fmt(p.revokedAt)}`}</td>
                    <td>
                      {p.active && (
                        <button type="button" className="rp-btn rp-btn-danger" onClick={() => onRevoke(p.id, p.name)}>
                          Visszavonás
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <AccessHealth rows={health?.researchAccessHealth ?? []} />
          <p className="rp-muted rp-note">
            „Utoljára használta” csak a helyi backenden töltődik; az éles oldal csak olvasó
            adatbázis-kapcsolattal fut, ezért ott üres.
          </p>
        </div>
      </main>
    </MainLayout>
  )
}

export default ResearchParticipantsPage
