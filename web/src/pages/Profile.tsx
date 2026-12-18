import { Link, useSearchParams } from 'react-router-dom'
import { api, type Row } from '../api'
import { useAuth } from '../auth'
import { Loaded, Q, cap, fmtScore, forumLink, useLoad, useTitle } from '../ui'

/** /profile?id=4, a researcher's profile with the track record of X15 (defaults to your own). */
export default function Profile() {
  const [params] = useSearchParams()
  const { user } = useAuth()
  const id = params.get('id') ?? String(user!.user_id)
  const state = useLoad(() => api.get(`/researchers/${id}`), [id])
  return <Loaded state={state}>{d => <ProfileBody d={d} mine={String(user!.user_id) === id} />}</Loaded>
}

function ProfileBody({ d, mine }: { d: Row; mine: boolean }) {
  const r = d.record
  const info = d.info ?? {}
  const name = `${r.first_name} ${r.last_name}`
  useTitle(name)
  return (
    <div>
      <header className="or-header profile-head">
        <div className="spread">
          <h1>{name}</h1>
          {mine && <Link className="btn default" to="/profile/edit">Edit Profile</Link>}
        </div>
        <h3 style={{ marginTop: '.5rem' }}>{r.affiliation}{info.country && `, ${info.country}`}</h3>
        {d.is_top_reviewer && <span className="profile-tag">&#127941; Top Reviewer</span>}
      </header>

      <div className="cols profile-cols">
        <div>
          <section className="profile-section">
            <h4>Names</h4>
            <div>{name}</div>
          </section>
          <section className="profile-section">
            <h4>Personal Links</h4>
            {info.homepage_url ? <div><a href={info.homepage_url} target="_blank" rel="noreferrer">Homepage</a></div> : null}
            {info.orcid ? <div><a href={`https://orcid.org/${info.orcid}`} target="_blank" rel="noreferrer">ORCID</a> <span className="muted small">{info.orcid}</span></div> : null}
            {!info.homepage_url && !info.orcid && <p className="muted">No links added.</p>}
          </section>
          <section className="profile-section">
            <h4>Expertise</h4>
            {d.expertise.length === 0 ? <p className="muted">No areas of expertise listed.</p> : (d.expertise as Row[]).map(e => (
              <span key={e.name} className="profile-tag">{e.name} <span className="muted small" style={{ marginLeft: 6 }}>{e.level}</span></span>
            ))}
          </section>
          <section className="profile-section">
            <h4>Reviewing Record <Q id="X15" /></h4>
            <ul className="note-content">
              <li><strong className="field-name">Reviews written:</strong> {r.reviews_written}</li>
              <li><strong className="field-name">Reviews on time:</strong> {r.on_time_rate === null ? '—' : `${Math.round(r.on_time_rate * 100)}%`}</li>
              <li><strong className="field-name">Average review quality:</strong> {fmtScore(r.avg_review_quality)} / 3</li>
              <li><strong className="field-name">Verified publications:</strong> {r.verified_pubs}</li>
              <li><strong className="field-name">Accepted papers:</strong> {r.accepted_papers}</li>
            </ul>
          </section>
        </div>
        <div>
          <section className="profile-section">
            <h4>Recent Publications</h4>
            {d.accepted.length === 0 && d.publications.length === 0 && <p className="muted">No publications to display.</p>}
            <ul className="submissions-list">
              {(d.accepted as Row[]).map(p => (
                <li key={`a${p.paper_id}`} className="note">
                  <h4><Link to={forumLink(p.paper_id)}>{p.title}</Link></h4>
                  <div className="note-meta-info"><span>{p.acronym} {p.year} {cap(p.presentation_type)}</span></div>
                </li>
              ))}
              {(d.publications as Row[]).map((p, i) => (
                <li key={`p${i}`} className="note">
                  <h4>{p.doi ? <a href={`https://doi.org/${p.doi}`} target="_blank" rel="noreferrer">{p.title}</a> : p.title}</h4>
                  <div className="note-meta-info"><span>{p.venue} {p.year}</span>{p.doi && <span>DOI: {p.doi}</span>}</div>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  )
}
