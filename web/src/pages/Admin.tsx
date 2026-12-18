import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, qs, type Row } from '../api'
import { Card, Empty, Field, Loaded, Page, PhaseBadge, Q, Stat, StatusBadge, Tabs, cap, fmtDate, fmtRange, groupLink, profileLink, useAction, useLoad } from '../ui'

type Tab = 'overview' | 'conferences' | 'publications' | 'users' | 'admins' | 'catalogue'

export default function Admin() {
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') as Tab) ?? 'overview'
  const overview = useLoad(() => api.get('/admin/overview'), [tab])
  return (
    <Page title="Administrator Panel" sub="Approve conferences, verify publications, manage accounts and the campus catalogue.">
      <Tabs<Tab> value={tab} onChange={t => setParams({ tab: t })} tabs={[
        ['overview', 'Overview'], ['conferences', 'Conference approval'], ['publications', 'Publication verification'],
        ['users', 'Users'], ['admins', 'New administrator'], ['catalogue', 'Catalogue'],
      ]} />
      {tab === 'overview' && (
        <Loaded state={overview}>
          {o => (
            <div className="grid4">
              <Stat n={o.pending_conferences} label="Conferences waiting for approval" to="/admin?tab=conferences" />
              <Stat n={o.pending_publications} label="Publications waiting for verification" to="/admin?tab=publications" />
              <Stat n={o.users} label={`Users (${o.suspended_users} suspended)`} to="/admin?tab=users" />
              <Stat n={`${o.conferences} · ${o.papers} · ${o.reviews}`} label="Conferences · papers · submitted reviews" />
            </div>
          )}
        </Loaded>
      )}
      {tab === 'conferences' && <Conferences />}
      {tab === 'publications' && <Publications />}
      {tab === 'users' && <Users />}
      {tab === 'admins' && <NewAdmin />}
      {tab === 'catalogue' && <Catalogue />}
    </Page>
  )
}

function Conferences() {
  const state = useLoad<Row[]>(() => api.get('/admin/conferences'))
  const { busy, run } = useAction()
  const decide = (id: number, decision: string) =>
    run(() => api.post(`/admin/conferences/${id}/approval`, { decision }), decision === 'approved' ? 'Conference approved.' : 'Conference rejected.').then(state.reload)
  return (
    <Card title="Conferences" hint="A conference cannot leave the setup phase until an administrator approves it (CHECK approval_before_opening).">
      <Loaded state={state}>
        {rows => (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Conference</th><th>Chairs</th><th>Where and when</th><th>Tracks / papers</th><th>Phase</th><th>Approval</th><th /></tr></thead>
              <tbody>{rows.map(r => (
                <tr key={r.conf_id}>
                  <td><Link to={groupLink(r.conf_id)}><b>{r.acronym} {r.year}</b></Link><div className="small muted">{r.name}</div></td>
                  <td className="small">{r.chairs}</td>
                  <td className="small">{r.location}<br />{fmtRange(r.start_date, r.end_date)}</td>
                  <td>{r.tracks} / {r.papers}</td>
                  <td><PhaseBadge phase={r.phase} /></td>
                  <td>{r.approval_decision ? <><StatusBadge status={r.approval_decision} /><div className="small muted">{r.approved_by_name}, {fmtDate(r.approval_decided_at)}</div></> : <span className="badge warn">Waiting</span>}</td>
                  <td className="actions">
                    {r.phase === 'setup' && (
                      <div className="row" style={{ justifyContent: 'flex-end' }}>
                        {r.approval_decision !== 'approved' && <button className="btn small" disabled={busy} onClick={() => decide(r.conf_id, 'approved')}>Approve</button>}
                        {r.approval_decision !== 'rejected' && <button className="btn small danger" disabled={busy} onClick={() => decide(r.conf_id, 'rejected')}>Reject</button>}
                      </div>
                    )}
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Loaded>
    </Card>
  )
}

function Publications() {
  // X5  publications waiting for verification
  const state = useLoad<Row[]>(() => api.get('/admin/publications'))
  const { busy, run } = useAction()
  return (
    <Card title="Publications waiting for verification" q="X5" hint="Check each record (e.g. its DOI) before verifying it. Rejected records are removed.">
      <Loaded state={state}>
        {rows => rows.length === 0 ? <Empty>Nothing to verify.</Empty> : (
          <table>
            <thead><tr><th>Researcher</th><th>Title</th><th>Venue</th><th>Year</th><th>DOI</th><th /></tr></thead>
            <tbody>{rows.map(r => (
              <tr key={`${r.researcher_id}-${r.record_no}`}>
                <td><Link to={profileLink(r.researcher_id)}>{r.first_name} {r.last_name}</Link><div className="small muted">{r.affiliation}</div></td>
                <td><b>{r.title}</b></td><td>{r.venue}</td><td>{r.year}</td>
                <td className="small">{r.doi ? <a href={`https://doi.org/${r.doi}`} target="_blank" rel="noreferrer">{r.doi}</a> : '—'}</td>
                <td className="actions">
                  <button className="btn small" disabled={busy} onClick={() =>
                    run(() => api.post(`/admin/publications/${r.researcher_id}/${r.record_no}/verify`), 'Verified.').then(state.reload)}>Verify</button>{' '}
                  <button className="btn small danger" disabled={busy} onClick={() =>
                    run(() => api.del(`/admin/publications/${r.researcher_id}/${r.record_no}`), 'Rejected and removed.').then(state.reload)}>Reject</button>
                  <Q id="X6" /><Q id="X7" />
                </td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </Loaded>
    </Card>
  )
}

function Users() {
  const [q, setQ] = useState('')
  const [query, setQuery] = useState('')
  const state = useLoad<Row[]>(() => api.get(`/admin/users${qs({ q: query })}`), [query])
  const { busy, run } = useAction()
  return (
    <Card title="Users">
      <form className="row" style={{ marginBottom: 12 }} onSubmit={e => { e.preventDefault(); setQuery(q) }}>
        <input style={{ maxWidth: 360 }} placeholder="Search name, e-mail or affiliation" value={q} onChange={e => setQ(e.target.value)} />
        <button className="btn secondary">Search</button>
      </form>
      <Loaded state={state}>
        {rows => (
          <div className="table-wrap">
            <table>
              <thead><tr><th>User</th><th>Type</th><th>Roles</th><th>Joined</th><th>Status</th><th /></tr></thead>
              <tbody>{rows.map(r => (
                <tr key={r.user_id}>
                  <td><b>{r.first_name} {r.last_name}</b><div className="small muted">{r.email} · {r.affiliation}</div></td>
                  <td>{cap(r.user_type)}</td>
                  <td className="small">{r.roles || '—'}</td>
                  <td className="small">{fmtDate(r.created_at)}</td>
                  <td><StatusBadge status={r.account_status} /></td>
                  <td className="actions">
                    <button className={`btn small ${r.account_status === 'active' ? 'danger' : 'secondary'}`} disabled={busy} onClick={() =>
                      run(() => api.post(`/admin/users/${r.user_id}/status`, { account_status: r.account_status === 'active' ? 'suspended' : 'active' }),
                        r.account_status === 'active' ? 'Account suspended.' : 'Account reactivated.').then(state.reload)}>
                      {r.account_status === 'active' ? 'Suspend' : 'Reactivate'}
                    </button>
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Loaded>
    </Card>
  )
}

function NewAdmin() {
  const blank = { email: '', password: '', first_name: '', last_name: '', affiliation: 'Bilkent University', country: 'Türkiye' }
  const [form, setForm] = useState(blank)
  const { busy, run } = useAction()
  const set = (k: keyof typeof blank) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value })
  async function submit(e: FormEvent) {
    e.preventDefault()
    // ADM-1  an administrator creates another administrator account
    if (await run(() => api.post('/admin/admins', form), 'Administrator account created.')) setForm(blank)
  }
  return (
    <Card title="Create an administrator account" q="ADM-1" hint="Administrators cannot register themselves; an existing administrator creates their account.">
      <form className="stack" onSubmit={submit}>
        <div className="grid2">
          <Field label="E-mail"><input type="email" required value={form.email} onChange={set('email')} /></Field>
          <Field label="Initial password" hint="At least 8 characters."><input type="password" required minLength={8} value={form.password} onChange={set('password')} /></Field>
          <Field label="First name"><input required value={form.first_name} onChange={set('first_name')} /></Field>
          <Field label="Last name"><input required value={form.last_name} onChange={set('last_name')} /></Field>
          <Field label="Affiliation"><input value={form.affiliation} onChange={set('affiliation')} /></Field>
          <Field label="Country"><input value={form.country} onChange={set('country')} /></Field>
        </div>
        <div><button className="btn" disabled={busy}>Create administrator</button></div>
      </form>
    </Card>
  )
}

function Catalogue() {
  const state = useLoad(() => api.get('/catalogue'))
  const { busy, run } = useAction()
  const [area, setArea] = useState('')
  const [dept, setDept] = useState({ dept_code: '', name: '', faculty: '' })
  const [building, setBuilding] = useState({ building_code: '', name: '' })
  const [room, setRoom] = useState({ building_code: '', room_no: '', capacity: '40', room_type: 'classroom' })
  const add = async (path: string, body: unknown, done: () => void) => { if (await run(() => api.post(path, body), 'Added.')) { done(); state.reload() } }

  return (
    <Loaded state={state}>
      {c => (
        <div className="grid2">
          <Card title="Research areas">
            <div style={{ marginBottom: 10 }}>{c.areas.map((a: Row) => <span key={a.area_id} className="badge" style={{ margin: '0 6px 6px 0' }}>{a.name}</span>)}</div>
            <form className="row" onSubmit={e => { e.preventDefault(); add('/admin/areas', { name: area }, () => setArea('')) }}>
              <input required placeholder="New research area" value={area} onChange={e => setArea(e.target.value)} style={{ maxWidth: 280 }} />
              <button className="btn small" disabled={busy}>Add</button>
            </form>
          </Card>
          <Card title="Departments" hint="Departments host conference tracks.">
            <table className="small"><tbody>{c.departments.map((d: Row) => <tr key={d.dept_code}><td><b>{d.dept_code}</b></td><td>{d.name}</td><td className="muted">{d.faculty}</td></tr>)}</tbody></table>
            <form className="grid3" style={{ marginTop: 10 }} onSubmit={e => { e.preventDefault(); add('/admin/departments', dept, () => setDept({ dept_code: '', name: '', faculty: '' })) }}>
              <input required placeholder="Code" value={dept.dept_code} onChange={e => setDept({ ...dept, dept_code: e.target.value })} />
              <input required placeholder="Name" value={dept.name} onChange={e => setDept({ ...dept, name: e.target.value })} />
              <div className="row" style={{ flexWrap: 'nowrap' }}><input required placeholder="Faculty" value={dept.faculty} onChange={e => setDept({ ...dept, faculty: e.target.value })} /><button className="btn small" disabled={busy}>Add</button></div>
            </form>
          </Card>
          <Card title="Buildings">
            <table className="small"><tbody>{c.buildings.map((b: Row) => <tr key={b.building_code}><td><b>{b.building_code}</b></td><td>{b.name}</td></tr>)}</tbody></table>
            <form className="row" style={{ marginTop: 10 }} onSubmit={e => { e.preventDefault(); add('/admin/buildings', building, () => setBuilding({ building_code: '', name: '' })) }}>
              <input required placeholder="Code" style={{ maxWidth: 100 }} value={building.building_code} onChange={e => setBuilding({ ...building, building_code: e.target.value })} />
              <input required placeholder="Name" style={{ maxWidth: 260 }} value={building.name} onChange={e => setBuilding({ ...building, name: e.target.value })} />
              <button className="btn small" disabled={busy}>Add</button>
            </form>
          </Card>
          <Card title="Rooms" hint="Program sessions are held in these rooms.">
            <table className="small"><thead><tr><th>Room</th><th>Type</th><th>Seats</th></tr></thead>
              <tbody>{c.rooms.map((r: Row) => <tr key={`${r.building_code}-${r.room_no}`}><td><b>{r.building_code}-{r.room_no}</b></td><td>{cap(r.room_type)}</td><td>{r.capacity}</td></tr>)}</tbody></table>
            <form className="grid2" style={{ marginTop: 10 }} onSubmit={e => { e.preventDefault(); add('/admin/rooms', room, () => setRoom({ ...room, room_no: '' })) }}>
              <select required value={room.building_code} onChange={e => setRoom({ ...room, building_code: e.target.value })}>
                <option value="">Building…</option>
                {c.buildings.map((b: Row) => <option key={b.building_code} value={b.building_code}>{b.building_code} · {b.name}</option>)}
              </select>
              <input required placeholder="Room number" value={room.room_no} onChange={e => setRoom({ ...room, room_no: e.target.value })} />
              <select value={room.room_type} onChange={e => setRoom({ ...room, room_type: e.target.value })}>
                {['classroom', 'lecture_hall', 'seminar_room', 'auditorium'].map(t => <option key={t} value={t}>{cap(t)}</option>)}
              </select>
              <div className="row" style={{ flexWrap: 'nowrap' }}><input type="number" min={1} value={room.capacity} onChange={e => setRoom({ ...room, capacity: e.target.value })} /><button className="btn small" disabled={busy}>Add</button></div>
            </form>
          </Card>
        </div>
      )}
    </Loaded>
  )
}

