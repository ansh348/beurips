import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, qs, type Row } from '../api'
import { useAuth } from '../auth'
import { Field, Q, useTitle } from '../ui'

export default function Register() {
  const { register } = useAuth()
  const navigate = useNavigate()
  const [areas, setAreas] = useState<Row[]>([])
  const [form, setForm] = useState({
    email: '', password: '', password2: '', first_name: '', last_name: '', affiliation: '', country: '', orcid: '', homepage_url: '',
  })
  const [levels, setLevels] = useState<Record<number, string>>({})
  const [taken, setTaken] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useTitle('Sign Up')
  // REG-1  research-area checklist
  useEffect(() => { api.get('/areas').then(setAreas).catch(() => {}) }, [])

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value })

  // REG-2  is this e-mail already taken?
  async function checkEmail() {
    if (!form.email.includes('@')) return
    const r = await api.get(`/auth/email-taken${qs({ email: form.email })}`).catch(() => ({ taken: false }))
    setTaken(r.taken)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (form.password !== form.password2) return setError('The two passwords do not match.')
    setBusy(true)
    try {
      // REG-3 and REG-4 run in one transaction on the server
      await register({
        ...form,
        areas: Object.entries(levels).map(([area_id, level]) => ({ area_id: Number(area_id), level })),
      })
      navigate('/')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div style={{ maxWidth: 860 }}>
      <form className="stack" onSubmit={submit}>
        <div>
          <h1>Sign Up for BeurIPS</h1>
          <p className="muted">One profile for every role: author, reviewer, area chair and program chair. Administrator accounts are created by an administrator.</p>
        </div>
        <div className="grid2">
          <Field label={<>E-mail <Q id="REG-2" /></>} hint={taken ? <span style={{ color: 'var(--bad)' }}>This e-mail address already has an account.</span> : undefined}>
            <input type="email" required value={form.email} onChange={set('email')} onBlur={checkEmail} />
          </Field>
          <div />
          <Field label="Password" hint="At least 8 characters. It is stored only as a bcrypt hash.">
            <input type="password" required minLength={8} value={form.password} onChange={set('password')} />
          </Field>
          <Field label="Repeat the password">
            <input type="password" required value={form.password2} onChange={set('password2')} />
          </Field>
          <Field label="First Name"><input required value={form.first_name} onChange={set('first_name')} /></Field>
          <Field label="Last Name"><input required value={form.last_name} onChange={set('last_name')} /></Field>
          <Field label="Affiliation" hint="Used to detect conflicts of interest."><input value={form.affiliation} onChange={set('affiliation')} /></Field>
          <Field label="Country"><input value={form.country} onChange={set('country')} /></Field>
          <Field label="ORCID iD (optional)"><input placeholder="0000-0002-1825-0097" value={form.orcid} onChange={set('orcid')} /></Field>
          <Field label="Homepage (optional)"><input type="url" value={form.homepage_url} onChange={set('homepage_url')} /></Field>
        </div>
        <div>
          <h4>Expertise <Q id="REG-1" /> <Q id="REG-4" /></h4>
          <p className="muted small">Your research areas are used to suggest you as a reviewer for papers in these areas.</p>
          <div className="checks">
            {areas.map(a => (
              <div key={a.area_id} className="row" style={{ gap: 6 }}>
                <label className="check">
                  <input type="checkbox" checked={a.area_id in levels}
                    onChange={e => {
                      const next = { ...levels }
                      if (e.target.checked) next[a.area_id] = 'familiar'; else delete next[a.area_id]
                      setLevels(next)
                    }} />
                  {a.name}
                </label>
                {a.area_id in levels && (
                  <select style={{ width: 'auto', padding: '2px 6px', fontSize: '.82rem' }} value={levels[a.area_id]}
                    onChange={e => setLevels({ ...levels, [a.area_id]: e.target.value })}>
                    <option value="familiar">familiar</option>
                    <option value="experienced">experienced</option>
                    <option value="expert">expert</option>
                  </select>
                )}
              </div>
            ))}
          </div>
        </div>
        {error && <div className="alert error">{error}</div>}
        <div className="row">
          <button className="btn" disabled={busy || taken}>Sign Up</button> <Q id="REG-3" />
          <span className="muted">Already have an account? <Link to="/login">Login</Link></span>
        </div>
      </form>
    </div>
  )
}
