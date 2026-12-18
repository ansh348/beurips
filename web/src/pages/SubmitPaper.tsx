import { useState, type FormEvent, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, qs, type Row } from '../api'
import { useAuth } from '../auth'
import { Q, fmtDateTime, forumLink, toast, useLoad, venueName } from '../ui'

type Author = { user_id: number; first_name: string; last_name: string; affiliation?: string }

/** One field of an OpenReview note editor: red title, grey description, then the input. */
export function EditorField({ title, required, desc, q, children }: { title: string; required?: boolean; desc?: ReactNode; q?: string; children: ReactNode }) {
  return (
    <div className="field">
      <span>{required && <span className="required">* </span>}{title} {q && <Q id={q} />}</span>
      {desc && <div className="desc">{desc}</div>}
      {children}
    </div>
  )
}

/** "BeurIPS 2027 Conference Submission": the submission editor of a venue (B1-B9). */
export default function SubmissionEditor({ d, onCancel }: { d: Row; onCancel: () => void }) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const c = d.conference
  const tracks: Row[] = d.open_tracks
  const catalogue = useLoad(() => api.get('/catalogue'))

  const [trackNo, setTrackNo] = useState(tracks.length === 1 ? String(tracks[0].track_no) : '')
  const [title, setTitle] = useState('')
  const [abstract, setAbstract] = useState('')
  const [keywords, setKeywords] = useState('')
  const [areaIds, setAreaIds] = useState<number[]>([])
  const [authors, setAuthors] = useState<Author[]>([{ user_id: user!.user_id, first_name: user!.first_name, last_name: user!.last_name }])
  const [corresponding, setCorresponding] = useState(user!.user_id)
  const [email, setEmail] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  // B1  add a co-author by e-mail (only registered researchers are found)
  async function addAuthor() {
    setError('')
    try {
      const a = await api.get<Author>(`/researchers/lookup${qs({ email })}`)
      if (authors.some(x => x.user_id === a.user_id)) return setError('This researcher is already an author.')
      setAuthors([...authors, a])
      setEmail('')
    } catch (e) {
      setError((e as Error).message)
    }
  }
  const move = (i: number, step: number) => {
    const next = [...authors]
    const j = i + step
    if (j < 0 || j >= next.length) return
    ;[next[i], next[j]] = [next[j], next[i]]
    setAuthors(next)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (!file) return setError('Please attach the paper as a PDF.')
    const form = new FormData()
    form.set('track_no', trackNo)
    form.set('title', title)
    form.set('abstract', abstract)
    form.set('author_ids', JSON.stringify(authors.map(a => a.user_id)))
    form.set('corresponding_id', String(corresponding))
    form.set('keywords', JSON.stringify(keywords.split(',').map(k => k.trim()).filter(Boolean)))
    form.set('area_ids', JSON.stringify(areaIds))
    form.set('file', file)
    setBusy(true)
    try {
      // B2-B4 checks, then B5-B9 in one transaction
      const r = await api.upload(`/conferences/${c.conf_id}/papers`, form)
      toast(`Your submission to ${venueName(c)} was posted.`)
      navigate(forumLink(r.paper_id))
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const areas: Row[] = catalogue.data?.areas ?? []
  const coveredFirst = [...areas].sort((a, b) =>
    Number(d.areas.every((x: Row) => x.area_id !== a.area_id)) - Number(d.areas.every((x: Row) => x.area_id !== b.area_id)))
  const track = tracks.find(t => String(t.track_no) === trackNo)

  return (
    <form className="note-editor" onSubmit={submit}>
      <h4 className="title">{venueName(c)} Submission <Q id="B2–B9" /></h4>
      <p className="small" style={{ color: 'var(--red)', marginBottom: '.75rem' }}>* denotes a required field</p>

      <EditorField title="Title" required desc="Title of paper. Add TeX formulas using the following formats: $In-line Formula$ or $$Block Formula$$.">
        <input required maxLength={300} value={title} onChange={e => setTitle(e.target.value)} />
      </EditorField>

      <EditorField title="Authors" required q="B1"
        desc={`Search for co-authors by their e-mail. Every author needs a BeurIPS profile; each author may submit at most ${c.max_submissions_per_author} papers to this venue. Choose the corresponding author.`}>
        <table>
          <tbody>
            {authors.map((a, i) => (
              <tr key={a.user_id}>
                <td style={{ width: 30 }}>{i + 1}</td>
                <td><b>{a.first_name} {a.last_name}</b>{a.affiliation && <span className="muted"> ({a.affiliation})</span>}</td>
                <td className="nowrap"><label className="check small"><input type="radio" name="corr" checked={corresponding === a.user_id} onChange={() => setCorresponding(a.user_id)} /> corresponding</label></td>
                <td className="actions">
                  <button type="button" className="btn link" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up">&#8593;</button>
                  <button type="button" className="btn link" onClick={() => move(i, 1)} disabled={i === authors.length - 1} aria-label="Move down">&#8595;</button>
                  {a.user_id !== user!.user_id && (
                    <button type="button" className="btn link" onClick={() => {
                      setAuthors(authors.filter(x => x.user_id !== a.user_id))
                      if (corresponding === a.user_id) setCorresponding(user!.user_id)
                    }}>&#10005;</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="row" style={{ marginTop: '.5rem' }}>
          <input style={{ maxWidth: 340 }} type="email" placeholder="Enter an e-mail to add an author" value={email} onChange={e => setEmail(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addAuthor() } }} />
          <button type="button" className="btn default" onClick={addAuthor} disabled={!email}>Add</button>
        </div>
      </EditorField>

      <EditorField title="Keywords" required q="B7" desc="Comma separated list of keywords.">
        <input required value={keywords} onChange={e => setKeywords(e.target.value)} placeholder="query optimisation, learned indexes" />
      </EditorField>

      <EditorField title="Track" required q="B2" desc={track ? `Submission deadline: ${fmtDateTime(track.deadline)} (hosted by ${track.host_department})` : 'The track the paper is submitted to.'}>
        <select required value={trackNo} onChange={e => setTrackNo(e.target.value)}>
          <option value="">Select a track</option>
          {tracks.map(t => <option key={t.track_no} value={t.track_no}>{t.name}</option>)}
        </select>
      </EditorField>

      <EditorField title="Research Areas" required q="B8" desc="The first area you select is the paper's primary area. The areas this venue covers are listed first.">
        <div className="checks">
          {coveredFirst.map(a => (
            <label key={a.area_id} className="check">
              <input type="checkbox" checked={areaIds.includes(a.area_id)}
                onChange={e => setAreaIds(e.target.checked ? [...areaIds, a.area_id] : areaIds.filter(x => x !== a.area_id))} />
              {a.name} {areaIds[0] === a.area_id && <span className="badge brand">primary</span>}
            </label>
          ))}
        </div>
      </EditorField>

      <EditorField title="Abstract" required desc="Abstract of paper. Add TeX formulas using the following formats: $In-line Formula$ or $$Block Formula$$.">
        <textarea required rows={8} value={abstract} onChange={e => setAbstract(e.target.value)} />
      </EditorField>

      <EditorField title="Pdf" required q="B9" desc={`Upload a PDF file that ends with .pdf. Maximum file size 20 MB.${c.review_mode === 'double_blind' ? ' The review is double-blind: remove the author names from the PDF.' : ''}`}>
        <input type="file" accept="application/pdf,.pdf" onChange={e => setFile(e.target.files?.[0] ?? null)} />
      </EditorField>

      <div className="readers">Readers: Program Chairs, Area Chairs, Reviewers, Authors</div>
      {error && <div className="alert error" style={{ marginTop: '.5rem' }}>{error}</div>}
      <div className="actions">
        <button className="btn" disabled={busy}>{busy ? 'Submitting...' : 'Submit'}</button>
        <button type="button" className="btn default" onClick={onCancel}>Cancel</button>
        <Q id="B3" /><Q id="B4" />
      </div>
    </form>
  )
}
