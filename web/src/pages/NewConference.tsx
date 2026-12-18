import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, type Row } from '../api'
import { Card, Field, Page, groupLink, toast, useLoad } from '../ui'
import { ConferenceFields, confFormFrom } from './ConferenceForm'

type Track = { name: string; description: string; dept_code: string; submission_deadline: string }
type Criterion = { name: string; description: string; min_score: string; max_score: string }

export default function NewConference() {
  const navigate = useNavigate()
  const catalogue = useLoad(() => api.get('/catalogue'))
  const [form, setForm] = useState(confFormFrom())
  const [areaIds, setAreaIds] = useState<number[]>([])
  const [tracks, setTracks] = useState<Track[]>([{ name: 'Main Track', description: '', dept_code: 'CS', submission_deadline: '' }])
  const [criteria, setCriteria] = useState<Criterion[]>([
    { name: 'Originality', description: 'Novelty of the approach', min_score: '1', max_score: '5' },
    { name: 'Clarity', description: 'Is the paper well written?', min_score: '1', max_score: '5' },
    { name: 'Significance', description: 'Will others build on it?', min_score: '1', max_score: '5' },
  ])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      const r = await api.post('/conferences', { ...form, area_ids: areaIds, tracks, criteria })
      toast('Conference proposed. An administrator must approve it before it opens.')
      navigate(`${groupLink(r.conf_id, 'Program_Chairs')}&tab=settings`)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const departments: Row[] = catalogue.data?.departments ?? []
  return (
    <Page title="Host a Venue" sub="Request a new venue. You become its general chair; an administrator approves the request before the venue opens for submissions."
      back={{ to: '/venues', label: 'Go to All Venues' }}>
      <form className="stack" onSubmit={submit}>
        <Card title="Conference"><ConferenceFields form={form} setForm={setForm} /></Card>
        <Card title="Research areas" hint="Authors filter open conferences by these.">
          <div className="checks">
            {(catalogue.data?.areas ?? []).map((a: Row) => (
              <label key={a.area_id} className="check">
                <input type="checkbox" checked={areaIds.includes(a.area_id)}
                  onChange={e => setAreaIds(e.target.checked ? [...areaIds, a.area_id] : areaIds.filter(x => x !== a.area_id))} />
                {a.name}
              </label>
            ))}
          </div>
        </Card>
        <Card title="Tracks" actions={<button type="button" className="btn small secondary" onClick={() => setTracks([...tracks, { name: '', description: '', dept_code: 'CS', submission_deadline: '' }])}>Add track</button>}>
          {tracks.map((t, i) => (
            <div key={i} className="grid4" style={{ marginBottom: 10, alignItems: 'end' }}>
              <Field label={`Track ${i + 1}`}><input required value={t.name} onChange={e => setTracks(tracks.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} /></Field>
              <Field label="Host department">
                <select value={t.dept_code} onChange={e => setTracks(tracks.map((x, j) => j === i ? { ...x, dept_code: e.target.value } : x))}>
                  {departments.map(d => <option key={d.dept_code} value={d.dept_code}>{d.name}</option>)}
                </select>
              </Field>
              <Field label="Own deadline (optional)"><input type="datetime-local" value={t.submission_deadline} onChange={e => setTracks(tracks.map((x, j) => j === i ? { ...x, submission_deadline: e.target.value } : x))} /></Field>
              <div className="row">
                <input placeholder="Description" value={t.description} onChange={e => setTracks(tracks.map((x, j) => j === i ? { ...x, description: e.target.value } : x))} />
                {tracks.length > 1 && <button type="button" className="btn ghost small" onClick={() => setTracks(tracks.filter((_, j) => j !== i))}>✕</button>}
              </div>
            </div>
          ))}
        </Card>
        <Card title="Review criteria" hint="Every review scores each criterion within its range."
          actions={<button type="button" className="btn small secondary" onClick={() => setCriteria([...criteria, { name: '', description: '', min_score: '1', max_score: '4' }])}>Add criterion</button>}>
          {criteria.map((c, i) => (
            <div key={i} className="grid4" style={{ marginBottom: 10, alignItems: 'end' }}>
              <Field label={`Criterion ${i + 1}`}><input required value={c.name} onChange={e => setCriteria(criteria.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} /></Field>
              <Field label="Description"><input value={c.description} onChange={e => setCriteria(criteria.map((x, j) => j === i ? { ...x, description: e.target.value } : x))} /></Field>
              <div className="grid2">
                <Field label="Min"><input type="number" value={c.min_score} onChange={e => setCriteria(criteria.map((x, j) => j === i ? { ...x, min_score: e.target.value } : x))} /></Field>
                <Field label="Max"><input type="number" value={c.max_score} onChange={e => setCriteria(criteria.map((x, j) => j === i ? { ...x, max_score: e.target.value } : x))} /></Field>
              </div>
              <div>{criteria.length > 1 && <button type="button" className="btn ghost small" onClick={() => setCriteria(criteria.filter((_, j) => j !== i))}>Remove</button>}</div>
            </div>
          ))}
        </Card>
        {error && <div className="alert error">{error}</div>}
        <div className="row"><button className="btn" disabled={busy}>Propose conference</button></div>
      </form>
    </Page>
  )
}
