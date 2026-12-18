import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api, qs, type Row } from '../api'
import { DueDate, Loaded, Q, cap, fmtRange, groupLink, useLoad, useTitle, venueName } from '../ui'

const blank = { area_id: '', location: '', deadline_from: '', deadline_to: '', dates_from: '', dates_to: '' }

/** /venues: venues open for submissions (A1 filters, A2) and every venue. */
export default function Venues() {
  useTitle('Venues')
  // A1  Filter drop-downs
  const filters = useLoad(() => api.get('/conferences/filters'))
  const [draft, setDraft] = useState(blank)
  const [applied, setApplied] = useState(blank)
  // A2  Open conferences
  const open = useLoad(() => api.get<Row[]>(`/conferences/open${qs(applied)}`), [applied])
  const all = useLoad(() => api.get<Row[]>('/conferences'))
  const set = (k: keyof typeof blank) => (e: { target: { value: string } }) => setDraft({ ...draft, [k]: e.target.value })

  return (
    <div>
      <header className="or-header">
        <div className="spread">
          <h1>Venues</h1>
          <Link className="btn default" to="/venue-request">Host a Venue</Link>
        </div>
      </header>

      <section className="home-section">
        <h1>Open for Submissions <Q id="A2" /></h1>
        <form className="filter-controls venue-filters" onSubmit={e => { e.preventDefault(); setApplied(draft) }}>
          <select value={draft.area_id} onChange={set('area_id')} aria-label="Research area">
            <option value="">Any research area</option>
            {filters.data?.areas.map((a: Row) => <option key={a.area_id} value={a.area_id}>{a.name}</option>)}
          </select>
          <select value={draft.location} onChange={set('location')} aria-label="Location">
            <option value="">Any location</option>
            {filters.data?.locations.map((l: string) => <option key={l}>{l}</option>)}
          </select>
          <label className="small">Deadline <input type="date" value={draft.deadline_from} onChange={set('deadline_from')} /> – <input type="date" value={draft.deadline_to} onChange={set('deadline_to')} /></label>
          <label className="small">Dates <input type="date" value={draft.dates_from} onChange={set('dates_from')} /> – <input type="date" value={draft.dates_to} onChange={set('dates_to')} /></label>
          <button className="btn sm">Filter</button>
          <button type="button" className="btn sm default" onClick={() => { setDraft(blank); setApplied(blank) }}>Clear</button>
          <Q id="A1" />
        </form>
        <Loaded state={open}>
          {rows => rows.length === 0 ? <p className="empty">No venue open for submissions matches these filters.</p> : (
            <ul className="conferences">
              {rows.map(r => (
                <li key={r.conf_id}>
                  <Link to={groupLink(r.conf_id)}>{venueName(r)}</Link> <DueDate due={r.closes_at} />
                  <div className="small muted">{r.name} · {r.location} · {fmtRange(r.start_date, r.end_date)}</div>
                </li>
              ))}
            </ul>
          )}
        </Loaded>
      </section>

      <section className="home-section">
        <h1>All Venues</h1>
        <Loaded state={all}>
          {rows => (
            <ul className="conferences">
              {[...rows].sort((a, b) => String(a.acronym).localeCompare(String(b.acronym)) || b.year - a.year).map(r => (
                <li key={r.conf_id}>
                  <Link to={groupLink(r.conf_id)}>{venueName(r)}</Link>
                  <span className="small muted"> · {r.name} · {r.location} · {fmtRange(r.start_date, r.end_date)} · {cap(r.phase)}</span>
                </li>
              ))}
            </ul>
          )}
        </Loaded>
      </section>
    </div>
  )
}
