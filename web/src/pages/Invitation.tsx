import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, openPdf, type Row } from '../api'
import {
  BID_LEVELS, Loaded, NoteContent, PdfIcon, Q, forumLink, groupLink, toast, useAction, useBanner, useLoad, useTitle, venueName,
} from '../ui'

/** /invitation?id=3/Reviewers/-/Bid is the reviewers' bidding page of venue 3. */
export default function Invitation() {
  const [params] = useSearchParams()
  const id = params.get('id') ?? ''
  const m = /^(\d+)\/Reviewers\/-\/Bid$/.exec(id)
  if (!m) return <div className="alert error">The invitation "{id}" does not exist or has expired.</div>
  return <Bid confId={m[1]} />
}

function Bid({ confId }: { confId: string }) {
  // C1  the papers of my tracks, without author names; C6  the conflicts detected for me
  const state = useLoad(() => api.get(`/conferences/${confId}/bidding`), [confId])
  return <Loaded state={state}>{d => <BidBody d={d} confId={confId} reload={state.reload} />}</Loaded>
}

function BidBody({ d, confId, reload }: { d: Row; confId: string; reload: () => void }) {
  const c = d.conference
  useTitle(`${venueName(c)} Reviewers Bid`)
  useBanner({ to: groupLink(confId, 'Reviewers'), label: `Go to ${venueName(c)} Reviewer Console` })
  const [tab, setTab] = useState('all')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<Record<number, boolean>>({})
  const [conflictFor, setConflictFor] = useState<number | null>(null)
  const [reason, setReason] = useState('')
  const { busy, run } = useAction()

  const papers: Row[] = d.papers
  const byTab = (p: Row) => tab === 'all' || (tab === 'conflicts' ? p.has_conflict : p.my_bid === tab)
  const shown = papers.filter(p => byTab(p) && `${p.title} ${p.abstract} ${p.keywords}`.toLowerCase().includes(q.toLowerCase()))
  const count = (k: string) => papers.filter(p => (k === 'conflicts' ? p.has_conflict : p.my_bid === k)).length

  async function bid(p: Row, level: string) {
    // C2 place or change a bid; C3 clicking the chosen level again removes it
    if (p.my_bid === level) await run(() => api.del(`/papers/${p.paper_id}/bid`))
    else await run(() => api.put(`/papers/${p.paper_id}/bid`, { bid_level: level }))
    reload()
  }

  return (
    <div>
      <header className="or-header">
        <h1>{venueName(c)} Reviewers Bid <Q id="C1" /></h1>
        <div className="description">
          <div className="well">
            <p className="mb0"><b>Instructions:</b> Bid on the papers of your tracks: tell the program chairs how much you would like to review each one.
              Clicking a selected level again removes the bid. Author names are hidden. If you know an author, declare a conflict of interest instead;
              you will not be assigned papers you are in conflict with.</p>
            {!d.can_bid && <p className="mb0" style={{ marginTop: '.375rem', color: 'var(--red)' }}>Bidding is {c.phase === 'submission' ? 'not open yet' : 'closed'}. You can still declare conflicts of interest.</p>}
            <p className="mb0" style={{ marginTop: '.375rem' }}>You have bid on <b>{papers.filter(p => p.my_bid).length}</b> of {papers.length} papers.</p>
          </div>
        </div>
      </header>

      <div className="nav-tabs" role="tablist">
        <a className={tab === 'all' ? 'active' : ''} onClick={() => setTab('all')}>All Papers<span className="badge">{papers.length}</span></a>
        {BID_LEVELS.map(([k, label]) => (
          <a key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{label}<span className="badge">{count(k)}</span></a>
        ))}
        <a className={tab === 'conflicts' ? 'active' : ''} onClick={() => setTab('conflicts')}>Conflicts<span className="badge">{count('conflicts')}</span></a>
      </div>

      {tab === 'conflicts' && (
        <div className="well">
          <b>Conflicts the system found for you <Q id="C6" /></b> (view <code>auto_conflict</code>: earlier co-authorship or the same affiliation):{' '}
          {d.detected_conflicts.length === 0 ? 'none.' : (d.detected_conflicts as Row[]).map(x => `Submission ${x.paper_id} (${x.reason})`).join('; ')}
        </div>
      )}

      <input style={{ maxWidth: 520, marginBottom: '.5rem' }} placeholder="Search by paper title and metadata" value={q} onChange={e => setQ(e.target.value)} />
      <div className="bid-list">
        {shown.length === 0 && <p className="empty">No papers to display.</p>}
        {shown.map(p => (
          <div key={p.paper_id} className="note">
            <h4>
              <Link to={forumLink(p.paper_id)}>{p.title}</Link>
              <a className="pdf-link" href="#" title="Download PDF" onClick={e => { e.preventDefault(); openLatest(p.paper_id) }}><PdfIcon /></a>
            </h4>
            <div className="note-meta-info">
              <span>Submission {p.paper_id}</span><span>{p.track} track</span><span>Anonymous authors</span>
              <a className="details-toggle" href="#" onClick={e => { e.preventDefault(); setOpen({ ...open, [p.paper_id]: !open[p.paper_id] }) }}>{open[p.paper_id] ? 'Hide details' : 'Show details'}</a>
            </div>
            {open[p.paper_id] && <NoteContent fields={[['Keywords', p.keywords], ['Abstract', p.abstract]]} />}
            <div className="bid-controls">
              {p.has_conflict ? (
                <>
                  <span className="badge bad">Conflict of interest</span>
                  {p.declared_reason
                    ? <><span className="small muted">You declared: {p.declared_reason}</span>
                      <button className="btn xs default" disabled={busy} onClick={() => run(() => api.del(`/papers/${p.paper_id}/conflict`), 'Conflict withdrawn.').then(reload)}>Withdraw conflict</button><Q id="C5" /></>
                    : <span className="small muted">Detected by the system or recorded by the chairs.</span>}
                </>
              ) : (
                <>
                  {d.can_bid && (
                    <div className="btn-group" role="group" aria-label="Bid">
                      {BID_LEVELS.map(([k, label]) => (
                        <button key={k} className={`btn sm default ${p.my_bid === k ? 'active' : ''}`} disabled={busy} onClick={() => bid(p, k)}>{label}</button>
                      ))}
                    </div>
                  )}
                  {d.can_bid && <Q id="C2" />}
                  <button className="btn link small" onClick={() => { setConflictFor(p.paper_id); setReason('') }}>Declare a conflict of interest</button>
                </>
              )}
            </div>
            {conflictFor === p.paper_id && (
              <div className="row" style={{ marginTop: '.5rem' }}>
                <input placeholder="Reason, e.g. a co-author is my former student" value={reason} onChange={e => setReason(e.target.value)} style={{ maxWidth: 420 }} />
                <button className="btn sm" disabled={!reason.trim() || busy} onClick={async () => {
                  if (await run(() => api.put(`/papers/${p.paper_id}/conflict`, { reason }), 'Conflict declared.')) { setConflictFor(null); reload() }
                }}>Declare</button>
                <Q id="C4" />
                <button className="btn sm default" onClick={() => setConflictFor(null)}>Cancel</button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

async function openLatest(paperId: number) {
  try {
    const f = await api.get(`/papers/${paperId}/forum`)
    const v = f.paper.versions[0]
    if (!v) throw new Error('This paper has no PDF.')
    await openPdf(paperId, v.version_no)
  } catch (e) {
    toast((e as Error).message, 'error')
  }
}
