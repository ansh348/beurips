import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { api, type Row } from '../api'
import { DueDate, Loaded, Q, cap, forumLink, groupLink, useAction, useLoad, useTitle, venueName } from '../ui'

type Task = { key: string; conf: Row; done: boolean; due?: unknown; title: ReactNode; parent?: ReactNode; extra?: ReactNode; completed?: string }

export default function Tasks() {
  useTitle('Tasks')
  const state = useLoad(() => api.get('/tasks'))
  const { busy, run } = useAction()

  return (
    <div>
      <header className="or-header"><h1>Tasks</h1></header>
      <Loaded state={state}>
        {d => {
          const tasks: Task[] = []
          // X11  my invitations; X12  accept or decline (trigger invites_join_committee)
          for (const i of d.invitations as Row[]) tasks.push({
            key: `inv-${i.conf_id}-${i.track_no}`, conf: i, done: i.status !== 'pending',
            completed: i.status !== 'pending' ? cap(i.status) : undefined,
            title: <>{i.role === 'reviewer' ? 'Reviewers' : 'Area Chairs'} Invitation <Q id="X11" /></>,
            parent: <>You are invited to join the <b>{i.track}</b> track as {i.role === 'reviewer' ? `a reviewer (at most ${i.max_load} papers)` : 'an area chair'}.</>,
            extra: i.status === 'pending' && (
              <div className="row" style={{ marginTop: '.25rem' }}>
                <button className="btn xs" disabled={busy} onClick={() => run(() => api.post('/invites/respond', { conf_id: i.conf_id, track_no: i.track_no, response: 'accepted' }),
                  `You joined the ${venueName(i)} ${i.role === 'reviewer' ? 'Reviewers' : 'Area Chairs'}.`).then(state.reload)}>Accept</button>
                <button className="btn xs default" disabled={busy} onClick={() => run(() => api.post('/invites/respond', { conf_id: i.conf_id, track_no: i.track_no, response: 'declined' }),
                  'Invitation declined.').then(state.reload)}>Decline</button>
                <Q id="X12" />
              </div>
            ),
          })
          for (const b of d.bids as Row[]) tasks.push({
            key: `bid-${b.conf_id}`, conf: b, done: b.bids > 0, completed: b.bids > 0 ? `${b.bids} of ${b.papers} papers bid` : undefined,
            title: <Link to={`/invitation?id=${b.conf_id}/Reviewers/-/Bid`}>Reviewer Bid</Link>,
            parent: <>Bid on the {b.papers} papers of your tracks.</>,
          })
          for (const r of d.reviews as Row[]) tasks.push({
            key: `rev-${r.paper_id}`, conf: r, done: r.review_status === 'submitted', due: r.due_date,
            completed: r.review_status === 'submitted' ? 'Completed' : undefined,
            title: <Link to={`${forumLink(r.paper_id)}&invitation=review`}>Official Review</Link>,
            parent: <>Submission {r.paper_id}: {r.title} {r.review_status === 'draft' && <span className="muted">(draft saved)</span>}</>,
          })
          for (const r of d.rebuttals as Row[]) tasks.push({
            key: `reb-${r.paper_id}`, conf: r, done: r.rebuttals > 0, due: r.due_date,
            completed: r.rebuttals > 0 ? `${r.rebuttals} rebuttal(s) posted` : undefined,
            title: <Link to={forumLink(r.paper_id)}>Rebuttal</Link>,
            parent: <>Submission {r.paper_id}: {r.title} · {r.reviews} review(s) to answer</>,
          })
          for (const m of d.meta_reviews as Row[]) {
            tasks.push({
              key: `meta-${m.paper_id}`, conf: m, done: !!m.submitted_at, due: m.due_date, completed: m.submitted_at ? 'Completed' : undefined,
              title: <Link to={`${forumLink(m.paper_id)}&invitation=meta_review`}>Meta Review</Link>,
              parent: <>Submission {m.paper_id}: {m.title}</>,
            })
            if (m.reviews_submitted > 0) tasks.push({
              key: `rate-${m.paper_id}`, conf: m, done: m.reviews_rated >= m.reviews_submitted,
              completed: m.reviews_rated >= m.reviews_submitted ? 'Completed' : undefined,
              title: <><Link to={forumLink(m.paper_id)}>Review Rating</Link> <Q id="X13" /></>,
              parent: <>Submission {m.paper_id}: {m.reviews_rated} of {m.reviews_submitted} reviews rated</>,
            })
          }
          for (const x of d.decisions as Row[]) tasks.push({
            key: `dec-${x.conf_id}`, conf: x, done: x.undecided === 0, due: x.due_date,
            completed: x.undecided === 0 ? 'All papers decided' : undefined,
            title: <Link to={`${groupLink(x.conf_id, 'Program_Chairs')}&tab=papers`}>Paper Decisions</Link>,
            parent: <>{x.papers - x.undecided} of {x.papers} papers decided</>,
          })
          for (const x of d.camera_ready as Row[]) tasks.push({
            key: `cr-${x.paper_id}`, conf: x, done: !!x.submitted_at, due: x.due_date, completed: x.submitted_at ? 'Completed' : undefined,
            title: <Link to={forumLink(x.paper_id)}>Camera Ready Revision</Link>,
            parent: <>Submission {x.paper_id}: {x.title}</>,
          })

          if (tasks.length === 0) return <p className="empty">No current tasks. Check back later or visit the venues you are part of.</p>
          const venues = [...new Map(tasks.map(t => [t.conf.conf_id, t.conf])).values()]
          return (
            <div>
              {venues.map(v => (
                <section key={v.conf_id} className="task-group">
                  <h2><Link to={groupLink(v.conf_id)}>{venueName(v)}</Link></h2>
                  <ul className="task-list">
                    {tasks.filter(t => t.conf.conf_id === v.conf_id).sort((a, b) => Number(a.done) - Number(b.done)).map(t => (
                      <li key={t.key} className={t.done ? 'completed' : ''}>
                        <h4>{t.title} {t.done ? <span className="completed-date">{t.completed}</span> : <DueDate due={t.due} />}</h4>
                        {t.parent && <div className="parent-title">{t.parent}</div>}
                        {t.extra}
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )
        }}
      </Loaded>
    </div>
  )
}
