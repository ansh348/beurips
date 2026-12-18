import { Link } from 'react-router-dom'
import { api, type Row } from '../api'
import { Loaded, Q, fmtDateTime, groupLink, useLoad, useTitle, venueName } from '../ui'

const ROLE_GROUP: Record<string, [string, string]> = {
  'program chair': ['Program_Chairs', 'Program Chairs'],
  'area chair': ['Area_Chairs', 'Area Chairs'],
  reviewer: ['Reviewers', 'Reviewers'],
  author: ['Authors', 'Authors'],
}

export default function Home() {
  useTitle('Venues')
  // LOG-2  the user's role in each conference
  const dash = useLoad(() => api.get('/dashboard'))
  const venues = useLoad<Row[]>(() => api.get('/conferences'))
  // A2  conferences open for submissions
  const open = useLoad<Row[]>(() => api.get('/conferences/open'))

  return (
    <div className="stack" style={{ gap: '1.5rem' }}>
      <Loaded state={dash}>
        {d => {
          const active = (d.conferences as Row[]).filter(c => c.phase !== 'completed')
          return (
            <section className="home-section consoles">
              <h1>Your Active Consoles <Q id="LOG-2" /></h1>
              <hr className="small" />
              {active.length === 0 ? (
                <p className="empty">You have no active roles yet. Submit a paper to a venue that is open for submissions, or accept an invitation to review.</p>
              ) : (
                <ul className="conferences list-unstyled">
                  {active.map(c => {
                    const [id, label] = ROLE_GROUP[c.role]
                    return <li key={`${c.conf_id}-${c.role}`}><h2><Link to={groupLink(c.conf_id, id)}>{venueName(c)} {label}</Link></h2></li>
                  })}
                </ul>
              )}
              {d.counts?.pending_invitations > 0 && (
                <div className="well mt">
                  You have <b>{d.counts.pending_invitations}</b> pending invitation{d.counts.pending_invitations > 1 ? 's' : ''} to join a program committee. <Link to="/tasks">Respond in Tasks</Link>
                </div>
              )}
            </section>
          )
        }}
      </Loaded>

      <div className="grid2" style={{ gap: '1.5rem 2rem' }}>
        <section className="home-section">
          <h1>Active Venues</h1>
          <hr className="small" />
          <Loaded state={venues}>
            {rows => (
              <ul className="conferences">
                {rows.filter(c => c.phase !== 'completed').map(c => (
                  <li key={c.conf_id}><h2><Link to={groupLink(c.conf_id)}>{venueName(c)}</Link></h2></li>
                ))}
              </ul>
            )}
          </Loaded>
        </section>
        <section className="home-section">
          <h1>Open for Submissions <Q id="A2" /></h1>
          <hr className="small" />
          <Loaded state={open}>
            {rows => rows.length === 0 ? <p className="empty">No venue is open for submissions right now.</p> : (
              <ul className="conferences">
                {rows.map(c => (
                  <li key={c.conf_id}>
                    <h2><Link to={groupLink(c.conf_id)}>{venueName(c)}</Link></h2>
                    <p><span aria-hidden="true">&#128339;</span> Due {fmtDateTime(c.closes_at)}</p>
                  </li>
                ))}
              </ul>
            )}
          </Loaded>
          <p className="mt"><Link to="/venues">Search open venues by area, location and dates</Link></p>
        </section>
      </div>

      <section className="home-section">
        <h1>All Venues</h1>
        <hr className="small" />
        <Loaded state={venues}>
          {rows => {
            const sorted = [...rows].sort((a, b) => `${a.acronym} ${a.year}`.localeCompare(`${b.acronym} ${b.year}`))
            return (
              <ul className="conferences inline">
                {sorted.map((c, i) => {
                  const leading = i === 0 || sorted[i - 1].acronym[0].toUpperCase() !== c.acronym[0].toUpperCase()
                  return <li key={c.conf_id}><h2><Link className={leading ? 'leading-venue' : ''} to={groupLink(c.conf_id)}>{c.acronym} {c.year}</Link></h2></li>
                })}
              </ul>
            )
          }}
        </Loaded>
      </section>
    </div>
  )
}
