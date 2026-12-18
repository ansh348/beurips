import { Link } from 'react-router-dom'
import { api, openPdf, type Row } from '../api'
import { Loaded, PdfIcon, cap, fmtDate, fmtTime, forumLink, toast, useLoad } from '../ui'

/** The published program of a venue (sessions in rooms, papers in slots), a tab of the venue page. */
export function ProgramView({ confId }: { confId: string }) {
  const state = useLoad(() => api.get(`/conferences/${confId}/program`), [confId])
  return (
    <Loaded state={state}>
      {d => {
        const days: Record<string, Row[]> = {}
        for (const s of d.sessions as Row[]) (days[String(s.session_date).slice(0, 10)] ??= []).push(s)
        if (d.sessions.length === 0) return <p className="empty">No sessions have been scheduled yet.</p>
        return (
          <div>
            {Object.entries(days).map(([day, sessions]) => (
              <div key={day} className="program-day">
                <h3>{new Date(day).toLocaleDateString('en-GB', { weekday: 'long' })}, {fmtDate(day)}</h3>
                {sessions.map(s => (
                  <div key={s.session_id} className="session">
                    <div className="spread">
                      <div><b>{fmtTime(s.start_time)}–{fmtTime(s.end_time)} · {s.title}</b> <span className="badge">{cap(s.session_type)}</span></div>
                      <span className="small muted">{s.building} {s.building_code}-{s.room_no} · {s.capacity} seats</span>
                    </div>
                    {s.chair_name && <div className="small muted">Session chair: {s.chair_name}</div>}
                    {s.papers.length > 0 && (
                      <ol>
                        {s.papers.map((p: Row) => (
                          <li key={p.paper_id}>
                            <Link to={forumLink(p.paper_id)}>{p.title}</Link>
                            {p.latest_version && (
                              <a className="pdf-link" href="#" title="Download PDF" style={{ marginLeft: 6 }}
                                onClick={e => { e.preventDefault(); openPdf(p.paper_id, p.latest_version).catch(err => toast(err.message, 'error')) }}><PdfIcon size={14} /></a>
                            )}
                            <span className="small muted"> — {p.authors}</span>
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                ))}
              </div>
            ))}
          </div>
        )
      }}
    </Loaded>
  )
}
