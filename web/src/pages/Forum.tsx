import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, openPdf, type Row } from '../api'
import {
  CONFIDENCE_LABELS, Loaded, NoteContent, PdfIcon, Q, QUALITY_LABELS, RATING_LABELS, RECOMMENDATIONS, cap, fmtDate, fmtDateTime,
  fmtScore, groupLink, profileLink, toast, useAction, useBanner, useLoad, useTitle, venueLabel, venueName,
} from '../ui'
import { AssignPaper } from './ChairConsole'
import { EditorField } from './SubmitPaper'

// One forum per paper, like OpenReview's: the submission on top, then its replies (Official Reviews,
// Rebuttals, Official Comments, the Meta Review, the Decision and Review Ratings), each shown only to the
// readers the Design Report allows. Everything comes from GET /papers/{id}/forum.

type Kind = 'review' | 'rebuttal' | 'comment' | 'meta_review' | 'decision' | 'rating'
type Note = {
  id: string
  kind: Kind
  title: string
  signature: string
  identity?: string
  date: unknown
  modified?: unknown
  readers: string[]
  fields: [string, ReactNode][]
  privateFields?: { readers: string[]; fields: [string, ReactNode][] }
  replyto: string | null
  draft?: boolean
  q?: string
  row: Row
}

const INVITATION: Record<Kind, [string, string]> = {
  review: ['Official Review', '#3f6978'],
  rebuttal: ['Rebuttal', '#9a6a12'],
  comment: ['Official Comment', '#5d6b7a'],
  meta_review: ['Meta Review', '#6f3f8c'],
  decision: ['Decision', '#8c1b13'],
  rating: ['Review Rating', '#3c763d'],
}

const DECISIONS: [string, string][] = [['accept:oral', 'Accept (Oral)'], ['accept:spotlight', 'Accept (Spotlight)'], ['accept:poster', 'Accept (Poster)'], ['reject', 'Reject']]

type Editor = { kind: 'review' | 'comment' | 'meta_review' | 'decision' | 'revision' | 'withdrawal' | 'camera_ready' | 'desk_reject' }
  | { kind: 'reply_comment'; parent: number } | { kind: 'rebuttal'; reviewId: number } | { kind: 'rating'; review: Row }

export default function Forum() {
  const [params] = useSearchParams()
  const id = params.get('id') ?? ''
  const state = useLoad(() => api.get(`/papers/${id}/forum`), [id])
  return (
    <Loaded state={state}>
      {d => <ForumBody d={d} reload={state.reload} initial={params.get('invitation')} />}
    </Loaded>
  )
}

function ForumBody({ d, reload, initial }: { d: Row; reload: () => void; initial: string | null }) {
  const p = d.paper
  const c = d.conference
  const v = d.viewer
  const can = d.can
  useTitle(p.title)
  useBanner({ to: groupLink(c.conf_id), label: `Go to ${venueName(c)} homepage` })

  const [editor, setEditor] = useState<Editor | null>(() => {
    if (initial === 'review' && d.my_review?.can_edit) return { kind: 'review' }
    if (initial === 'meta_review' && can.meta_review) return { kind: 'meta_review' }
    return null
  })
  const [showAssign, setShowAssign] = useState(false)
  const close = () => setEditor(null)
  const done = () => { setEditor(null); reload() }

  const notes = useMemo(() => buildNotes(d), [d])
  const latest = p.versions[0]
  const readers = p.status === 'accepted' && ['camera_ready', 'program', 'completed'].includes(c.phase)
    ? 'Everyone' : 'Program Chairs, Area Chairs, Reviewers, Authors'
  const institutions = p.authors ? [...new Set((p.authors as Row[]).map(a => a.affiliation).filter(Boolean))] : []
  const myReview = d.my_review
  const reviewLabel = myReview ? (myReview.review?.status === 'submitted' ? 'Edit Official Review' : myReview.review ? 'Edit Draft Review' : 'Official Review') : ''

  return (
    <div>
      <div className="forum-note">
        <div className="forum-title">
          <h2>{p.title}</h2>
          {v.can_read_file && latest && (
            <a href="#" title="Download PDF" onClick={e => { e.preventDefault(); openPdf(p.paper_id, latest.version_no).catch(err => toast(err.message, 'error')) }}>
              <PdfIcon size={34} />
            </a>
          )}
        </div>
        <div className="forum-authors">
          {p.authors ? (
            <>
              <h3>
                {(p.authors as Row[]).map((a, i) => (
                  <span key={a.author_id}>{i > 0 && ', '}<Link to={profileLink(a.author_id)}>{a.name}</Link>{a.is_corresponding ? <sup title="Corresponding author">*</sup> : null}</span>
                ))}
                {' '}<Q id="B11" />
              </h3>
              {institutions.length > 0 && <div className="institutions">{institutions.join(', ')}</div>}
            </>
          ) : <h3><span className="anonymous">Anonymous authors (double-blind review)</span></h3>}
        </div>
        <div className="forum-meta">
          <span className="item">&#128197; {p.status === 'accepted' ? 'Published' : 'Submitted'}: {fmtDate(p.submitted_at)}, Last Modified: {fmtDate(p.last_modified)}</span>
          <span className="item venue">&#127963; {venueLabel(c, p.status, p.presentation_type, p.missed_camera_ready)} <Q id="F1" /></span>
          <span className="item">&#128065; Readers: {readers}</span>
          {v.can_read_file && p.versions.length > 0 && (
            <span className="item">&#128196; Revisions: {(p.versions as Row[]).map((x, i) => (
              <span key={x.version_no}>{i > 0 && ', '}<a href="#" onClick={e => { e.preventDefault(); openPdf(p.paper_id, x.version_no).catch(err => toast(err.message, 'error')) }}>v{x.version_no}{x.version_type === 'camera_ready' ? ' (camera-ready)' : ''}</a></span>
            ))} <Q id="B13" /></span>
          )}
        </div>
        <div className="invitation-buttons">
          {(can.edit_paper || can.withdraw || can.camera_ready || can.desk_reject) && <span>Edit:</span>}
          {can.edit_paper && <button className="btn xs default" onClick={() => setEditor({ kind: 'revision' })}>Revision</button>}
          {can.camera_ready && <button className="btn xs default" onClick={() => setEditor({ kind: 'camera_ready' })}>Camera Ready Revision</button>}
          {can.withdraw && <button className="btn xs default" onClick={() => setEditor({ kind: 'withdrawal' })}>Withdrawal</button>}
          {can.desk_reject && <button className="btn xs default" onClick={() => setEditor({ kind: 'desk_reject' })}>Desk Rejection</button>}
        </div>
        <NoteContent fields={[
          ['Keywords', p.keywords.join(', ')],
          ['Primary Area', p.areas[0]],
          ['Secondary Areas', p.areas.slice(1).join(', ')],
          ['Track', p.track],
          ['Abstract', p.abstract],
          ['Submission Number', String(p.paper_id)],
          ...(p.session ? [['Presentation', `${p.session.title}, ${fmtDate(p.session.session_date)} ${String(p.session.start_time).slice(0, 5)}–${String(p.session.end_time).slice(0, 5)}, room ${p.session.building_code}-${p.session.room_no} (slot ${p.session.slot_order})`] as [string, ReactNode]] : []),
        ]} />
        {editor?.kind === 'revision' && <RevisionEditor d={d} onCancel={close} onDone={done} />}
        {editor?.kind === 'camera_ready' && <UploadEditor d={d} title="Camera Ready Revision" onCancel={close} onDone={done} />}
        {editor?.kind === 'withdrawal' && <ConfirmEditor title={`${venueName(c)} Submission Withdrawal`} confirm="I want to withdraw this submission. Withdrawn submissions are not reviewed and keep no decision."
          path={`/papers/${p.paper_id}/withdraw`} q="B16" onCancel={close} onDone={done} />}
        {editor?.kind === 'desk_reject' && <ConfirmEditor title={`${venueName(c)} Desk Rejection`} confirm="This submission breaks the venue's rules and is removed without review."
          path={`/papers/${p.paper_id}/remove`} onCancel={close} onDone={done} />}
        {d.chair && <ChairPanel d={d} showAssign={showAssign} setShowAssign={setShowAssign} reload={reload} />}
      </div>

      <div className="forum-replies">
        <div className="add-row">
          {(myReview?.can_edit || can.comment || can.meta_review || can.decide) && <span>Add:</span>}
          {myReview?.can_edit && <button className="btn sm" onClick={() => setEditor({ kind: 'review' })}>{reviewLabel}</button>}
          {can.comment && <button className="btn sm" onClick={() => setEditor({ kind: 'comment' })}>Official Comment</button>}
          {can.meta_review && <button className="btn sm" onClick={() => setEditor({ kind: 'meta_review' })}>{d.meta_review ? 'Edit Meta Review' : 'Meta Review'}</button>}
          {can.decide && <button className="btn sm" onClick={() => setEditor({ kind: 'decision' })}>{d.decision ? 'Edit Decision' : 'Decision'}</button>}
          {myReview && !myReview.can_edit && !myReview.review && <span className="muted small">The review form is closed. Your review was due on {fmtDateTime(myReview.due_date)}.</span>}
          {v.is_bidder && <span className="muted small">You see this submission because it is in your track. <Link to={`/invitation?id=${c.conf_id}/Reviewers/-/Bid`}>Go to the bidding page</Link></span>}
        </div>
        {editor?.kind === 'review' && <ReviewEditor d={d} onCancel={close} onDone={done} />}
        {editor?.kind === 'comment' && <CommentEditor d={d} onCancel={close} onDone={done} />}
        {editor?.kind === 'meta_review' && <MetaReviewEditor d={d} onCancel={close} onDone={done} />}
        {editor?.kind === 'decision' && <DecisionEditor d={d} onCancel={close} onDone={done} />}

        <Replies d={d} notes={notes} editor={editor} setEditor={setEditor} close={close} done={done} />
      </div>
    </div>
  )
}

// Notes --------------------------------------------------------------------------------------------------

function buildNotes(d: Row): Note[] {
  const p = d.paper
  const notes: Note[] = []
  const reviewReaders = ['Program Chairs', 'Area Chairs', 'Reviewers Submitted', 'Authors']
  for (const r of d.reviews as Row[]) {
    const label = `Reviewer ${r.anon_label}`
    notes.push({
      id: `review-${r.review_id}`, kind: 'review', draft: r.status !== 'submitted',
      title: `${r.status !== 'submitted' ? '[Draft] ' : ''}Official Review of Submission${p.paper_id} by ${label}`,
      signature: label, identity: r.reviewer_name, date: r.submitted_at ?? r.updated_at, modified: r.updated_at,
      readers: r.status === 'submitted' ? reviewReaders : ['Program Chairs', label],
      fields: [
        ['Summary', r.summary], ['Strengths', r.strengths], ['Weaknesses', r.weaknesses], ['Questions', r.questions],
        ...(r.scores as Row[]).map(s => [s.criterion, `${s.score} (on a scale of ${s.min_score} to ${s.max_score})`] as [string, ReactNode]),
        ['Rating', RATING_LABELS[r.overall_rating]], ['Confidence', CONFIDENCE_LABELS[r.confidence]],
      ],
      privateFields: r.confidential_comments ? { readers: ['Program Chairs', 'Area Chairs', label], fields: [['Confidential Comments To Program Chairs', r.confidential_comments]] } : undefined,
      replyto: null, q: 'F2', row: r,
    })
    if (r.quality) notes.push({
      id: `rating-${r.review_id}`, kind: 'rating', title: `Rating of Official Review by ${label}`, signature: 'Area Chair',
      identity: r.quality.area_chair, date: r.quality.rated_at, readers: ['Program Chairs', 'Area Chairs'],
      fields: [['Review Quality', QUALITY_LABELS[r.quality.rating]], ['Comment', r.quality.comment]], replyto: `review-${r.review_id}`, q: 'X14', row: r,
    })
  }
  for (const rb of d.rebuttals as Row[]) notes.push({
    id: `rebuttal-${rb.review_id}-${rb.rebuttal_no}`, kind: 'rebuttal', title: 'Rebuttal by Authors', signature: 'Authors', date: rb.posted_at,
    readers: ['Program Chairs', 'Area Chairs', 'Reviewers', 'Authors'], fields: [['Rebuttal', rb.content]], replyto: `review-${rb.review_id}`, row: rb,
  })
  for (const cm of d.comments as Row[]) notes.push({
    id: `comment-${cm.post_no}`, kind: 'comment', title: `Official Comment by ${cm.signature}`, signature: cm.signature,
    identity: cm.author_name ?? undefined, date: cm.posted_at,
    readers: cm.visibility === 'chairs_only' ? ['Program Chairs', 'Area Chairs'] : ['Program Chairs', 'Area Chairs', 'Reviewers'],
    fields: [['Comment', cm.content]], replyto: cm.parent_post_no ? `comment-${cm.parent_post_no}` : null, row: cm,
  })
  if (d.meta_review) notes.push({
    id: 'meta-review', kind: 'meta_review', title: `Meta Review of Submission${p.paper_id} by Area Chair`, signature: 'Area Chair',
    identity: d.meta_review.area_chair ?? undefined, date: d.meta_review.submitted_at,
    readers: ['camera_ready', 'program', 'completed'].includes(d.conference.phase) ? ['Program Chairs', 'Area Chairs', 'Authors'] : ['Program Chairs', 'Area Chairs'],
    fields: [['Metareview', d.meta_review.justification], ['Recommendation', RECOMMENDATIONS.find(x => x[0] === d.meta_review.recommendation)?.[1]]],
    replyto: null, row: d.meta_review,
  })
  if (d.decision) notes.push({
    id: 'decision', kind: 'decision', title: 'Paper Decision', signature: 'Program Chairs', date: d.decision.decided_at,
    readers: p.status === 'accepted' && ['camera_ready', 'program', 'completed'].includes(d.conference.phase) ? ['Everyone'] : ['Program Chairs', 'Area Chairs', 'Authors'],
    fields: [['Decision', d.decision.decision === 'accept' ? `Accept (${cap(d.decision.presentation_type)})` : 'Reject']],
    replyto: null, q: 'F1', row: d.decision,
  })
  return notes
}

function Replies({ d, notes, editor, setEditor, close, done }: {
  d: Row; notes: Note[]; editor: Editor | null; setEditor: (e: Editor) => void; close: () => void; done: () => void
}) {
  const [type, setType] = useState('')
  const [author, setAuthor] = useState('')
  const [term, setTerm] = useState('')
  const [order, setOrder] = useState<'newest' | 'oldest'>('newest')
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})

  const matches = (n: Note) =>
    (!type || n.kind === type) && (!author || n.signature === author)
    && (!term || n.fields.some(([, v]) => typeof v === 'string' && v.toLowerCase().includes(term.toLowerCase())) || n.title.toLowerCase().includes(term.toLowerCase()))
  const filtering = !!(type || author || term)
  const time = (n: Note) => new Date(String(n.date ?? 0)).getTime()
  const children = (id: string) => notes.filter(n => n.replyto === id).sort((a, b) => time(a) - time(b))
  const roots = filtering
    ? notes.filter(matches)
    : notes.filter(n => n.replyto === null)
  roots.sort((a, b) => (order === 'newest' ? time(b) - time(a) : time(a) - time(b)))
  const signatures = [...new Set(notes.map(n => n.signature))]
  const kinds = [...new Set(notes.map(n => n.kind))]

  const render = (n: Note, depth: number): ReactNode => {
    const [inv, color] = INVITATION[n.kind]
    const kids = filtering ? [] : children(n.id)
    const r = n.row
    const can = d.can
    const myEdit = n.kind === 'review' && r.is_mine && d.my_review?.can_edit
    return (
      <div key={n.id} id={n.id} className={`reply ${depth % 2 ? 'depth-even' : 'depth-odd'} ${collapsed[n.id] ? 'collapsed' : ''}`}>
        <button className="collapse-link" title={collapsed[n.id] ? 'Expand' : 'Collapse'} onClick={() => setCollapsed({ ...collapsed, [n.id]: !collapsed[n.id] })}>
          {collapsed[n.id] ? '[+]' : '[−]'}
        </button>
        <div className="heading">
          <h4>{n.title} {n.q && <Q id={n.q} />}</h4>
        </div>
        <div className="subheading">
          <span><span className="invitation-chip" style={{ background: color }}>{inv}</span>by <span className="signatures">{n.signature}</span>{n.identity && <span className="muted"> ({n.identity})</span>}</span>
          <span>{fmtDateTime(n.date)}{n.modified && n.modified !== n.date && fmtDateTime(n.modified) !== fmtDateTime(n.date) ? ` (modified: ${fmtDateTime(n.modified)})` : ''}</span>
          <span>&#128065; {n.readers.join(', ')}</span>
          {n.kind === 'review' && r.on_time !== undefined && r.status === 'submitted' && <span>{r.on_time ? 'submitted on time' : 'submitted late'}</span>}
        </div>
        <div className="note-content-container">
          <NoteContent fields={n.fields} />
          {n.kind === 'review' && (r.scores as Row[]).length > 0 && <span className="small muted">Criterion scores <Q id="F3" /></span>}
          {n.privateFields && (
            <div className="private-contents">
              <div className="small muted">&#128065; {n.privateFields.readers.join(', ')}</div>
              <NoteContent fields={n.privateFields.fields} />
            </div>
          )}
          <div className="reply-buttons">
            {myEdit && <button className="btn xs default" onClick={() => setEditor({ kind: 'review' })}>Edit</button>}
            {n.kind === 'review' && r.status === 'submitted' && can.rebut && <button className="btn xs default" onClick={() => setEditor({ kind: 'rebuttal', reviewId: r.review_id })}>Rebuttal</button>}
            {n.kind === 'review' && r.status === 'submitted' && can.rate && <button className="btn xs default" onClick={() => setEditor({ kind: 'rating', review: r })}>{r.quality ? 'Edit Review Rating' : 'Review Rating'}</button>}
            {n.kind === 'comment' && can.comment && <button className="btn xs default" onClick={() => setEditor({ kind: 'reply_comment', parent: r.post_no })}>Reply</button>}
            {n.kind === 'meta_review' && can.meta_review && <button className="btn xs default" onClick={() => setEditor({ kind: 'meta_review' })}>Edit</button>}
            {n.kind === 'decision' && can.decide && <button className="btn xs default" onClick={() => setEditor({ kind: 'decision' })}>Edit</button>}
          </div>
          {editor?.kind === 'rebuttal' && n.kind === 'review' && editor.reviewId === r.review_id && <RebuttalEditor reviewId={r.review_id} label={n.signature} onCancel={close} onDone={done} />}
          {editor?.kind === 'rating' && n.kind === 'review' && editor.review.review_id === r.review_id && <RatingEditor review={r} label={n.signature} onCancel={close} onDone={done} />}
          {editor?.kind === 'reply_comment' && n.kind === 'comment' && editor.parent === r.post_no && <CommentEditor d={d} parent={r.post_no} onCancel={close} onDone={done} />}
        </div>
        {kids.length > 0 && <div className="note-replies">{kids.map(k => render(k, depth + 1))}</div>}
      </div>
    )
  }

  if (notes.length === 0) return <p className="empty" style={{ marginTop: '1rem' }}>No replies yet.</p>
  return (
    <>
      <div className="filter-controls">
        <select value={type} onChange={e => setType(e.target.value)} aria-label="Filter by reply type">
          <option value="">Filter by reply type...</option>
          {kinds.map(k => <option key={k} value={k}>{INVITATION[k][0]}</option>)}
        </select>
        <select value={author} onChange={e => setAuthor(e.target.value)} aria-label="Filter by author">
          <option value="">Filter by author...</option>
          {signatures.map(s => <option key={s}>{s}</option>)}
        </select>
        <input placeholder="Search keywords..." value={term} onChange={e => setTerm(e.target.value)} aria-label="Search keywords" />
        <select value={order} onChange={e => setOrder(e.target.value as 'newest' | 'oldest')} aria-label="Sort">
          <option value="newest">Sort: Newest First</option>
          <option value="oldest">Sort: Oldest First</option>
        </select>
        <span className="count">{filtering ? notes.filter(matches).length : notes.length} / {notes.length} replies shown</span>
      </div>
      <div className="reply-list">{roots.map(n => render(n, 0))}</div>
    </>
  )
}

// The program chairs' panel: assignment status, conflicts and the assignment tools (D1-D6) --------------

function ChairPanel({ d, showAssign, setShowAssign, reload }: { d: Row; showAssign: boolean; setShowAssign: (b: boolean) => void; reload: () => void }) {
  const ch = d.chair
  return (
    <div className="well" style={{ marginTop: '.75rem' }}>
      <div className="spread">
        <b style={{ color: 'var(--ink)' }}>{d.viewer.is_chair ? 'Program Chairs' : 'Area Chair'} only</b>
        {d.viewer.is_chair && d.can.assign && (
          <button className="btn xs default" onClick={() => setShowAssign(!showAssign)}>{showAssign ? 'Hide' : 'Edit'} Paper Assignments</button>
        )}
      </div>
      <NoteContent fields={[
        ['Status', cap(ch.raw_status)],
        ['Average Rating', `${fmtScore(ch.avg_score)} (kept up to date by the trigger review_update_avg)`],
        ['Area Chair', ch.area_chair ?? 'not assigned'],
        ['Reviewers', (ch.assigned as Row[]).length === 0 ? `none yet (${ch.min_reviewers} needed)`
          : `${(ch.assigned as Row[]).map(a => `${a.anon_label}: ${a.name} (${a.review_status})`).join('; ')} (${ch.min_reviewers} needed)`],
        ['Conflicts', (ch.conflicts as Row[]).map(x => `${x.reviewer} (${x.source}${x.reason ? `: ${x.reason}` : ''})`).join('; ') || 'none recorded'],
      ]} />
      {showAssign && <div style={{ marginTop: '.75rem' }}><AssignPaper paperId={d.paper.paper_id} canAssign={d.can.assign} onChange={reload} /></div>}
    </div>
  )
}

// Editors ---------------------------------------------------------------------------------------------------

function EditorFrame({ title, readers, q, busy, submitLabel = 'Submit', extra, onSubmit, onCancel, children }: {
  title: string; readers: string; q?: string; busy: boolean; submitLabel?: string; extra?: ReactNode
  onSubmit: (e: FormEvent) => void; onCancel: () => void; children: ReactNode
}) {
  return (
    <form className="note-editor" onSubmit={onSubmit}>
      <h4 className="title">{title} {q && <Q id={q} />}</h4>
      {children}
      <div className="readers">Readers: {readers}</div>
      <div className="actions">
        <button className="btn" disabled={busy}>{submitLabel}</button>
        {extra}
        <button type="button" className="btn default" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  )
}

function ReviewEditor({ d, onCancel, onDone }: { d: Row; onCancel: () => void; onDone: () => void }) {
  const mr = d.my_review
  const r = mr.review ?? {}
  const submitted = r.status === 'submitted'
  const [form, setForm] = useState({
    summary: r.summary ?? '', strengths: r.strengths ?? '', weaknesses: r.weaknesses ?? '', questions: r.questions ?? '',
    overall_rating: r.overall_rating?.toString() ?? '', confidence: r.confidence?.toString() ?? '', confidential_comments: r.confidential_comments ?? '',
  })
  const [scores, setScores] = useState<Record<number, string>>(() =>
    Object.fromEntries((mr.criteria as Row[]).map(c => [c.criterion_no, c.score?.toString() ?? ''])))
  const { busy, run } = useAction()
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value })

  async function save(submit: boolean) {
    let avg: unknown
    const ok = await run(async () => {
      // E4-E7 save the review and its scores; E8, E9 submit; the response is E10
      const res = await api.put(`/papers/${d.paper.paper_id}/review`, {
        ...form,
        overall_rating: form.overall_rating ? Number(form.overall_rating) : null,
        confidence: form.confidence ? Number(form.confidence) : null,
        scores: Object.entries(scores).filter(([, s]) => s !== '').map(([criterion_no, score]) => ({ criterion_no: Number(criterion_no), score: Number(score) })),
        submit,
      })
      avg = res.avg_score
    })
    if (ok) {
      toast(submit || submitted ? `Your Official Review was posted. The paper's average rating is now ${fmtScore(avg)}.` : 'Your draft was saved.')
      onDone()
    }
  }

  return (
    <EditorFrame title={`Submission${d.paper.paper_id} Official Review by Reviewer ${mr.anon_label}`} q="E2–E9"
      readers="Program Chairs, Area Chairs, Reviewers Submitted, Authors (from the rebuttal phase on); the confidential comments only to the chairs"
      busy={busy} submitLabel={submitted ? 'Save' : 'Submit'}
      extra={!submitted && <button type="button" className="btn default" disabled={busy} onClick={() => save(false)}>Save Draft</button>}
      onSubmit={e => { e.preventDefault(); save(!submitted) }} onCancel={onCancel}>
      <p className="small" style={{ color: 'var(--red)' }}>* denotes a required field. Due {fmtDateTime(mr.due_date)}.</p>
      <EditorField title="Summary" required desc="Briefly summarize the paper and its contributions.">
        <textarea required value={form.summary} onChange={set('summary')} />
      </EditorField>
      <EditorField title="Strengths" desc="The strengths of the paper: originality, quality, clarity and significance.">
        <textarea value={form.strengths} onChange={set('strengths')} />
      </EditorField>
      <EditorField title="Weaknesses" desc="The weaknesses of the paper, as constructively as you can.">
        <textarea value={form.weaknesses} onChange={set('weaknesses')} />
      </EditorField>
      <EditorField title="Questions" desc="Questions and suggestions for the authors; their answers can change your opinion.">
        <textarea value={form.questions} onChange={set('questions')} />
      </EditorField>
      {(mr.criteria as Row[]).map(c => (
        <EditorField key={c.criterion_no} title={c.name} required q="E3" desc={`${c.description ? String(c.description).replace(/[.\s]*$/, '. ') : ''}Score from ${c.min_score} to ${c.max_score}.`}>
          <select required value={scores[c.criterion_no]} onChange={e => setScores({ ...scores, [c.criterion_no]: e.target.value })}>
            <option value="">Select a score</option>
            {Array.from({ length: c.max_score - c.min_score + 1 }, (_, i) => c.min_score + i).map(n => <option key={n} value={n}>{n}</option>)}
          </select>
        </EditorField>
      ))}
      <EditorField title="Rating" required desc="Your overall recommendation for this paper.">
        <select required value={form.overall_rating} onChange={set('overall_rating')}>
          <option value="">Select a rating</option>
          {RATING_LABELS.slice(1).map((l, i) => <option key={i} value={i + 1}>{l}</option>)}
        </select>
      </EditorField>
      <EditorField title="Confidence" required desc="How confident are you in your assessment?">
        <select required value={form.confidence} onChange={set('confidence')}>
          <option value="">Select a confidence</option>
          {CONFIDENCE_LABELS.slice(1).map((l, i) => <option key={i} value={i + 1}>{l}</option>)}
        </select>
      </EditorField>
      <EditorField title="Confidential Comments To Program Chairs" desc="Only the program chairs and the area chair see these; the authors never do.">
        <textarea value={form.confidential_comments} onChange={set('confidential_comments')} />
      </EditorField>
    </EditorFrame>
  )
}

function CommentEditor({ d, parent, onCancel, onDone }: { d: Row; parent?: number; onCancel: () => void; onDone: () => void }) {
  const [text, setText] = useState('')
  const [visibility, setVisibility] = useState('reviewers')
  const { busy, run } = useAction()
  return (
    <EditorFrame title={`${parent ? 'Reply to Official Comment' : 'Official Comment'} on Submission${d.paper.paper_id}`}
      readers={visibility === 'chairs_only' ? 'Program Chairs, Area Chairs' : 'Program Chairs, Area Chairs, Reviewers (anonymous to each other)'}
      busy={busy} onCancel={onCancel}
      onSubmit={async e => {
        e.preventDefault()
        if (await run(() => api.post(`/papers/${d.paper.paper_id}/discussion`, { content: text, parent_post_no: parent ?? null, visibility }), 'Your comment was posted.')) onDone()
      }}>
      <EditorField title="Comment" required desc="The authors do not see the discussion.">
        <textarea required value={text} onChange={e => setText(e.target.value)} />
      </EditorField>
      {d.can.comment_chairs_only && (
        <EditorField title="Readers" desc="Who can read this comment.">
          <select value={visibility} onChange={e => setVisibility(e.target.value)}>
            <option value="reviewers">Program Chairs, Area Chairs, Reviewers</option>
            <option value="chairs_only">Program Chairs, Area Chairs</option>
          </select>
        </EditorField>
      )}
    </EditorFrame>
  )
}

function RebuttalEditor({ reviewId, label, onCancel, onDone }: { reviewId: number; label: string; onCancel: () => void; onDone: () => void }) {
  const [text, setText] = useState('')
  const { busy, run } = useAction()
  return (
    <EditorFrame title={`Rebuttal to ${label}`} readers="Program Chairs, Area Chairs, Reviewers, Authors" busy={busy} onCancel={onCancel}
      onSubmit={async e => {
        e.preventDefault()
        if (await run(() => api.post(`/reviews/${reviewId}/rebuttals`, { content: text }), 'Your rebuttal was posted.')) onDone()
      }}>
      <EditorField title="Rebuttal" required desc="Answer the review. You can post rebuttals until the rebuttal phase ends.">
        <textarea required rows={6} value={text} onChange={e => setText(e.target.value)} />
      </EditorField>
    </EditorFrame>
  )
}

function RatingEditor({ review, label, onCancel, onDone }: { review: Row; label: string; onCancel: () => void; onDone: () => void }) {
  const [rating, setRating] = useState(review.quality?.rating?.toString() ?? '')
  const [comment, setComment] = useState(review.quality?.comment ?? '')
  const { busy, run } = useAction()
  return (
    <EditorFrame title={`Rating of the Official Review by ${label}`} q="X14" readers="Program Chairs, Area Chairs" busy={busy} onCancel={onCancel}
      onSubmit={async e => {
        e.preventDefault()
        if (await run(() => api.put(`/reviews/${review.review_id}/rating`, { rating: Number(rating), comment }), 'The review rating was saved.')) onDone()
      }}>
      <EditorField title="Review Quality" required desc="How useful is this review? The ratings build the reviewer's track record (Top Reviewers, committee eligibility).">
        <select required value={rating} onChange={e => setRating(e.target.value)}>
          <option value="">Select a rating</option>
          {QUALITY_LABELS.slice(1).map((l, i) => <option key={i} value={i + 1}>{l}</option>)}
        </select>
      </EditorField>
      <EditorField title="Comment"><textarea value={comment} onChange={e => setComment(e.target.value)} /></EditorField>
    </EditorFrame>
  )
}

function MetaReviewEditor({ d, onCancel, onDone }: { d: Row; onCancel: () => void; onDone: () => void }) {
  const [rec, setRec] = useState(d.meta_review?.recommendation ?? '')
  const [text, setText] = useState(d.meta_review?.justification ?? '')
  const { busy, run } = useAction()
  return (
    <EditorFrame title={`Submission${d.paper.paper_id} Meta Review by Area Chair`} readers="Program Chairs, Area Chairs; the authors when the decisions are released" busy={busy} onCancel={onCancel}
      onSubmit={async e => {
        e.preventDefault()
        if (await run(() => api.put(`/papers/${d.paper.paper_id}/meta-review`, { recommendation: rec, justification: text }), 'The meta review was saved.')) onDone()
      }}>
      <EditorField title="Metareview" required desc="Summarize the reviews and the discussion, and justify your recommendation.">
        <textarea required rows={6} value={text} onChange={e => setText(e.target.value)} />
      </EditorField>
      <EditorField title="Recommendation" required>
        <select required value={rec} onChange={e => setRec(e.target.value)}>
          <option value="">Select a recommendation</option>
          {RECOMMENDATIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </EditorField>
    </EditorFrame>
  )
}

function DecisionEditor({ d, onCancel, onDone }: { d: Row; onCancel: () => void; onDone: () => void }) {
  const current = d.decision ? (d.decision.decision === 'accept' ? `accept:${d.decision.presentation_type}` : 'reject') : ''
  const [value, setValue] = useState(current)
  const { busy, run } = useAction()
  return (
    <EditorFrame title={`Submission${d.paper.paper_id} Paper Decision`} readers="Program Chairs, Area Chairs; the authors when the decisions are released"
      busy={busy} onCancel={onCancel}
      onSubmit={async e => {
        e.preventDefault()
        const [decision, presentation_type] = value.split(':')
        if (await run(() => api.post(`/papers/${d.paper.paper_id}/decision`, { decision, presentation_type }), 'The decision was saved.')) onDone()
      }}>
      {d.meta_review && <p className="small">The area chair recommends <b>{RECOMMENDATIONS.find(x => x[0] === d.meta_review.recommendation)?.[1]}</b>.</p>}
      <EditorField title="Decision" required>
        <select required value={value} onChange={e => setValue(e.target.value)}>
          <option value="">Select a decision</option>
          {DECISIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </EditorField>
    </EditorFrame>
  )
}

function RevisionEditor({ d, onCancel, onDone }: { d: Row; onCancel: () => void; onDone: () => void }) {
  const p = d.paper
  const [title, setTitle] = useState(p.title)
  const [abstract, setAbstract] = useState(p.abstract)
  const [keywords, setKeywords] = useState((p.keywords as string[]).join(', '))
  const [file, setFile] = useState<File | null>(null)
  const [email, setEmail] = useState('')
  const { busy, run } = useAction()
  useEffect(() => { setTitle(p.title); setAbstract(p.abstract) }, [p.title, p.abstract])

  return (
    <EditorFrame title={`${venueName(d.conference)} Submission Revision`} q="B12–B15" readers="Program Chairs, Area Chairs, Reviewers, Authors" busy={busy} onCancel={onCancel}
      onSubmit={async e => {
        e.preventDefault()
        const ok = await run(async () => {
          await api.put(`/papers/${p.paper_id}`, { title, abstract, keywords: keywords.split(',').map(k => k.trim()).filter(Boolean) })   // B14
          if (file) {
            const f = new FormData(); f.set('file', file)
            await api.upload(`/papers/${p.paper_id}/versions`, f)   // B13
          }
        }, 'Your revision was posted.')
        if (ok) onDone()
      }}>
      <EditorField title="Title" required><input required value={title} onChange={e => setTitle(e.target.value)} /></EditorField>
      <EditorField title="Authors" q="B15" desc="Add a co-author by e-mail or remove one. The corresponding author cannot be removed.">
        <table><tbody>{(p.authors as Row[]).map(a => (
          <tr key={a.author_id}>
            <td>{a.name}{a.is_corresponding ? <span className="muted small"> (corresponding)</span> : null}</td>
            <td className="actions">{!a.is_corresponding && (
              <button type="button" className="btn link" disabled={busy} onClick={() => run(() => api.del(`/papers/${p.paper_id}/authors/${a.author_id}`), 'Co-author removed.').then(ok => ok && onDone())}>&#10005;</button>
            )}</td>
          </tr>
        ))}</tbody></table>
        <div className="row" style={{ marginTop: '.375rem' }}>
          <input style={{ maxWidth: 320 }} type="email" placeholder="Enter an e-mail to add an author" value={email} onChange={e => setEmail(e.target.value)} />
          <button type="button" className="btn default" disabled={!email || busy}
            onClick={() => run(() => api.post(`/papers/${p.paper_id}/authors`, { email }), 'Co-author added.').then(ok => ok && onDone())}>Add</button>
        </div>
      </EditorField>
      <EditorField title="Keywords" required desc="Comma separated list of keywords."><input required value={keywords} onChange={e => setKeywords(e.target.value)} /></EditorField>
      <EditorField title="Abstract" required><textarea required rows={6} value={abstract} onChange={e => setAbstract(e.target.value)} /></EditorField>
      <EditorField title="Pdf" desc="Upload a new version (optional). Maximum file size 20 MB.">
        <input type="file" accept="application/pdf,.pdf" onChange={e => setFile(e.target.files?.[0] ?? null)} />
      </EditorField>
    </EditorFrame>
  )
}

function UploadEditor({ d, title, onCancel, onDone }: { d: Row; title: string; onCancel: () => void; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null)
  const { busy, run } = useAction()
  return (
    <EditorFrame title={`${venueName(d.conference)} ${title}`} q="B13" readers="Everyone" busy={busy} onCancel={onCancel}
      onSubmit={async e => {
        e.preventDefault()
        if (!file) return toast('Please choose a PDF.', 'error')
        const f = new FormData(); f.set('file', file)
        if (await run(() => api.upload(`/papers/${d.paper.paper_id}/versions`, f), 'The camera-ready version was uploaded.')) onDone()
      }}>
      <EditorField title="Pdf" required desc={`The final version of the accepted paper, due ${fmtDateTime(d.conference.camera_ready_deadline)}.`}>
        <input type="file" accept="application/pdf,.pdf" onChange={e => setFile(e.target.files?.[0] ?? null)} />
      </EditorField>
    </EditorFrame>
  )
}

function ConfirmEditor({ title, confirm, path, q, onCancel, onDone }: { title: string; confirm: string; path: string; q?: string; onCancel: () => void; onDone: () => void }) {
  const [checked, setChecked] = useState(false)
  const { busy, run } = useAction()
  return (
    <EditorFrame title={title} q={q} readers="Program Chairs, Area Chairs, Reviewers, Authors" busy={busy || !checked} onCancel={onCancel}
      onSubmit={async e => {
        e.preventDefault()
        if (await run(() => api.post(path), 'Done.')) onDone()
      }}>
      <EditorField title="Confirmation" required>
        <label className="check"><input type="checkbox" checked={checked} onChange={e => setChecked(e.target.checked)} /> {confirm}</label>
      </EditorField>
    </EditorFrame>
  )
}

