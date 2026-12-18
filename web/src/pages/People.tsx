import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api, qs, type Row } from '../api'
import { Loaded, Q, fmtScore, profileLink, useLoad, useTitle } from '../ui'

/** /top-reviewers: X16, and a directory of researchers. */
export default function People() {
  useTitle('Top Reviewers')
  // X16  Top Reviewers
  const top = useLoad<Row[]>(() => api.get('/top-reviewers'))
  const [q, setQ] = useState('')
  const [query, setQuery] = useState('')
  const people = useLoad<Row[]>(() => api.get(`/researchers${qs({ q: query })}`), [query])

  return (
    <div>
      <header className="or-header">
        <h1>Top Reviewers <Q id="X16" /></h1>
        <div className="description"><p className="muted">The top 10% of reviewers by the average quality rating area chairs gave their reviews, among those who submitted every review on time.</p></div>
      </header>
      <Loaded state={top}>
        {rows => rows.length === 0 ? <p className="empty">No reviewer qualifies yet.</p> : (
          <table className="console">
            <thead><tr><th>Reviewer</th><th>Institution</th><th>Reviews</th><th>Average quality</th></tr></thead>
            <tbody>{rows.map(r => (
              <tr key={r.researcher_id}>
                <td>&#127941; <Link to={profileLink(r.researcher_id)}><b>{r.first_name} {r.last_name}</b></Link></td>
                <td>{r.affiliation}</td><td>{r.reviews_written}</td><td>{fmtScore(r.avg_review_quality)} / 3</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </Loaded>

      <section className="home-section" style={{ marginTop: '2rem' }}>
        <h1>Researchers</h1>
        <form className="row" style={{ marginBottom: '.75rem' }} onSubmit={e => { e.preventDefault(); setQuery(q) }}>
          <input style={{ maxWidth: 360 }} placeholder="Search by name or institution" value={q} onChange={e => setQ(e.target.value)} />
          <button className="btn sm">Search</button>
        </form>
        <Loaded state={people}>
          {rows => rows.length === 0 ? <p className="empty">Nobody matches.</p> : (
            <table className="console">
              <thead><tr><th>Researcher</th><th>Institution</th><th>Verified publications</th><th>Reviews</th><th>Review quality</th></tr></thead>
              <tbody>{rows.map(r => (
                <tr key={r.researcher_id}>
                  <td><Link to={profileLink(r.researcher_id)}><b>{r.first_name} {r.last_name}</b></Link></td>
                  <td>{r.affiliation}</td><td>{r.verified_pubs}</td><td>{r.reviews_written}</td><td>{fmtScore(r.avg_review_quality)}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </Loaded>
      </section>
    </div>
  )
}
