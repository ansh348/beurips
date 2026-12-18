import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, openPdf, type Row } from '../api'
import {
  DueDate, Loaded, NoteContent, PdfIcon, PhaseSteps, Q, RATING_LABELS, RECOMMENDATIONS, cap, fmtDate, fmtDateTime, fmtRange,
  fmtScore, forumLink, groupLink, profileLink, toast, useBanner, useLoad, useTitle, venueLabel, venueName,
} from '../ui'
import ChairConsole from './ChairConsole'
import SubmissionEditor from './SubmitPaper'
import { ProgramView } from './Program'

/** /group?id=3 is a venue's homepage; /group?id=3/Reviewers (Authors, Area_Chairs, Program_Chairs) its consoles. */
export default function Group() {
  const [params] = useSearchParams()
  const [confId, role] = (params.get('id') ?? '').split('/')
  if (!/^\d+$/.test(confId)) return <div className="alert error">The group "{params.get('id')}" does not exist.</div>
  switch (role) {
    case undefined: case '': return <Venue confId={confId} />
    case 'Program_Chairs': return <ChairConsole confId={confId} />
    case 'Area_Chairs': return <AreaChairConsole confId={confId} />
    case 'Reviewers': return <ReviewerConsole confId={confId} />
    case 'Authors': return <AuthorConsole confId={confId} />
    default: return <div className="alert error">The group "{params.get('id')}" does not exist.</div>
  }
}

// Venue homepage ------------------------------------------------------------------------------------

function Venue({ confId }: { confId: string }) {
  const [params, setParams] = useSearchParams()
  // A3, A4  the conference, its research areas and its open tracks
  const state = useLoad(() => api.get(`/conferences/${confId}`), [confId])
  const accepted = useLoad<Row[]>(() => api.get(`/conferences/${confId}/accepted`), [confId])
  const [submitting, setSubmitting] = useState(params.get('submit') === '1')

  return (
    <Loaded state={state}>
      {d => {
        const c = d.conference
        const roles: string[] = d.my_roles
        const papers = accepted.data ?? []
        const types = ['oral', 'spotlight', 'poster'].filter(t => papers.some(p => p.presentation_type === t))
        const tabs: [string, string][] = [
          ...types.map(t => [t, `Accept (${cap(t)})`] as [string, string]),
          ...(['program', 'completed'].includes(c.phase) ? [['program', 'Program'] as [string, string]] : []),
          ['info', 'Venue Information'],
          ...(roles.length > 0 ? [['consoles', 'Your Consoles'] as [string, string]] : []),
        ]
        const tab = params.get('tab') ?? (types[0] ?? (roles.length > 0 ? 'consoles' : 'info'))
        const atLimit = d.my_submissions >= c.max_submissions_per_author
        return (
          <div>
            <VenueTitle title={venueName(c)} />
            <header className="or-header">
              <h1>{venueName(c)}</h1>
              <h3>{c.name}</h3>
              <div className="meta">
                <span><span className="ico">&#128205;</span>{c.location}</span>
                <span><span className="ico">&#128197;</span>{fmtRange(c.start_date, c.end_date)}</span>
                {d.chairs[0] && <span><span className="ico">&#9993;</span>{d.chairs[0].email}</span>}
              </div>
              <div className="description">
                {c.description && <p className="pre">{c.description}</p>}
                <p>
                  <b>Submission Deadline:</b> {fmtDateTime(c.submission_deadline)} &nbsp;·&nbsp; <b>Review Deadline:</b> {fmtDateTime(c.review_deadline)}
                  &nbsp;·&nbsp; <b>Rebuttal:</b> {fmtDate(c.rebuttal_start)} – {fmtDate(c.rebuttal_end)}
                  &nbsp;·&nbsp; <b>Decisions:</b> {fmtDateTime(c.decision_date)} &nbsp;·&nbsp; <b>Camera Ready:</b> {fmtDateTime(c.camera_ready_deadline)}
                </p>
                <p className="muted">
                  {cap(c.review_mode)} review · at most {c.max_submissions_per_author} submissions per author · at least {c.min_reviewers_per_paper} reviews per paper
                  {c.research_areas && <> · {c.research_areas}</>}
                </p>
              </div>
            </header>

            {d.open_tracks.length > 0 && !submitting && (
              <div style={{ margin: '0 0 1.25rem' }}>
                <button className="btn" onClick={() => setSubmitting(true)}>{venueName(c)} Submission</button> <Q id="A4" />
                {atLimit && <span className="small muted" style={{ marginLeft: '.75rem' }}>You already have {d.my_submissions} submissions, the limit of this venue.</span>}
              </div>
            )}
            {submitting && d.open_tracks.length > 0 && <div style={{ marginBottom: '1.25rem' }}><SubmissionEditor d={d} onCancel={() => setSubmitting(false)} /></div>}

            <div className="nav-tabs" role="tablist">
              {tabs.map(([k, label]) => (
                <a key={k} role="tab" className={tab === k ? 'active' : ''} onClick={() => setParams({ id: confId, tab: k })}>
                  {label}{types.includes(k) && <span className="badge">{papers.filter(p => p.presentation_type === k).length}</span>}
                </a>
              ))}
            </div>

            {types.includes(tab) && <SubmissionList papers={papers.filter(p => p.presentation_type === tab)} venue={c} />}
            {tab === 'program' && <ProgramView confId={confId} />}
            {tab === 'info' && <VenueInformation d={d} />}
            {tab === 'consoles' && (
              <ul className="submissions-list">
                {roles.includes('program chair') && <li><Link to={groupLink(confId, 'Program_Chairs')}>Program Chairs Console</Link></li>}
                {roles.includes('area chair') && <li><Link to={groupLink(confId, 'Area_Chairs')}>Area Chair Console</Link></li>}
                {roles.includes('reviewer') && <li><Link to={groupLink(confId, 'Reviewers')}>Reviewer Console</Link></li>}
                {roles.includes('author') && <li><Link to={groupLink(confId, 'Authors')}>Author Console</Link></li>}
              </ul>
            )}
          </div>
        )
      }}
    </Loaded>
  )
}

function VenueTitle({ title }: { title: string }) {
  useTitle(title)
  return null
}

function SubmissionList({ papers, venue }: { papers: Row[]; venue: Row }) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<Record<number, boolean>>({})
  const shown = papers.filter(p => `${p.title} ${p.authors} ${p.keywords}`.toLowerCase().includes(q.toLowerCase()))
  return (
    <div>
      <input style={{ maxWidth: 520, marginBottom: '.75rem' }} placeholder="Search by paper title and metadata" value={q} onChange={e => setQ(e.target.value)} />
      <ul className="submissions-list">
        {shown.map(p => {
          const ids = String(p.author_ids ?? '').split(',')
          return (
            <li key={p.paper_id} className="note">
              <h4>
                <Link to={forumLink(p.paper_id)}>{p.title}</Link>
                <a className="pdf-link" href="#" title="Download PDF" onClick={e => { e.preventDefault(); openPdf(p.paper_id, p.latest_version).catch(err => toast(err.message, 'error')) }}><PdfIcon /></a>
              </h4>
              <div className="note-authors">
                {String(p.authors).split(', ').map((name, i) => (
                  <span key={i}>{i > 0 && ', '}<Link to={profileLink(ids[i])}>{name}</Link></span>
                ))}
              </div>
              <div className="note-meta-info">
                <span>Published: {fmtDate(p.submitted_at)}, Last Modified: {fmtDate(p.last_modified)}</span>
                <span>{venueLabel(venue, 'accepted', p.presentation_type)}</span>
                <span>Readers: Everyone</span>
                <a className="details-toggle" href="#" onClick={e => { e.preventDefault(); setOpen({ ...open, [p.paper_id]: !open[p.paper_id] }) }}>
                  {open[p.paper_id] ? 'Hide details' : 'Show details'}
                </a>
              </div>
              {open[p.paper_id] && <NoteContent fields={[['Keywords', p.keywords], ['Track', p.track], ['Abstract', p.abstract]]} />}
            </li>
          )
        })}
        {shown.length === 0 && <li className="empty">No papers match your search.</li>}
      </ul>
    </div>
  )
}

function VenueInformation({ d }: { d: Row }) {
  const c = d.conference
  return (
    <div className="cols">
      <div className="stack">
        <section>
          <h4>Tracks <Q id="A4" /></h4>
          <table>
            <thead><tr><th>Track</th><th>Host department</th><th>Submission deadline</th></tr></thead>
            <tbody>{d.tracks.map((t: Row) => (
              <tr key={t.track_no}><td><b>{t.name}</b><div className="small muted">{t.description}</div></td><td>{t.host_department}</td><td className="nowrap">{fmtDateTime(t.deadline)}</td></tr>
            ))}</tbody>
          </table>
        </section>
        <section>
          <h4>Review criteria</h4>
          <NoteContent fields={d.criteria.map((r: Row) => [r.name, `${r.description ?? ''} (scored ${r.min_score} to ${r.max_score})`])} />
        </section>
      </div>
      <div className="stack">
        <section>
          <h4>Phase <Q id="A3" /></h4>
          <PhaseSteps phase={c.phase} />
        </section>
        <section>
          <h4>Program Chairs</h4>
          {d.chairs.map((ch: Row) => (
            <div key={ch.user_id} style={{ marginBottom: '.375rem' }}>
              <Link to={profileLink(ch.user_id)}>{ch.first_name} {ch.last_name}</Link>{ch.is_general_chair ? <span className="muted small"> (General Chair)</span> : null}
              <div className="small muted">{ch.affiliation}</div>
            </div>
          ))}
        </section>
        <section>
          <h4>Committee rules</h4>
          <NoteContent fields={[
            ['Reviewers', `at least ${c.min_pubs_reviewer} verified publication(s)`],
            ['Area chairs', `at least ${c.min_reviews_ac} review(s) written, average quality ${c.min_quality_ac} or more`],
            ['Reviewer load', `at most ${c.max_papers_per_reviewer} papers`],
          ]} />
        </section>
      </div>
    </div>
  )
}

// Consoles ----------------------------------------------------------------------------------------------

function ConsoleFrame({ confId, title, instructions, children }: { confId: string; title: string; instructions: string; children: (c: Row) => React.ReactNode }) {
  const state = useLoad(() => api.get(`/conferences/${confId}`), [confId])
  return (
    <Loaded state={state}>
      {d => <ConsoleBody c={d.conference} confId={confId} title={title} instructions={instructions}>{children(d.conference)}</ConsoleBody>}
    </Loaded>
  )
}

function ConsoleBody({ c, confId, title, instructions, children }: { c: Row; confId: string; title: string; instructions: string; children: React.ReactNode }) {
  const full = `${venueName(c)} ${title}`
  useTitle(full)
  useBanner({ to: groupLink(confId), label: `Go to ${venueName(c)} homepage` })
  return (
    <div>
      <header className="or-header">
        <h1>{full}</h1>
        <div className="description"><p className="muted">{instructions}</p></div>
      </header>
      {children}
    </div>
  )
}

function ConsoleTabs({ tabs }: { tabs: [string, string][] }) {
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') ?? tabs[0][0]
  return (
    <div className="nav-tabs" role="tablist">
      {tabs.map(([k, label]) => (
        <a key={k} className={tab === k ? 'active' : ''} onClick={() => setParams({ id: params.get('id') ?? '', tab: k })}>{label}</a>
      ))}
    </div>
  )
}

function AuthorConsole({ confId }: { confId: string }) {
  // B10  My Papers, with the decision hidden until it is released (F1)
  const mine = useLoad<Row[]>(() => api.get('/papers/mine'))
  return (
    <ConsoleFrame confId={confId} title="Author Console"
      instructions="Your submissions to this venue. Open a paper's forum to revise it before the deadline, read its reviews, post a rebuttal or upload the camera-ready version.">
      {c => (
        <>
          <ConsoleTabs tabs={[['papers', 'Your Submissions']]} />
          <Loaded state={mine}>
            {rows => {
              const papers = rows.filter(r => String(r.conf_id) === confId)
              return papers.length === 0 ? <p className="empty">You have no submissions to this venue.</p> : (
                <table className="console">
                  <thead><tr><th>#</th><th>Paper Summary <Q id="B10" /></th><th>Reviews <Q id="F2" /></th><th>Status <Q id="F1" /></th></tr></thead>
                  <tbody>{papers.map(p => (
                    <tr key={p.paper_id}>
                      <td className="num">{p.paper_id}</td>
                      <td className="note">
                        <h4><Link to={forumLink(p.paper_id)}>{p.title}</Link></h4>
                        <div className="note-meta-info"><span>{p.track} track</span><span>Submission deadline {fmtDateTime(p.deadline)}</span><span>Latest version v{p.latest_version}</span></div>
                      </td>
                      <td className="progress-line">
                        {p.reviews_available > 0
                          ? <><b>{p.reviews_available}</b> review{p.reviews_available > 1 ? 's' : ''} available. <Link to={forumLink(p.paper_id)}>Read the reviews</Link></>
                          : <span className="muted">No reviews released yet.</span>}
                      </td>
                      <td><strong className="label" style={{ color: 'var(--red)' }}>{venueLabel(c, p.status === 'under review' ? 'submitted' : p.status)}</strong></td>
                    </tr>
                  ))}</tbody>
                </table>
              )
            }}
          </Loaded>
        </>
      )}
    </ConsoleFrame>
  )
}

function ReviewerConsole({ confId }: { confId: string }) {
  const [params] = useSearchParams()
  // E1  My Reviews
  const mine = useLoad<Row[]>(() => api.get('/reviews/mine'))
  const tab = params.get('tab') ?? 'assigned'
  return (
    <ConsoleFrame confId={confId} title="Reviewer Console"
      instructions="Your assigned papers. Bid on papers while bidding is open, then write an Official Review for every assigned paper before the deadline. Reviews stay anonymous: authors and other reviewers see you as Reviewer A, B, C...">
      {c => (
        <>
          <ConsoleTabs tabs={[['assigned', 'Assigned Papers'], ['tasks', 'Reviewer Tasks']]} />
          <Loaded state={mine}>
            {rows => {
              const papers = rows.filter(r => String(r.conf_id) === confId)
              if (tab === 'tasks') return (
                <ul className="task-list">
                  {c.phase === 'bidding' && (
                    <li><h4><Link to={`/invitation?id=${confId}/Reviewers/-/Bid`}>Reviewer Bid</Link> <DueDate due={c.review_deadline} /></h4>
                      <div className="parent-title">Bid on the papers of your tracks and declare conflicts of interest. <Q id="C1" /></div></li>
                  )}
                  {papers.map(p => (
                    <li key={p.paper_id} className={p.review_status === 'submitted' ? 'completed' : ''}>
                      <h4><Link to={forumLink(p.paper_id)}>Official Review</Link>{' '}
                        {p.review_status === 'submitted' ? <span className="completed-date">Completed</span> : <DueDate due={p.due_date} />}</h4>
                      <div className="parent-title">Submission {p.paper_id}: {p.title}</div>
                    </li>
                  ))}
                  {papers.length === 0 && c.phase !== 'bidding' && <li className="empty">No tasks.</li>}
                </ul>
              )
              return papers.length === 0 ? (
                <p className="empty">You have no assigned papers in this venue yet.{c.phase === 'bidding' && <> <Link to={`/invitation?id=${confId}/Reviewers/-/Bid`}>Bid on papers</Link>.</>}</p>
              ) : (
                <table className="console">
                  <thead><tr><th>#</th><th>Paper Summary</th><th>Your Ratings <Q id="E1" /></th></tr></thead>
                  <tbody>{papers.map(p => (
                    <tr key={p.paper_id}>
                      <td className="num">{p.paper_id}</td>
                      <td className="note">
                        <h4><Link to={forumLink(p.paper_id)}>{p.title}</Link></h4>
                        <div className="note-meta-info"><span>You are Reviewer {p.anon_label}</span><DueDate due={p.due_date} done={p.review_status === 'submitted'} /></div>
                      </td>
                      <td className="progress-line">
                        {p.review_status === 'submitted' ? (
                          <><NoteContent fields={[['Rating', RATING_LABELS[p.overall_rating]]]} /><Link to={forumLink(p.paper_id)}>Read Review</Link></>
                        ) : (
                          <>{p.review_status === 'draft' && <div className="muted">Draft saved.</div>}<Link to={`${forumLink(p.paper_id)}&invitation=review`}>Submit Official Review</Link></>
                        )}
                      </td>
                    </tr>
                  ))}</tbody>
                </table>
              )
            }}
          </Loaded>
        </>
      )}
    </ConsoleFrame>
  )
}

function AreaChairConsole({ confId }: { confId: string }) {
  const [params] = useSearchParams()
  const state = useLoad(() => api.get(`/conferences/${confId}/ac-console`), [confId])
  const tab = params.get('tab') ?? 'assigned'
  return (
    <ConsoleFrame confId={confId} title="Area Chair Console"
      instructions="The papers you oversee. Follow the reviews, rate each review's quality (it builds the reviewer's track record), lead the discussion and write a meta-review for the program chairs.">
      {() => (
        <>
          <ConsoleTabs tabs={[['assigned', 'Assigned Papers'], ['tasks', 'Area Chair Tasks']]} />
          <Loaded state={state}>
            {d => {
              const papers: Row[] = d.papers
              if (tab === 'tasks') return (
                <ul className="task-list">
                  {papers.map(p => {
                    const unrated = p.reviewers.filter((r: Row) => r.review_status === 'submitted' && !r.quality).length
                    return [
                      <li key={`m${p.paper_id}`} className={p.recommendation ? 'completed' : ''}>
                        <h4><Link to={`${forumLink(p.paper_id)}&invitation=meta_review`}>Meta Review</Link> {p.recommendation && <span className="completed-date">Completed</span>}</h4>
                        <div className="parent-title">Submission {p.paper_id}: {p.title}</div>
                      </li>,
                      <li key={`r${p.paper_id}`} className={unrated === 0 ? 'completed' : ''}>
                        <h4><Link to={forumLink(p.paper_id)}>Review Rating</Link> <span className="completed-date">{unrated === 0 ? 'Completed' : `${unrated} review(s) to rate`}</span> <Q id="X14" /></h4>
                        <div className="parent-title">Submission {p.paper_id}: {p.title}</div>
                      </li>,
                    ]
                  })}
                  {papers.length === 0 && <li className="empty">No tasks.</li>}
                </ul>
              )
              return papers.length === 0 ? <p className="empty">No papers have been assigned to you yet.</p> : (
                <table className="console">
                  <thead><tr><th>#</th><th>Paper Summary</th><th>Review Progress <Q id="X13" /></th><th>Status</th></tr></thead>
                  <tbody>{papers.map(p => {
                    const submitted = p.reviewers.filter((r: Row) => r.review_status === 'submitted')
                    return (
                      <tr key={p.paper_id}>
                        <td className="num">{p.paper_id}</td>
                        <td className="note">
                          <h4><Link to={forumLink(p.paper_id)}>{p.title}</Link></h4>
                          <div className="note-meta-info"><span>{p.track} track</span></div>
                        </td>
                        <td className="progress-line">
                          <div><b>{submitted.length} of {p.assigned}</b> reviews submitted · average rating <b>{fmtScore(p.avg_score)}</b></div>
                          {p.reviewers.map((r: Row) => (
                            <div key={r.anon_label}>
                              <strong className="label">Reviewer {r.anon_label}</strong>{r.name}: {r.review_status === 'submitted'
                                ? <>rating {r.overall_rating}, confidence {r.confidence}{r.quality ? `, quality ${r.quality}/3` : ', not rated yet'}</>
                                : <span className="muted">{r.review_status}</span>}
                            </div>
                          ))}
                        </td>
                        <td className="progress-line">
                          {p.recommendation
                            ? <><NoteContent fields={[['Recommendation', RECOMMENDATIONS.find(x => x[0] === p.recommendation)?.[1]]]} /><Link to={forumLink(p.paper_id)}>Read Meta Review</Link></>
                            : <Link to={`${forumLink(p.paper_id)}&invitation=meta_review`}>Submit Meta Review</Link>}
                        </td>
                      </tr>
                    )
                  })}</tbody>
                </table>
              )
            }}
          </Loaded>
        </>
      )}
    </ConsoleFrame>
  )
}
