import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, type Row } from '../api'
import {
  BID_LEVELS, Card, Empty, Field, Loaded, Page, PhaseBadge, PhaseSteps, Q, Stat, StatusBadge, Tabs, cap, fmtDate, fmtDateTime,
  fmtScore, fmtTime, RECOMMENDATIONS, forumLink, groupLink, profileLink, toast, useAction, useLoad, venueName,
} from '../ui'
import { ConferenceFields, confFormFrom } from './ConferenceForm'

type Tab = 'overview' | 'settings' | 'committee' | 'assign' | 'papers' | 'program'

const NEXT_STEP: Record<string, string> = {
  setup: 'Open the conference for submissions. It needs an administrator\'s approval, at least one track and one review criterion.',
  submission: 'Close submissions and open bidding: committee members bid on the papers in their tracks.',
  bidding: 'Close bidding and start reviewing. Every conflict the system detected is saved (query C7). Assign reviewers before or after.',
  reviewing: 'Close reviewing and open the rebuttal: authors can read the reviews and answer them.',
  rebuttal: 'Close the rebuttal and open the reviewer discussion.',
  discussion: 'Close the discussion and start making decisions.',
  decision: 'Release the decisions to the authors and ask for camera-ready versions. Every paper needs a decision first.',
  camera_ready: 'Publish the program. Accepted papers without a camera-ready version are removed from it.',
  program: 'Mark the conference as completed.',
}

export default function ChairConsole({ confId }: { confId: string }) {
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') as Tab) ?? 'overview'
  const conf = useLoad(() => api.get(`/conferences/${confId}`), [confId])

  return (
    <Loaded state={conf}>
      {d => {
        const c = d.conference
        if (!d.my_roles.includes('program chair')) return <div className="alert error">Only the program chairs of this venue can open the Program Chairs Console.</div>
        return (
          <Page title={`${venueName(c)} Program Chairs Console`} sub={<>{c.name} · <PhaseBadge phase={c.phase} /></>}
            back={{ to: groupLink(confId), label: `Go to ${venueName(c)} homepage` }}>
            <Tabs<Tab> value={tab} onChange={t => setParams({ id: params.get('id') ?? '', tab: t })} tabs={[
              ['overview', 'Overview'], ['papers', 'Paper Status'], ['assign', 'Paper Assignments'],
              ['committee', 'Reviewer & Area Chair Status'], ['program', 'Program'], ['settings', 'Venue Configuration'],
            ]} />
            {tab === 'overview' && <Overview d={d} reload={conf.reload} />}
            {tab === 'settings' && <Settings d={d} reload={conf.reload} />}
            {tab === 'committee' && <Committee d={d} />}
            {tab === 'assign' && <Assign d={d} />}
            {tab === 'papers' && <Papers d={d} />}
            {tab === 'program' && <ProgramTab d={d} />}
          </Page>
        )
      }}
    </Loaded>
  )
}

function Overview({ d, reload }: { d: Row; reload: () => void }) {
  const c = d.conference
  const stats = useLoad(() => api.get(`/conferences/${c.conf_id}/overview`), [c.conf_id, c.phase])
  const { busy, run } = useAction()
  return (
    <>
      <Card title="Phase" hint="The phase decides what everyone can do. Move on when the work of the current phase is done.">
        <PhaseSteps phase={c.phase} />
        {c.phase === 'setup' && (
          <div className={`alert ${c.approval_decision === 'approved' ? 'ok' : c.approval_decision === 'rejected' ? 'error' : 'warn'}`} style={{ marginTop: 12 }}>
            {c.approval_decision === 'approved' ? `Approved by an administrator on ${fmtDate(c.approval_decided_at)}.`
              : c.approval_decision === 'rejected' ? 'An administrator rejected this conference.'
                : 'Waiting for an administrator to approve the conference.'}
          </div>
        )}
        {c.phase === 'camera_ready' && (stats.data?.missing_camera_ready ?? 0) > 0 && (
          <div className="alert warn" style={{ marginTop: 12 }}>
            {stats.data.missing_camera_ready} accepted paper(s) still have no camera-ready version (due {fmtDateTime(c.camera_ready_deadline)}).
          </div>
        )}
        {d.next_phase && (
          <div className="spread" style={{ marginTop: 14 }}>
            <span className="small">{NEXT_STEP[c.phase]}</span>
            <button className="btn" disabled={busy} onClick={async () => {
              const missing = c.phase === 'camera_ready' ? stats.data?.missing_camera_ready ?? 0 : 0
              if (!confirm(`Move ${c.acronym} ${c.year} to the ${cap(d.next_phase)} phase?`
                + (missing ? `\n\n${missing} accepted paper(s) have no camera-ready version and will be removed from the program. The camera-ready deadline is ${fmtDateTime(c.camera_ready_deadline)}.` : ''))) return
              await run(async () => {
                const r = await api.post(`/conferences/${c.conf_id}/advance`)
                if (r.detected_conflicts) toast(`${r.detected_conflicts} detected conflict(s) were saved.`)
                if (r.removed_papers) toast(`${r.removed_papers} paper(s) without a camera-ready version were removed.`, 'warn')
              }, `Moved to the ${cap(d.next_phase)} phase.`)
              reload()
            }}>Move to {cap(d.next_phase)}</button>
          </div>
        )}
      </Card>
      <Loaded state={stats}>
        {s => (
          <div className="grid4">
            <Stat n={s.active_papers} label="Papers under review" />
            <Stat n={`${s.accepted_papers} / ${s.rejected_papers}`} label="Accepted / rejected" />
            <Stat n={s.withdrawn_papers} label="Withdrawn" />
            <Stat n={s.papers_needing_reviewers} label="Papers short of reviewers" />
            <Stat n={s.reviewers} label="Reviewers" />
            <Stat n={s.area_chairs} label="Area chairs" />
            <Stat n={`${s.submitted_reviews} / ${s.assignments}`} label="Reviews submitted / assigned" />
            <Stat n={s.pending_invitations} label="Invitations pending" />
          </div>
        )}
      </Loaded>
    </>
  )
}

function Settings({ d, reload }: { d: Row; reload: () => void }) {
  const c = d.conference
  const [form, setForm] = useState(confFormFrom(c))
  const catalogue = useLoad(() => api.get('/catalogue'))
  const [areaIds, setAreaIds] = useState<number[]>(d.areas.map((a: Row) => a.area_id))
  const [track, setTrack] = useState({ name: '', description: '', dept_code: 'CS', submission_deadline: '' })
  const [crit, setCrit] = useState({ name: '', description: '', min_score: '1', max_score: '5' })
  const [chairEmail, setChairEmail] = useState('')
  const { busy, run } = useAction()
  useEffect(() => setForm(confFormFrom(c)), [c])

  return (
    <>
      <Card title="Conference details">
        <form className="stack" onSubmit={e => { e.preventDefault(); run(() => api.put(`/conferences/${c.conf_id}`, form), 'Saved.').then(reload) }}>
          <ConferenceFields form={form} setForm={setForm} />
          <div className="row"><button className="btn" disabled={busy}>Save details</button></div>
        </form>
      </Card>
      <Card title="Research areas" actions={<button className="btn small" disabled={busy} onClick={() => run(() => api.put(`/conferences/${c.conf_id}/areas`, { area_ids: areaIds }), 'Saved.').then(reload)}>Save areas</button>}>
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
      <Card title="Tracks">
        <table>
          <thead><tr><th>#</th><th>Track</th><th>Host department</th><th>Deadline</th><th>Papers</th><th /></tr></thead>
          <tbody>
            {d.tracks.map((t: Row) => (
              <tr key={t.track_no}>
                <td>{t.track_no}</td>
                <td><b>{t.name}</b><div className="small muted">{t.description}</div></td>
                <td>{t.host_department}</td>
                <td className="small">{fmtDateTime(t.deadline)}{t.own_deadline && <div className="muted">own deadline</div>}</td>
                <td>{t.papers}</td>
                <td className="actions">{t.papers === 0 && <button className="btn ghost small" disabled={busy} onClick={() =>
                  run(() => api.del(`/conferences/${c.conf_id}/tracks/${t.track_no}`), 'Track deleted.').then(reload)}>Delete</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {['setup', 'submission'].includes(c.phase) && (
          <form className="grid4" style={{ marginTop: 14, alignItems: 'end' }} onSubmit={async e => {
            e.preventDefault()
            if (await run(() => api.post(`/conferences/${c.conf_id}/tracks`, track), 'Track added.')) { setTrack({ ...track, name: '', description: '' }); reload() }
          }}>
            <Field label="New track"><input required value={track.name} onChange={e => setTrack({ ...track, name: e.target.value })} /></Field>
            <Field label="Host department">
              <select value={track.dept_code} onChange={e => setTrack({ ...track, dept_code: e.target.value })}>
                {(catalogue.data?.departments ?? []).map((x: Row) => <option key={x.dept_code} value={x.dept_code}>{x.name}</option>)}
              </select>
            </Field>
            <Field label="Own deadline (optional)"><input type="datetime-local" value={track.submission_deadline} onChange={e => setTrack({ ...track, submission_deadline: e.target.value })} /></Field>
            <div className="row"><input placeholder="Description" value={track.description} onChange={e => setTrack({ ...track, description: e.target.value })} /><button className="btn small" disabled={busy}>Add</button></div>
          </form>
        )}
      </Card>
      <Card title="Review criteria">
        <table>
          <thead><tr><th>Criterion</th><th>Description</th><th>Range</th><th /></tr></thead>
          <tbody>{d.criteria.map((r: Row) => (
            <tr key={r.criterion_no}><td><b>{r.name}</b></td><td>{r.description}</td><td>{r.min_score}–{r.max_score}</td>
              <td className="actions">{['setup', 'submission', 'bidding'].includes(c.phase) && <button className="btn ghost small" disabled={busy} onClick={() =>
                run(() => api.del(`/conferences/${c.conf_id}/criteria/${r.criterion_no}`), 'Criterion removed.').then(reload)}>Remove</button>}</td></tr>
          ))}</tbody>
        </table>
        {['setup', 'submission', 'bidding'].includes(c.phase) && (
          <form className="grid4" style={{ marginTop: 14, alignItems: 'end' }} onSubmit={async e => {
            e.preventDefault()
            if (await run(() => api.post(`/conferences/${c.conf_id}/criteria`, crit), 'Criterion added.')) { setCrit({ ...crit, name: '', description: '' }); reload() }
          }}>
            <Field label="New criterion"><input required value={crit.name} onChange={e => setCrit({ ...crit, name: e.target.value })} /></Field>
            <Field label="Description"><input value={crit.description} onChange={e => setCrit({ ...crit, description: e.target.value })} /></Field>
            <div className="grid2">
              <Field label="Min"><input type="number" value={crit.min_score} onChange={e => setCrit({ ...crit, min_score: e.target.value })} /></Field>
              <Field label="Max"><input type="number" value={crit.max_score} onChange={e => setCrit({ ...crit, max_score: e.target.value })} /></Field>
            </div>
            <div><button className="btn small" disabled={busy}>Add</button></div>
          </form>
        )}
      </Card>
      <Card title="Program chairs">
        {d.chairs.map((ch: Row) => (
          <div key={ch.user_id} className="spread" style={{ marginBottom: 6 }}>
            <span>{ch.first_name} {ch.last_name} <span className="small muted">{ch.email}</span> {ch.is_general_chair ? <span className="badge brand">General chair</span> : null}</span>
            {!ch.is_general_chair && <button className="btn ghost small" disabled={busy} onClick={() =>
              run(() => api.del(`/conferences/${c.conf_id}/chairs/${ch.user_id}`), 'Co-chair removed.').then(reload)}>Remove</button>}
          </div>
        ))}
        <div className="row" style={{ marginTop: 10 }}>
          <input type="email" placeholder="A researcher's e-mail" style={{ maxWidth: 320 }} value={chairEmail} onChange={e => setChairEmail(e.target.value)} />
          <button className="btn small secondary" disabled={!chairEmail || busy} onClick={async () => {
            if (await run(() => api.post(`/conferences/${c.conf_id}/chairs`, { email: chairEmail }), 'Co-chair added.')) { setChairEmail(''); reload() }
          }}>Add co-chair</button>
        </div>
      </Card>
    </>
  )
}

function Committee({ d }: { d: Row }) {
  const c = d.conference
  const [role, setRole] = useState('reviewer')
  const [trackNo, setTrackNo] = useState(String(d.tracks[0]?.track_no ?? ''))
  const [load, setLoad] = useState('6')
  const candidates = useLoad(() => trackNo ? api.get(`/conferences/${c.conf_id}/candidates?role=${role}&track_no=${trackNo}`) : Promise.resolve([]), [role, trackNo])
  const sent = useLoad(() => api.get(`/conferences/${c.conf_id}/invites`), [c.conf_id])
  const committee = useLoad(() => api.get(`/conferences/${c.conf_id}/committee`), [c.conf_id])
  const { busy, run } = useAction()
  const canInvite = !['reviewing', 'rebuttal', 'discussion', 'decision', 'camera_ready', 'program', 'completed'].includes(c.phase)

  return (
    <>
      <Card title="Invite committee members" q="X8"
        hint={<>Eligibility for this conference: reviewers need {c.min_pubs_reviewer} verified publication(s); area chairs need {c.min_reviews_ac} past review(s) with an average quality of at least {c.min_quality_ac}. The trigger <code>invites_check_eligibility</code> blocks invitations that break these rules.</>}>
        <div className="grid3" style={{ marginBottom: 12 }}>
          <Field label="Role">
            <select value={role} onChange={e => setRole(e.target.value)}><option value="reviewer">Reviewer</option><option value="area_chair">Area chair</option></select>
          </Field>
          <Field label="Track">
            <select value={trackNo} onChange={e => setTrackNo(e.target.value)}>
              {d.tracks.map((t: Row) => <option key={t.track_no} value={t.track_no}>{t.name}</option>)}
            </select>
          </Field>
          {role === 'reviewer' && <Field label="Maximum papers"><input type="number" min={1} value={load} onChange={e => setLoad(e.target.value)} /></Field>}
        </div>
        {!canInvite && <div className="alert warn" style={{ marginBottom: 10 }}>The committee is formed before reviewing starts.</div>}
        <Loaded state={candidates}>
          {(rows: Row[]) => rows.length === 0 ? <Empty>Everyone has been invited to this track.</Empty> : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Researcher</th><th>Verified pubs</th><th>Accepted papers</th><th>Reviews</th><th>On time</th><th>Quality</th><th>Eligible</th><th /></tr></thead>
                <tbody>
                  {rows.map(r => (
                    <tr key={r.researcher_id}>
                      <td><Link to={profileLink(r.researcher_id)}><b>{r.first_name} {r.last_name}</b></Link><div className="small muted">{r.affiliation}</div>
                        {r.expertise && <div className="small muted">{r.expertise}</div>}</td>
                      <td>{r.verified_pubs}</td>
                      <td>{r.accepted_papers}</td>
                      <td>{r.reviews_written}</td>
                      <td>{r.on_time_rate === null ? '—' : `${Math.round(r.on_time_rate * 100)}%`}</td>
                      <td>{fmtScore(r.avg_review_quality)}</td>
                      <td>{r.eligible ? <span className="badge ok">Yes</span> : <span className="badge bad">No</span>}</td>
                      <td className="actions">
                        <button className={`btn small ${r.eligible ? '' : 'secondary'}`} disabled={busy || !canInvite} onClick={async () => {
                          if (await run(() => api.post(`/conferences/${c.conf_id}/invites`, { researcher_id: r.researcher_id, track_no: Number(trackNo), role, max_load: Number(load) }), 'Invitation sent.')) {
                            candidates.reload(); sent.reload()
                          }
                        }}>Invite</button> <Q id="X9" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Loaded>
      </Card>
      <Card title="Invitations sent" q="X10">
        <Loaded state={sent}>
          {(rows: Row[]) => rows.length === 0 ? <Empty>No invitations yet.</Empty> : (
            <table>
              <thead><tr><th>Researcher</th><th>Track</th><th>Role</th><th>Status</th><th>Sent</th><th>Answered</th></tr></thead>
              <tbody>{rows.map(r => (
                <tr key={`${r.researcher_id}-${r.track_no}`}>
                  <td>{r.first_name} {r.last_name}</td><td>{r.track}</td><td>{cap(r.role)}</td><td><StatusBadge status={r.status} /></td>
                  <td className="small">{fmtDateTime(r.sent_at)}</td><td className="small">{fmtDateTime(r.responded_at)}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </Loaded>
      </Card>
      <Loaded state={committee}>
        {(cm: Row) => (
          <div className="grid2">
            <Card title="Reviewers" hint="Load from the view reviewer_load: the smaller of each reviewer's own limit and the conference limit.">
              {cm.reviewers.length === 0 ? <Empty>None yet.</Empty> : (
                <table className="small"><thead><tr><th>Reviewer</th><th>Track</th><th>Load</th></tr></thead>
                  <tbody>{cm.reviewers.map((r: Row) => (
                    <tr key={`${r.user_id}-${r.track_no}`}><td>{r.first_name} {r.last_name}<div className="muted">{r.affiliation}</div></td><td>{r.track}</td><td>{r.assigned} / {r.capacity}</td></tr>
                  ))}</tbody></table>
              )}
            </Card>
            <Card title="Area chairs">
              {cm.area_chairs.length === 0 ? <Empty>None yet.</Empty> : (
                <table className="small"><thead><tr><th>Area chair</th><th>Track</th><th>Papers</th></tr></thead>
                  <tbody>{cm.area_chairs.map((r: Row) => (
                    <tr key={`${r.user_id}-${r.track_no}`}><td>{r.first_name} {r.last_name}<div className="muted">{r.affiliation}</div></td><td>{r.track}</td><td>{r.papers}</td></tr>
                  ))}</tbody></table>
              )}
            </Card>
          </div>
        )}
      </Loaded>
    </>
  )
}

/** D1-D6: one paper at a time, as in the Design Report's figure 11. */
function Assign({ d }: { d: Row }) {
  const c = d.conference
  const papers = useLoad<Row[]>(() => api.get(`/conferences/${c.conf_id}/assignments`), [c.conf_id])
  const [params] = useSearchParams()
  const [selected, setSelected] = useState<number | null>(Number(params.get('paper')) || null)
  const { busy, run } = useAction()
  const paperId = selected ?? papers.data?.[0]?.paper_id ?? null
  const canAssign = ['bidding', 'reviewing', 'rebuttal', 'discussion', 'decision'].includes(c.phase)

  return (
    <>
      {['rebuttal', 'discussion', 'decision'].includes(c.phase) && <div className="alert info">Reviewing is over, but you can still add a reviewer to a paper. They have until the decision date, or at least a week, to submit.</div>}
      {!canAssign && <div className="alert info">Reviewers are assigned from the bidding phase on. The conference is in the {cap(c.phase)} phase.</div>}
      <Card title="Submitted papers" q="D1" actions={canAssign && ['bidding', 'reviewing'].includes(c.phase) && (
        <button className="btn small secondary" disabled={busy} onClick={async () => {
          await run(async () => {
            const r = await api.post(`/conferences/${c.conf_id}/auto-assign`)
            toast(`${r.assignments_made} assignment(s) made. ${r.papers_still_short} paper(s) still need reviewers.`)
          })
          papers.reload()
        }}>Fill every paper from the suggestions</button>
      )}>
        <Loaded state={papers}>
          {rows => rows.length === 0 ? <Empty>No submitted papers.</Empty> : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Paper</th><th>Track</th><th>Area chair</th><th>Assigned</th><th>Required</th></tr></thead>
                <tbody>{rows.map(r => (
                  <tr key={r.paper_id} className={`clickable ${r.paper_id === paperId ? 'selected' : ''}`} onClick={() => setSelected(r.paper_id)}>
                    <td><b>#{r.paper_id}</b> {r.title}</td><td>{r.track}</td><td>{r.area_chair ?? <span className="muted">—</span>}</td>
                    <td>{r.assigned < r.required ? <span className="badge warn">{r.assigned}</span> : <span className="badge ok">{r.assigned}</span>}</td>
                    <td>{r.required}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </Loaded>
      </Card>
      {paperId && <AssignPaper key={paperId} paperId={paperId} canAssign={canAssign} onChange={papers.reload} />}
    </>
  )
}

export function AssignPaper({ paperId, canAssign, onChange }: { paperId: number; canAssign: boolean; onChange: () => void }) {
  const suggestions = useLoad<Row[]>(() => api.get(`/papers/${paperId}/suggestions`), [paperId])
  const current = useLoad<Row[]>(() => api.get(`/papers/${paperId}/reviewers`), [paperId])
  const acs = useLoad(() => api.get(`/papers/${paperId}/area-chairs`), [paperId])
  const [ac, setAc] = useState('')
  const { busy, run } = useAction()
  useEffect(() => { if (acs.data) setAc(String(acs.data.current ?? '')) }, [acs.data])
  const refresh = () => { suggestions.reload(); current.reload(); onChange() }
  const bid = (b?: string) => BID_LEVELS.find(x => x[0] === b)?.[1] ?? '—'

  return (
    <div className="grid2">
      <Card title={`Suggested reviewers for #${paperId}`} q="D2" hint="Eager and willing bidders first, then shared research areas, then lighter load. Authors, conflicted, already assigned and full reviewers are left out.">
        <Loaded state={suggestions}>
          {rows => rows.length === 0 ? <Empty>No more eligible reviewers in this track.</Empty> : (
            <table className="small">
              <thead><tr><th>Reviewer</th><th>Bid</th><th>Shared areas</th><th>Load</th><th /></tr></thead>
              <tbody>{rows.map(r => (
                <tr key={r.reviewer_id}>
                  <td>{r.first_name} {r.last_name}<div className="muted">{r.affiliation}</div></td>
                  <td>{bid(r.bid_level)}</td><td>{r.shared_areas}</td><td>{r.assigned} / {r.capacity}</td>
                  <td className="actions"><button className="btn small" disabled={busy || !canAssign} onClick={() =>
                    run(() => api.post(`/papers/${paperId}/reviewers`, { reviewer_id: r.reviewer_id }), 'Reviewer assigned.').then(refresh)}>Assign</button></td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </Loaded>
        <p className="small muted" style={{ marginTop: 8 }}><Q id="D3" /> The trigger <code>assigns_check</code> still rejects a conflicted or overloaded reviewer.</p>
      </Card>
      <div className="stack">
        <Card title="Current reviewers" q="D5">
          <Loaded state={current}>
            {rows => rows.length === 0 ? <Empty>Nobody yet.</Empty> : (
              <table className="small">
                <thead><tr><th>Label</th><th>Reviewer</th><th>Due</th><th>Review</th><th /></tr></thead>
                <tbody>{rows.map(r => (
                  <tr key={r.reviewer_id}>
                    <td>{r.anon_label}</td><td>{r.first_name} {r.last_name}</td><td>{fmtDate(r.due_date)}</td>
                    <td><StatusBadge status={r.review_status} /></td>
                    <td className="actions">{r.review_status !== 'submitted' && <button className="btn ghost small" disabled={busy} onClick={() =>
                      run(() => api.del(`/papers/${paperId}/reviewers/${r.reviewer_id}`), 'Reviewer removed.').then(refresh)}>Remove</button>}</td>
                  </tr>
                ))}</tbody>
              </table>
            )}
          </Loaded>
          <p className="small muted" style={{ marginTop: 6 }}><Q id="D6" /> Only reviewers who have not submitted can be removed.</p>
        </Card>
        <Card title="Area chair" q="D4">
          <Loaded state={acs}>
            {a => a.options.length === 0 ? <Empty>This track has no area chairs. Invite one in the Committee tab.</Empty> : (
              <div className="row">
                <select style={{ maxWidth: 280 }} value={ac} onChange={e => setAc(e.target.value)}>
                  <option value="">Select a track area chair</option>
                  {a.options.map((o: Row) => <option key={o.area_chair_id} value={o.area_chair_id}>{o.first_name} {o.last_name}</option>)}
                </select>
                <button className="btn small" disabled={!ac || busy} onClick={() =>
                  run(() => api.put(`/papers/${paperId}/area-chair`, { area_chair_id: Number(ac) }), 'Area chair saved.').then(onChange)}>Save area chair</button>
              </div>
            )}
          </Loaded>
        </Card>
        <Link to={forumLink(paperId)} className="btn secondary">Open the paper forum</Link>
      </div>
    </div>
  )
}

/** Papers whose reviewers differ by at least this many points are marked for an additional reviewer. */
const HIGH_GAP = 2

function Papers({ d }: { d: Row }) {
  const c = d.conference
  const papers = useLoad<Row[]>(() => api.get(`/conferences/${c.conf_id}/papers`), [c.conf_id])
  const { busy, run } = useAction()
  const deciding = c.phase === 'decision'
  const decide = (id: number, decision: string, presentation_type?: string) =>
    run(() => api.post(`/papers/${id}/decision`, { decision, presentation_type }), 'Decision saved.').then(papers.reload)

  return (
    <Card title="Papers" hint={deciding ? 'Accept each paper with a presentation type, or reject it, once all its reviews are in. Authors see the decisions when you release them (next phase).'
      : 'Sorted by status and average score. Decisions are made in the decision phase.'}>
      <Loaded state={papers}>
        {rows => rows.length === 0 ? <Empty>No papers yet.</Empty> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Paper</th><th>Track</th><th>Average</th><th title="Highest minus lowest overall rating">Disagreement</th><th>Reviews</th><th>Meta-review</th><th>Status</th><th /></tr></thead>
              <tbody>{rows.map(r => (
                <tr key={r.paper_id}>
                  <td><Link to={forumLink(r.paper_id)}><b>#{r.paper_id} {r.title}</b></Link><div className="small muted">{r.authors}</div></td>
                  <td>{r.track}</td>
                  {r.own_paper ? <td colSpan={4} className="small muted">Your own paper: another program chair handles it.</td> : <>
                  <td><b>{fmtScore(r.avg_score)}</b></td>
                  <td className="nowrap">{r.reviews_submitted < 2 ? <span className="muted">—</span>
                    : <><span className={`badge ${r.score_gap >= HIGH_GAP ? 'warn' : ''}`}>{r.score_gap}</span> <span className="small muted">({r.lowest}–{r.highest})</span></>}
                    {r.score_gap >= HIGH_GAP && r.status === 'submitted' && (
                      <div className="small"><Link to={`${groupLink(c.conf_id)}/Program_Chairs&tab=assign&paper=${r.paper_id}`}>Add a reviewer</Link></div>)}</td>
                  <td className="nowrap">{r.reviews_submitted} / {r.assigned}{r.assigned < r.required && r.status === 'submitted' && <div className="small" style={{ color: 'var(--warn)' }}>needs {r.required}</div>}</td>
                  <td className="small">{r.recommendation ? cap(RECOMMENDATIONS.find(x => x[0] === r.recommendation)?.[1]) : <span className="muted">—</span>}
                    {r.area_chair && <div className="muted">{r.area_chair}</div>}</td></>}
                  <td><StatusBadge status={r.status} />{r.presentation_type && <div className="small muted">{r.presentation_type}</div>}</td>
                  <td className="actions">
                    {deciding && !r.own_paper && (r.reviews_submitted === 0 || r.reviews_submitted < r.assigned) && r.status === 'submitted' && (
                      <span className="small muted">{r.assigned === 0 ? 'No reviews yet' : `${r.assigned - r.reviews_submitted} review(s) missing`}</span>
                    )}
                    {deciding && !r.own_paper && r.reviews_submitted > 0 && r.reviews_submitted >= r.assigned && ['submitted', 'accepted', 'rejected'].includes(r.status) && (
                      <div className="row" style={{ justifyContent: 'flex-end', gap: 4 }}>
                        {['oral', 'spotlight', 'poster'].map(t => (
                          <button key={t} className={`btn small ${r.decision === 'accept' && r.presentation_type === t ? '' : 'secondary'}`} disabled={busy}
                            onClick={() => decide(r.paper_id, 'accept', t)}>{cap(t)}</button>
                        ))}
                        <button className={`btn small ${r.decision === 'reject' ? 'danger' : 'secondary'}`} disabled={busy} onClick={() => decide(r.paper_id, 'reject')}>Reject</button>
                      </div>
                    )}
                    {!deciding && !r.own_paper && r.status === 'submitted' && !['camera_ready', 'program', 'completed'].includes(c.phase) && (
                      <button className="btn ghost small" disabled={busy} onClick={() => {
                        if (confirm(`Remove paper #${r.paper_id} (desk rejection)?`)) run(() => api.post(`/papers/${r.paper_id}/remove`), 'Paper removed.').then(papers.reload)
                      }}>Remove</button>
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

function ProgramTab({ d }: { d: Row }) {
  const c = d.conference
  const program = useLoad(() => api.get(`/conferences/${c.conf_id}/program`), [c.conf_id])
  const papers = useLoad<Row[]>(() => api.get(`/conferences/${c.conf_id}/papers`), [c.conf_id])
  const catalogue = useLoad(() => api.get('/catalogue'))
  const committee = useLoad(() => api.get(`/conferences/${c.conf_id}/committee`), [c.conf_id])
  const { busy, run } = useAction()
  const [s, setS] = useState({ title: '', session_type: 'oral', session_date: String(c.start_date).slice(0, 10), start_time: '09:00', end_time: '10:30', room: '', chair_id: '' })
  const reload = () => { program.reload(); papers.reload() }
  const canPlan = ['decision', 'camera_ready', 'program', 'completed'].includes(c.phase)

  const people: Row[] = []
  const seen = new Set<number>()
  for (const p of [...d.chairs, ...(committee.data?.area_chairs ?? []), ...(committee.data?.reviewers ?? [])])
    if (!seen.has(p.user_id)) { seen.add(p.user_id); people.push(p) }

  return (
    <>
      {!canPlan && <div className="alert info">The program is planned once decisions are being made.</div>}
      <Card title="Add a session" hint="Sessions take place in campus rooms (Building, Room). A room cannot hold two sessions at the same time.">
        <form className="grid3" style={{ alignItems: 'end' }} onSubmit={async e => {
          e.preventDefault()
          const [building_code, room_no] = s.room.split('|')
          if (await run(() => api.post(`/conferences/${c.conf_id}/sessions`, { ...s, building_code, room_no, chair_id: s.chair_id || null }), 'Session added.')) {
            setS({ ...s, title: '' }); reload()
          }
        }}>
          <Field label="Title"><input required value={s.title} onChange={e => setS({ ...s, title: e.target.value })} /></Field>
          <Field label="Type">
            <select value={s.session_type} onChange={e => setS({ ...s, session_type: e.target.value })}>
              {['oral', 'spotlight', 'poster', 'keynote'].map(t => <option key={t} value={t}>{cap(t)}</option>)}
            </select>
          </Field>
          <Field label="Room">
            <select required value={s.room} onChange={e => setS({ ...s, room: e.target.value })}>
              <option value="">Choose a room…</option>
              {(catalogue.data?.rooms ?? []).map((r: Row) => (
                <option key={`${r.building_code}|${r.room_no}`} value={`${r.building_code}|${r.room_no}`}>{r.building_code}-{r.room_no} · {r.building} · {cap(r.room_type)}, {r.capacity} seats</option>
              ))}
            </select>
          </Field>
          <Field label="Day"><input type="date" required value={s.session_date} min={String(c.start_date).slice(0, 10)} max={String(c.end_date).slice(0, 10)} onChange={e => setS({ ...s, session_date: e.target.value })} /></Field>
          <div className="grid2">
            <Field label="From"><input type="time" required value={s.start_time} onChange={e => setS({ ...s, start_time: e.target.value })} /></Field>
            <Field label="To"><input type="time" required value={s.end_time} onChange={e => setS({ ...s, end_time: e.target.value })} /></Field>
          </div>
          <Field label="Session chair">
            <select value={s.chair_id} onChange={e => setS({ ...s, chair_id: e.target.value })}>
              <option value="">None</option>
              {people.map(p => <option key={p.user_id} value={p.user_id}>{p.first_name} {p.last_name}</option>)}
            </select>
          </Field>
          <div><button className="btn" disabled={busy || !canPlan}>Add session</button></div>
        </form>
      </Card>
      {(program.data?.warnings ?? []).length > 0 && (
        <div className="alert warn">{program.data.warnings.map((w: string) => <div key={w}>{w}</div>)}</div>
      )}
      <Loaded state={program}>
        {pr => (
          <Card title="Sessions" actions={<Link className="btn small secondary" to={`${groupLink(c.conf_id)}&tab=program`}>View the published program</Link>}>
            {pr.sessions.length === 0 ? <Empty>No sessions yet.</Empty> : pr.sessions.map((x: Row) => (
              <div key={x.session_id} className="session">
                <div className="spread">
                  <div><b>{x.title}</b> <span className="badge">{cap(x.session_type)}</span>
                    <div className="small muted">{fmtDate(x.session_date)}, {fmtTime(x.start_time)}–{fmtTime(x.end_time)} · {x.building_code}-{x.room_no} ({x.building}){x.chair_name && ` · chaired by ${x.chair_name}`}</div></div>
                  <button className="btn ghost small" disabled={busy} onClick={() => {
                    if (confirm('Delete this session? Its papers go back to the unscheduled list.')) run(() => api.del(`/conferences/${c.conf_id}/sessions/${x.session_id}`), 'Session deleted.').then(reload)
                  }}>Delete</button>
                </div>
                {x.papers.length > 0 && <ol>{x.papers.map((p: Row) => <li key={p.paper_id}>{p.title} <span className="small muted">— {p.authors}</span></li>)}</ol>}
              </div>
            ))}
          </Card>
        )}
      </Loaded>
      <Card title="Accepted papers" hint="Place each accepted paper in a session; it goes to the next free slot.">
        <Loaded state={papers}>
          {rows => {
            const accepted = rows.filter(r => r.status === 'accepted')
            const sessions: Row[] = program.data?.sessions ?? []
            return accepted.length === 0 ? <Empty>No accepted papers yet.</Empty> : (
              <table>
                <thead><tr><th>Paper</th><th>Presentation</th><th>Session</th></tr></thead>
                <tbody>{accepted.map(r => (
                  <tr key={r.paper_id}>
                    <td><b>#{r.paper_id} {r.title}</b><div className="small muted">{r.authors}</div></td>
                    <td>{cap(r.presentation_type)}{!r.has_camera_ready && <div><span className="badge warn">No camera-ready version</span></div>}</td>
                    <td>
                      <select value={r.session_id ?? ''} disabled={busy || !canPlan} onChange={e =>
                        run(async () => {
                          const res = await api.put(`/papers/${r.paper_id}/session`, { session_id: e.target.value || null })
                          for (const w of res.warnings ?? []) toast(w, 'warn')
                        }, 'Program updated.').then(reload)}>
                        <option value="">Not scheduled</option>
                        {sessions.filter(x => x.session_type !== 'keynote').map(x => <option key={x.session_id} value={x.session_id}>{x.title} ({fmtDate(x.session_date)} {fmtTime(x.start_time)})</option>)}
                      </select>
                      {r.slot_order && <div className="small muted">slot {r.slot_order}</div>}
                    </td>
                  </tr>
                ))}</tbody>
              </table>
            )
          }}
        </Loaded>
      </Card>
    </>
  )
}
