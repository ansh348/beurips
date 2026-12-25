import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, qs, type Row } from '../api'
import { useAuth } from '../auth'
import { Card, Empty, Loaded, Page, cap, fmtDate, fmtRange, fmtTime, forumLink, useLoad } from '../ui'

/** Published conferences, readable without an account: accepted papers and programs. */
export default function Proceedings() {
  const { user } = useAuth()
  const [params, setParams] = useSearchParams()
  const id = params.get('id') ?? ''
  const q = params.get('q') ?? ''
  const [term, setTerm] = useState(q)
  const venues = useLoad<Row[]>(() => api.get('/public/venues'))
  const papers = useLoad<Row[]>(() => api.get(`/public/papers${qs({ q, conf_id: id })}`), [q, id])
  const program = useLoad<Row[]>(() => (id ? api.get(`/public/venues/${id}/program`) : Promise.resolve([])), [id])
  const go = (next: { id?: string; q?: string }) => {
    const p: Record<string, string> = {}
    const v = { id, q, ...next }
    if (v.id) p.id = v.id
    if (v.q) p.q = v.q
    setParams(p)
  }
  const venue = venues.data?.find(v => String(v.conf_id) === id)

  return (
    <Page title="Proceedings" sub="Accepted papers and programs of the published conferences. No account needed.">
      <form className="row" onSubmit={e => { e.preventDefault(); go({ q: term.trim() }) }}>
        <select aria-label="Conference" style={{ maxWidth: 240 }} value={id} onChange={e => go({ id: e.target.value })}>
          <option value="">All conferences</option>
          {(venues.data ?? []).map(v => <option key={v.conf_id} value={v.conf_id}>{v.acronym} {v.year}</option>)}
        </select>
        <input aria-label="Search the papers" style={{ maxWidth: 360 }} placeholder="Title, author, keyword or track" value={term} onChange={e => setTerm(e.target.value)} />
        <button className="btn">Search</button>
      </form>
      {venue && <p>{venue.name}, {venue.location}, {fmtRange(venue.start_date, venue.end_date)}</p>}
      <Card title="Accepted papers">
        <Loaded state={papers}>
          {rows => rows.length === 0 ? <Empty>No published paper matches.</Empty> : rows.map(r => (
            <div key={r.paper_id} style={{ marginBottom: 16 }}>
              <b>{user ? <Link to={forumLink(r.paper_id)}>{r.title}</Link> : r.title}</b> <span className="badge">{cap(r.presentation_type)}</span>
              <div>{r.authors}</div>
              <div className="small muted">{r.acronym} {r.year} · {r.track}{r.keywords && ` · ${r.keywords}`}</div>
              <details className="small"><summary>Abstract</summary>{r.abstract}</details>
            </div>
          ))}
        </Loaded>
        {!user && <p className="small muted"><Link to="/login">Log in</Link> to download the papers.</p>}
      </Card>
      {id && (
        <Card title="Program">
          <Loaded state={program}>
            {rows => rows.length === 0 ? <Empty>No sessions have been scheduled.</Empty> : rows.map(s => (
              <div key={s.session_id} className="session">
                <b>{fmtDate(s.session_date)}, {fmtTime(s.start_time)}–{fmtTime(s.end_time)} · {s.title}</b> <span className="badge">{cap(s.session_type)}</span>
                <div className="small muted">{s.building} {s.building_code}-{s.room_no}{s.chair_name && ` · Session chair: ${s.chair_name}`}</div>
                {s.papers.length > 0 && <ol>{s.papers.map((p: Row) => <li key={p.paper_id}>{p.title} <span className="small muted">— {p.authors}</span></li>)}</ol>}
              </div>
            ))}
          </Loaded>
        </Card>
      )}
    </Page>
  )
}
