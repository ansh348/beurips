import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Link } from 'react-router-dom'

// Data loading ---------------------------------------------------------------------

export function useLoad<T = any>(load: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | undefined>()
  const [error, setError] = useState<string | undefined>()
  const [loading, setLoading] = useState(true)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(load, deps)
  const reload = useCallback(async () => {
    setLoading(true)
    try {
      setData(await run())
      setError(undefined)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [run])
  useEffect(() => { reload() }, [reload])
  return { data, error, loading, reload, setData }
}

/** Shows a spinner or an error until the data is there. */
export function Loaded<T>({ state, children }: { state: { data?: T; error?: string; loading: boolean }; children: (d: T) => ReactNode }) {
  if (state.error && state.data === undefined) return <div className="alert error">{state.error}</div>
  if (state.data === undefined) return <div className="muted">Loading…</div>
  return <>{children(state.data)}</>
}

// Toasts and actions ----------------------------------------------------------------

type Toast = { id: number; text: string; kind: 'ok' | 'error' | 'warn' }
let toasts: Toast[] = []
const listeners = new Set<() => void>()
const emit = () => listeners.forEach(l => l())
export function toast(text: string, kind: Toast['kind'] = 'ok') {
  const id = Date.now() + Math.random()
  toasts = [...toasts, { id, text, kind }]
  emit()
  setTimeout(() => { toasts = toasts.filter(t => t.id !== id); emit() }, kind === 'ok' ? 3200 : 6500)
}
export function Toasts() {
  const list = useSyncExternalStore(cb => { listeners.add(cb); return () => listeners.delete(cb) }, () => toasts)
  return <div className="toasts">{list.map(t => <div key={t.id} className={`toast ${t.kind}`}>{t.text}</div>)}</div>
}

/** Runs an async action with a busy flag; shows the server's message if it fails. */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const run = useCallback(async (fn: () => Promise<unknown>, success?: string) => {
    setBusy(true)
    try {
      await fn()
      if (success) toast(success)
      return true
    } catch (e) {
      toast((e as Error).message, 'error')
      return false
    } finally {
      setBusy(false)
    }
  }, [])
  return { busy, run }
}

// Query labels: the red tags of the Design Report's screens (A2, D3, ...) -----------

const QKEY = 'beurips.queryLabels'
let showQueries = localStorage.getItem(QKEY) === '1'
const qListeners = new Set<() => void>()
export function toggleQueryLabels() {
  showQueries = !showQueries
  localStorage.setItem(QKEY, showQueries ? '1' : '0')
  qListeners.forEach(l => l())
}
export function useQueryLabels() {
  return useSyncExternalStore(cb => { qListeners.add(cb); return () => qListeners.delete(cb) }, () => showQueries)
}
export function Q({ id }: { id: string }) {
  const on = useQueryLabels()
  return on ? <span className="q" title="The SQL query of the Design Report that this part uses">{id}</span> : null
}

// Layout pieces ---------------------------------------------------------------------

export function Page({ title, sub, actions, back, children }: {
  title: ReactNode; sub?: ReactNode; actions?: ReactNode; back?: { to: string; label: string }; children: ReactNode
}) {
  useEffect(() => { if (typeof title === 'string') document.title = `${title} | BeurIPS` }, [title])
  useBanner(back ? { to: back.to, label: back.label } : null)
  return (
    <div>
      <div className="page-head">
        <div>
          <h1>{title}</h1>
          {sub && <div className="sub">{sub}</div>}
        </div>
        {actions && <div className="row">{actions}</div>}
      </div>
      <div className="stack">{children}</div>
    </div>
  )
}

export function Card({ title, q, actions, hint, children }: {
  title?: ReactNode; q?: string; actions?: ReactNode; hint?: ReactNode; children: ReactNode
}) {
  return (
    <section className="card">
      {(title || actions) && (
        <div className="card-head">
          <h2>{title} {q && <Q id={q} />}</h2>
          {actions && <div className="row">{actions}</div>}
        </div>
      )}
      {hint && <p className="hint">{hint}</p>}
      {children}
    </section>
  )
}

export function Field({ label, hint, children, className }: { label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={`field ${className ?? ''}`}>
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>
}

export function Stat({ n, label, to }: { n: ReactNode; label: ReactNode; to?: string }) {
  const body = <><div className="n">{n}</div><div className="l">{label}</div></>
  return to ? <Link className="stat" to={to}>{body}</Link> : <div className="stat">{body}</div>
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: [T, string][]; value: T; onChange: (t: T) => void }) {
  return (
    <div className="tabs">
      {tabs.map(([k, label]) => (
        <button key={k} className={k === value ? 'active' : ''} onClick={() => onChange(k)}>{label}</button>
      ))}
    </div>
  )
}

// Formatting --------------------------------------------------------------------------

export const PHASES = ['setup', 'submission', 'bidding', 'reviewing', 'rebuttal', 'discussion', 'decision', 'camera_ready', 'program', 'completed']

export const human = (s: unknown) => (s === null || s === undefined ? '' : String(s).replace(/_/g, ' '))
export const cap = (s: unknown) => { const h = human(s); return h.charAt(0).toUpperCase() + h.slice(1) }

export function fmtDate(v: unknown) {
  if (!v) return '—'
  const d = new Date(String(v))
  return isNaN(+d) ? String(v) : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}
export function fmtDateTime(v: unknown) {
  if (!v) return '—'
  const d = new Date(String(v))
  return isNaN(+d) ? String(v) : d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}
export function fmtRange(a: unknown, b: unknown) {
  const x = new Date(String(a)), y = new Date(String(b))
  if (isNaN(+x) || isNaN(+y)) return `${fmtDate(a)} – ${fmtDate(b)}`
  if (x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth())
    return `${x.getDate()}–${y.getDate()} ${y.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })}`
  return `${fmtDate(a)} – ${fmtDate(b)}`
}
export const fmtTime = (v: unknown) => (v ? String(v).slice(0, 5) : '')
export const fmtScore = (v: unknown) => (v === null || v === undefined ? '—' : Number(v).toFixed(2))
/** API date-times to the value of an <input type="datetime-local"> */
export const toInput = (v: unknown) => (v ? String(v).slice(0, 16) : '')
export const toDateInput = (v: unknown) => (v ? String(v).slice(0, 10) : '')

export function timeLeft(v: unknown) {
  const ms = new Date(String(v)).getTime() - Date.now()
  if (isNaN(ms)) return ''
  const days = Math.round(ms / 86400000)
  if (ms < 0) return 'closed'
  if (days >= 2) return `${days} days left`
  const hours = Math.round(ms / 3600000)
  return hours >= 1 ? `${hours} hours left` : 'closing soon'
}

// Badges ---------------------------------------------------------------------------------

export function PhaseBadge({ phase }: { phase: string }) {
  const kind = phase === 'setup' ? '' : phase === 'completed' ? '' : phase === 'submission' ? 'ok' : 'brand'
  return <span className={`badge ${kind}`}>{cap(phase)}</span>
}

export function StatusBadge({ status }: { status: string }) {
  const kind: Record<string, string> = {
    accepted: 'ok', submitted: 'brand', 'under review': 'brand', rejected: 'bad', withdrawn: '', removed: 'bad',
    draft: 'warn', 'not started': '', verified: 'ok', 'waiting for admin': 'warn', pending: 'warn', declined: '',
    active: 'ok', suspended: 'bad', approved: 'ok',
  }
  return <span className={`badge ${kind[status] ?? ''}`}>{cap(status)}</span>
}

export function PhaseSteps({ phase }: { phase: string }) {
  const at = PHASES.indexOf(phase)
  return (
    <div className="phases">
      {PHASES.map((p, i) => <span key={p} className={i < at ? 'done' : i === at ? 'now' : ''}>{cap(p)}</span>)}
    </div>
  )
}

export const BID_LEVELS: [string, string][] = [
  ['eager', 'Eager'], ['willing', 'Willing'], ['in_a_pinch', 'In a pinch'], ['not_willing', 'Not willing'],
]
export const RECOMMENDATIONS: [string, string][] = [
  ['accept_oral', 'Accept (oral)'], ['accept_spotlight', 'Accept (spotlight)'], ['accept_poster', 'Accept (poster)'], ['reject', 'Reject'],
]
export const QUALITY = ['', 'Poor', 'Good', 'Excellent']

// OpenReview pieces -------------------------------------------------------------------------

/** The grey banner under the navbar: a page can put a "Go to ... homepage" link in it. */
type BannerLink = { to: string; label: string } | null
let banner: BannerLink = null
const bListeners = new Set<() => void>()
export function setBanner(b: BannerLink) { banner = b; bListeners.forEach(l => l()) }
export function useBannerLink() {
  return useSyncExternalStore(cb => { bListeners.add(cb); return () => bListeners.delete(cb) }, () => banner)
}
export function useBanner(b: BannerLink) {
  const key = b ? `${b.to}|${b.label}` : ''
  useEffect(() => {
    setBanner(b)
    return () => setBanner(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
}

export function useTitle(title: string) {
  useEffect(() => { document.title = `${title} | BeurIPS` }, [title])
}

export const groupLink = (confId: number | string, role?: string) => `/group?id=${confId}${role ? `/${role}` : ''}`
export const forumLink = (paperId: number | string, noteId?: string) => `/forum?id=${paperId}${noteId ? `&noteId=${noteId}` : ''}`
export const profileLink = (userId: number | string) => `/profile?id=${userId}`
export const venueName = (c: { acronym?: unknown; year?: unknown }) => `${c.acronym} ${c.year} Conference`

/** The venue line of a submission, as OpenReview writes it. */
export function venueLabel(c: { acronym?: unknown; year?: unknown }, status: string, type?: string | null, missedCameraReady = false) {
  const v = `${c.acronym} ${c.year}`
  if (status === 'accepted') return `${v} ${type ? cap(type) : 'Accept'}`
  if (status === 'withdrawn') return `${v} Withdrawn Submission`
  if (status === 'removed' && missedCameraReady) return `${v} (removed: no camera-ready version)`
  if (status === 'removed') return `${v} Desk Rejected Submission`
  if (status === 'rejected') return `Submitted to ${v} (rejected)`
  return `Submitted to ${v}`
}

export function PdfIcon({ size = 18 }: { size?: number }) {
  return (
    <svg className="pdf-icon" width={size} height={size * 1.22} viewBox="0 0 36 44" aria-label="Download PDF" role="img">
      <path d="M2 0h22l12 12v30a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V2a2 2 0 0 1 2-2z" fill="#8c1b13" />
      <path d="M24 0l12 12H26a2 2 0 0 1-2-2z" fill="#c2574f" />
      <text x="18" y="34" textAnchor="middle" fontFamily="Arial, sans-serif" fontWeight="700" fontSize="11" fill="#fff">PDF</text>
    </svg>
  )
}

/** The bold red "Field:" value list of an OpenReview note. */
export function NoteContent({ fields }: { fields: [string, ReactNode][] }) {
  const shown = fields.filter(([, v]) => v !== null && v !== undefined && v !== '')
  if (shown.length === 0) return null
  return (
    <ul className="note-content">
      {shown.map(([k, v]) => (
        <li key={k}><strong className="field-name">{k}:</strong> <span className="value">{v}</span></li>
      ))}
    </ul>
  )
}

/** A due date in the style of OpenReview's task lists. */
export function DueDate({ due, done }: { due: unknown; done?: boolean }) {
  if (!due) return null
  const ms = new Date(String(due)).getTime() - Date.now()
  const cls = done ? '' : ms < 0 ? 'expired' : ms < 7 * 86400000 ? 'warning' : ''
  return <span className={`duedate ${cls}`}>Due: {fmtDateTime(due)}</span>
}

export const RATING_LABELS = ['', '1: Strong Reject', '2: Reject', '3: Weak Reject', '4: Weak Accept', '5: Accept', '6: Strong Accept']
export const CONFIDENCE_LABELS = [
  '',
  '1: You are unable to assess this paper and have alerted the ACs to seek an opinion from different reviewers.',
  '2: You are willing to defend your assessment, but it is quite likely that you did not understand central parts of the submission.',
  '3: You are fairly confident in your assessment.',
  '4: You are confident in your assessment, but not absolutely certain.',
  '5: You are absolutely certain about your assessment.',
]
export const QUALITY_LABELS = ['', '1: Poor', '2: Good', '3: Excellent']
