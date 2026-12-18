import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { api, type Row } from '../api'
import { useAuth } from '../auth'
import { Loaded, Q, StatusBadge, profileLink, useAction, useLoad, useTitle } from '../ui'

const blank = { title: '', venue: '', year: String(new Date().getFullYear()), doi: '' }

/** /profile/edit: names and links, expertise, publications (X1-X4) and the password. */
export default function EditProfile() {
  useTitle('Edit Profile')
  const { user } = useAuth()
  const researcher = user?.user_type === 'researcher'
  return (
    <div>
      <header className="or-header">
        <div className="spread">
          <h1>Edit Profile</h1>
          {researcher && <Link className="btn default" to={profileLink(user!.user_id)}>View Profile</Link>}
        </div>
        <div className="description"><p className="muted">{user?.email}</p></div>
      </header>
      <PersonalInfo researcher={researcher} />
      {researcher && <Expertise />}
      {researcher && <Publications />}
      <Password />
    </div>
  )
}

function Section({ title, q, instructions, children }: { title: string; q?: string; instructions?: string; children: React.ReactNode }) {
  return (
    <section className="profile-section profile-edit-section">
      <h4>{title} {q && <Q id={q} />}</h4>
      {instructions && <p className="instructions">{instructions}</p>}
      {children}
    </section>
  )
}

function PersonalInfo({ researcher }: { researcher: boolean }) {
  const me = useLoad(() => api.get('/me'))
  const { busy, run } = useAction()
  const [form, setForm] = useState<Record<string, string>>({})
  useEffect(() => {
    if (me.data) setForm({
      first_name: me.data.first_name ?? '', last_name: me.data.last_name ?? '', affiliation: me.data.affiliation ?? '',
      country: me.data.country ?? '', orcid: me.data.orcid ?? '', homepage_url: me.data.homepage_url ?? '',
    })
  }, [me.data])
  const set = (k: string) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value })
  return (
    <Loaded state={me}>
      {() => (
        <form onSubmit={e => { e.preventDefault(); run(() => api.put('/me', form), 'Your profile was updated.') }}>
          <Section title="Names" instructions="Your name as it appears on your papers and reviews.">
            <div className="grid2">
              <label className="field"><span>First</span><input required value={form.first_name ?? ''} onChange={set('first_name')} /></label>
              <label className="field"><span>Last</span><input required value={form.last_name ?? ''} onChange={set('last_name')} /></label>
            </div>
          </Section>
          <Section title="Current Position" instructions="Your institution is used to detect conflicts of interest.">
            <div className="grid2">
              <label className="field"><span>Institution</span><input value={form.affiliation ?? ''} onChange={set('affiliation')} /></label>
              <label className="field"><span>Country</span><input value={form.country ?? ''} onChange={set('country')} /></label>
            </div>
          </Section>
          {researcher && (
            <Section title="Personal Links" instructions="Add links to your profiles on other sites.">
              <div className="grid2">
                <label className="field"><span>Homepage URL</span><input value={form.homepage_url ?? ''} onChange={set('homepage_url')} placeholder="https://" /></label>
                <label className="field"><span>ORCID</span><input value={form.orcid ?? ''} onChange={set('orcid')} placeholder="0000-0002-1825-0097" /></label>
              </div>
            </Section>
          )}
          <button className="btn" disabled={busy}>Save Profile Changes</button>
        </form>
      )}
    </Loaded>
  )
}

function Expertise() {
  const areas = useLoad<Row[]>(() => api.get('/areas'))
  const expertise = useLoad<Row[]>(() => api.get('/me/expertise'))
  const [levels, setLevels] = useState<Record<number, string>>({})
  const { busy, run } = useAction()
  useEffect(() => { if (expertise.data) setLevels(Object.fromEntries(expertise.data.map(e => [e.area_id, e.level]))) }, [expertise.data])
  return (
    <Section title="Expertise" instructions="The research areas you know. They are used to suggest you as a reviewer for papers in these areas.">
      <table className="expertise-table">
        <tbody>
          {(areas.data ?? []).map(a => (
            <tr key={a.area_id}>
              <td style={{ width: 30 }}>
                <input type="checkbox" aria-label={a.name} checked={a.area_id in levels} onChange={e => {
                  const next = { ...levels }
                  if (e.target.checked) next[a.area_id] = 'familiar'; else delete next[a.area_id]
                  setLevels(next)
                }} />
              </td>
              <td>{a.name}</td>
              <td style={{ width: 180 }}>
                {a.area_id in levels && (
                  <select value={levels[a.area_id]} onChange={e => setLevels({ ...levels, [a.area_id]: e.target.value })}>
                    <option value="familiar">Familiar</option><option value="experienced">Experienced</option><option value="expert">Expert</option>
                  </select>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className="btn" style={{ marginTop: '.5rem' }} disabled={busy} onClick={() =>
        run(() => api.put('/me/expertise', { areas: Object.entries(levels).map(([area_id, level]) => ({ area_id: Number(area_id), level })) }), 'Your expertise was saved.')}>
        Save Expertise
      </button>
    </Section>
  )
}

function Publications() {
  // X1  My Publications
  const state = useLoad<Row[]>(() => api.get('/publications'))
  const { busy, run } = useAction()
  const [form, setForm] = useState(blank)
  const [editing, setEditing] = useState<number | null>(null)
  const set = (k: keyof typeof blank) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value })

  async function submit(e: FormEvent) {
    e.preventDefault()
    const ok = editing
      ? await run(() => api.put(`/publications/${editing}`, form), 'Publication updated.')   // X3
      : await run(() => api.post('/publications', form), 'Publication added. An administrator will verify it.')   // X2
    if (ok) { setForm(blank); setEditing(null); state.reload() }
  }

  return (
    <Section title="Publications" q="X1" instructions="Verified publications count towards the eligibility rules of program committees. An administrator verifies each one; verified publications can no longer be changed.">
      <Loaded state={state}>
        {rows => rows.length === 0 ? <p className="muted">You have not listed any publications.</p> : (
          <table>
            <thead><tr><th>Title</th><th>Venue</th><th>Year</th><th>DOI</th><th>Status</th><th /></tr></thead>
            <tbody>{rows.map(r => (
              <tr key={r.record_no}>
                <td><b>{r.title}</b></td><td>{r.venue}</td><td>{r.year}</td><td className="small">{r.doi ?? '—'}</td>
                <td><StatusBadge status={r.verification} /></td>
                <td className="actions">
                  {r.verification !== 'verified' && (
                    <>
                      <button className="btn link" onClick={() => { setEditing(r.record_no); setForm({ title: r.title, venue: r.venue, year: String(r.year), doi: r.doi ?? '' }) }}>Edit</button>
                      <button className="btn link" disabled={busy} onClick={() => {
                        if (confirm('Delete this publication?')) run(() => api.del(`/publications/${r.record_no}`), 'Deleted.').then(state.reload)   // X4
                      }}>Delete</button><Q id="X4" />
                    </>
                  )}
                </td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </Loaded>
      <form onSubmit={submit} className="well" style={{ marginTop: '.75rem' }}>
        <b>{editing ? 'Edit publication' : 'Add a publication'}</b> <Q id={editing ? 'X3' : 'X2'} />
        <div className="grid4" style={{ marginTop: '.5rem' }}>
          <label className="field span2"><span>Title</span><input required value={form.title} onChange={set('title')} /></label>
          <label className="field"><span>Venue</span><input required value={form.venue} onChange={set('venue')} placeholder="e.g. VLDB" /></label>
          <label className="field"><span>Year</span><input required type="number" min={1950} max={2100} value={form.year} onChange={set('year')} /></label>
          <label className="field span2"><span>DOI (optional)</span><input value={form.doi} onChange={set('doi')} /></label>
        </div>
        <div className="row">
          <button className="btn" disabled={busy}>{editing ? 'Save' : 'Add Publication'}</button>
          {editing && <button type="button" className="btn default" onClick={() => { setEditing(null); setForm(blank) }}>Cancel</button>}
        </div>
      </form>
    </Section>
  )
}

function Password() {
  const { busy, run } = useAction()
  const [pw, setPw] = useState({ current_password: '', new_password: '' })
  return (
    <Section title="Password">
      <form className="grid3" style={{ alignItems: 'end' }} onSubmit={async e => {
        e.preventDefault()
        if (await run(() => api.post('/me/password', pw), 'Your password was changed.')) setPw({ current_password: '', new_password: '' })
      }}>
        <label className="field"><span>Current password</span><input type="password" required value={pw.current_password} onChange={e => setPw({ ...pw, current_password: e.target.value })} /></label>
        <label className="field"><span>New password</span><input type="password" required minLength={8} value={pw.new_password} onChange={e => setPw({ ...pw, new_password: e.target.value })} /></label>
        <div><button className="btn" disabled={busy}>Change Password</button></div>
      </form>
    </Section>
  )
}
