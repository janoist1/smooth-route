// Research-access health: does the site's code check read the database the
// admin page writes? (backend researchAccessHealth)

export interface AccessDb {
  connection: string
  host?: string | null
  database?: string | null
  user?: string | null
  branch?: string | null
  activeCodes?: number | null
  error?: string | null
}

/** Problems that stop issued codes from working; [] = healthy. */
export function accessProblems(rows: readonly AccessDb[]): string[] {
  const problems = rows.filter(r => r.error).map(r => `${r.connection}: ${r.error}`)
  const web = rows.find(r => r.connection === 'web')
  const admin = rows.find(r => r.connection === 'admin')
  if (web && admin && !web.error && !admin.error) {
    const differ = (a?: string | null, b?: string | null) => Boolean(a && b && a !== b)
    if (differ(web.branch, admin.branch) || differ(web.host, admin.host) || differ(web.database, admin.database)) {
      problems.push('A kódellenőrzés más adatbázist olvas, mint amit ez az oldal ír.')
    } else if (web.activeCodes !== admin.activeCodes) {
      problems.push(`A kódellenőrzés ${web.activeCodes ?? '?'} aktív kódot lát, ez az oldal ${admin.activeCodes ?? '?'}-t.`)
    }
  }
  return problems
}
