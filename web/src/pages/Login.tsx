import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth'
import { Q, useTitle } from '../ui'

// The accounts of db/04_seed.sql (password beurips123), to make the demo quick to explore.
const DEMO: [string, string, string][] = [
  ['admin@beurips.dev', 'Deniz Arslan', 'administrator'],
  ['elif@beurips.dev', 'Elif Kaya', 'program chair of BeurIPS 2026/2027 and BilDB 2027'],
  ['lena@beurips.dev', 'Lena Fischer', 'area chair (BilDB 2027, BeurIPS 2026)'],
  ['ayse@beurips.dev', 'Ayşe Demir', 'reviewer and area chair; has an invitation'],
  ['can@beurips.dev', 'Can Yıldız', 'reviewer (top reviewer), area chair 2027'],
  ['sofia@beurips.dev', 'Sofia Rossi', 'author with papers in every phase'],
  ['zeynep@beurips.dev', 'Zeynep Aydın', 'reviewer; proposed TurkHCI 2027'],
  ['omar@beurips.dev', 'Omar Haddad', 'reviewer, author, chair of IMLD 2027'],
]

export default function Login() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useTitle('Login')

  async function submit(e?: FormEvent, as?: string) {
    e?.preventDefault()
    setBusy(true)
    setError('')
    try {
      // LOG-1
      const user = await login(as ?? email, as ? 'beurips123' : password)
      navigate(user.user_type === 'admin' ? '/admin' : '/')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid2" style={{ alignItems: 'start', gap: '2rem 4rem' }}>
      <div className="login-box">
        <h1>Login to BeurIPS <Q id="LOG-1" /></h1>
        <form onSubmit={submit} className="stack" style={{ gap: '.75rem' }}>
          <input type="email" placeholder="Email" aria-label="Email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="username" required autoFocus />
          <input type="password" placeholder="Password" aria-label="Password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" required />
          {error && <div className="alert error">{error}</div>}
          <button className="btn" style={{ width: '100%' }} disabled={busy}>Login to BeurIPS</button>
        </form>
        <p className="mt">New to BeurIPS? <Link to="/signup"><b>Sign Up</b></Link></p>
      </div>
      <div>
        <h4>Demo accounts</h4>
        <p className="muted">Every demo account's password is <code>beurips123</code>. Click a name to log in as that person.</p>
        <ul className="demo-list">
          {DEMO.map(([e, name, what]) => (
            <li key={e}>
              <button onClick={() => submit(undefined, e)} disabled={busy}>
                <span><b>{name}</b> <small>{e}</small></span>
                <small style={{ textAlign: 'right', maxWidth: 240 }}>{what}</small>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
