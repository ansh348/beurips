// End-to-end test of BeurIPS through its HTTP API: one new conference goes through every
// phase, from proposal to completed, and the triggers, views and CHECK constraints of the
// Design Report are exercised along the way.
//
//   node scripts/e2e.mjs                 (the API must be running; default http://localhost:5080)
//   BEURIPS_URL=http://host:port node scripts/e2e.mjs
//
// It creates its own users and conference with unique names, so it can run against the demo
// database repeatedly. It needs the seeded administrator admin@beurips.dev / beurips123.

const BASE = (process.env.BEURIPS_URL ?? 'http://localhost:5080') + '/api'
const RUN = Date.now().toString(36).slice(-6)
let passed = 0

function ok(cond, what) {
  if (!cond) throw new Error(`FAILED: ${what}`)
  passed++
  console.log(`  ✓ ${what}`)
}

async function call(method, path, token, body, form) {
  const headers = {}
  if (token) headers.Authorization = `Bearer ${token}`
  let payload
  if (form) payload = form
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body) }
  const res = await fetch(BASE + path, { method, headers, body: payload })
  const text = await res.text()
  let data
  try { data = JSON.parse(text) } catch { data = text }
  return { status: res.status, data }
}
const as = token => ({
  get: p => call('GET', p, token).then(must),
  post: (p, b = {}) => call('POST', p, token, b).then(must),
  put: (p, b = {}) => call('PUT', p, token, b).then(must),
  del: p => call('DELETE', p, token).then(must),
  upload: (p, form) => call('POST', p, token, undefined, form).then(must),
  // expects a refusal and returns its message
  fail: async (method, p, b, form) => {
    const r = await call(method, p, token, b, form)
    if (r.status < 400) throw new Error(`expected ${method} ${p} to fail, got ${r.status}`)
    return r.data.error ?? String(r.data)
  },
})
function must(r) {
  if (r.status >= 400) throw new Error(`HTTP ${r.status}: ${JSON.stringify(r.data)}`)
  return r.data
}

const pdf = (text = 'paper') => new Blob([`%PDF-1.4\n% ${text}\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n`], { type: 'application/pdf' })
const at = days => { const d = new Date(Date.now() + days * 86400000); d.setSeconds(0, 0); return d.toISOString().slice(0, 16) }
const day = days => at(days).slice(0, 10)
// the test venue's days move with the run, so its sessions never clash with an earlier run's room bookings
const VENUE_DAY = 200 + (parseInt(RUN, 36) % 400) * 3

async function register(first, last, affiliation, areas = []) {
  const email = `${first.toLowerCase()}.${RUN}@e2e.test`
  const r = await call('POST', '/auth/register', null, {
    email, password: 'password-123', first_name: first, last_name: last, affiliation, country: 'Türkiye',
    areas: areas.map(area_id => ({ area_id, level: 'expert' })),
  }).then(must)
  return { ...as(r.token), token: r.token, id: r.user.user_id, email, name: `${first} ${last}` }
}

async function main() {
  console.log(`BeurIPS end-to-end test against ${BASE} (run ${RUN})\n`)
  const health = await call('GET', '/health').then(must)
  ok(health.ok, 'the API is up and connected to the database')

  // --- 3.1 accounts -----------------------------------------------------------------
  console.log('\n3.1 Registration and login')
  const adminLogin = await call('POST', '/auth/login', null, { email: 'admin@beurips.dev', password: 'beurips123' }).then(must)
  const admin = as(adminLogin.token)
  ok(adminLogin.user.user_type === 'admin', 'LOG-1 the administrator logs in and is recognised as an administrator')
  const areas = await call('GET', '/areas').then(must)
  const db = areas.find(a => a.name === 'Databases').area_id
  const chair = await register('Cem', 'Chair', `Bilkent University ${RUN}`, [db])
  const author = await register('Asli', 'Author', `Author Lab ${RUN}`, [db])
  const coauthor = await register('Bora', 'Coauthor', `Coauthor Institute ${RUN}`, [db])
  const other = await register('Ozan', 'Other', `Other University ${RUN}`, [db])
  const r1 = await register('Rana', 'One', `Reviewer U1 ${RUN}`, [db])
  const r2 = await register('Rifat', 'Two', `Reviewer U2 ${RUN}`, [db])
  const r3 = await register('Reha', 'Three', `Reviewer U3 ${RUN}`, [])
  const r4 = await register('Remzi', 'Four', `Author Lab ${RUN}`, [db])      // same affiliation as the author
  const ac = await register('Aylin', 'Areachair', `AC University ${RUN}`, [db])
  ok(true, 'REG-3/REG-4 nine researchers registered with their research areas')
  const taken = await call('GET', `/auth/email-taken?email=${encodeURIComponent(author.email)}`).then(must)
  ok(taken.taken === true, 'REG-2 a registered e-mail is reported as taken')
  ok((await call('POST', '/auth/register', null, { email: author.email, password: 'password-123', first_name: 'X', last_name: 'Y' })).status === 409,
    'registering the same e-mail twice is refused')
  ok((await call('POST', '/auth/login', null, { email: author.email, password: 'wrong-password' })).status === 401, 'a wrong password is refused')
  const newAdminEmail = `admin.${RUN}@e2e.test`
  await admin.post('/admin/admins', { email: newAdminEmail, password: 'password-123', first_name: 'New', last_name: 'Admin' })
  const newAdmin = await call('POST', '/auth/login', null, { email: newAdminEmail, password: 'password-123' }).then(must)
  ok(newAdmin.user.user_type === 'admin', 'ADM-1 an administrator creates another administrator, who can log in')
  ok((await call('GET', '/admin/overview', author.token)).status === 403,
    'a researcher cannot open the administrator panel')

  // --- conference set-up and approval -------------------------------------------------
  console.log('\nConference proposal, approval and committee')
  const acronym = `E2E${RUN}`.toUpperCase()
  const conf = {
    name: `End-to-End Test Conference ${RUN}`, acronym, year: 2030, description: 'Created by scripts/e2e.mjs',
    review_mode: 'double_blind', location: `Testville ${RUN}`, start_date: day(VENUE_DAY), end_date: day(VENUE_DAY + 2),
    submission_deadline: at(30), review_deadline: at(60), rebuttal_start: at(61), rebuttal_end: at(68),
    decision_date: at(75), camera_ready_deadline: at(90),
    min_pubs_reviewer: 1, min_reviews_ac: 0, min_quality_ac: 0,
    max_submissions_per_author: 1, max_papers_per_reviewer: 4, min_reviewers_per_paper: 3,
    area_ids: [db],
    tracks: [{ name: 'Data Systems', dept_code: 'CS', description: 'Everything data' }],
    criteria: [
      { name: 'Originality', description: 'Novelty', min_score: 1, max_score: 5 },
      { name: 'Soundness', description: 'Correctness', min_score: 1, max_score: 4 },
    ],
  }
  const bad = await chair.fail('POST', '/conferences', { ...conf, review_deadline: at(10) })
  ok(/deadlines/i.test(bad), 'CHECK deadlines_in_order refuses deadlines out of order')
  const { conf_id: cid } = await chair.post('/conferences', conf)
  ok(cid > 0, `a researcher proposes ${acronym} 2030 and becomes its general chair`)
  ok(/approve/i.test(await chair.fail('POST', `/conferences/${cid}/advance`)), 'the conference cannot open before an administrator approves it')
  const pending = await admin.get('/admin/conferences')
  ok(pending.some(c => c.conf_id === cid && c.approval_decision === null), 'the administrator sees it waiting for approval')
  await admin.post(`/admin/conferences/${cid}/approval`, { decision: 'approved' })
  ok((await chair.post(`/conferences/${cid}/advance`)).phase === 'submission', 'after approval the chair opens it for submissions')

  const open = await author.get(`/conferences/open?location=${encodeURIComponent(conf.location)}&area_id=${db}`)
  ok(open.length === 1 && open[0].conf_id === cid, 'A2 the open-conference filters (location, research area) find it')
  const page = await author.get(`/conferences/${cid}`)
  ok(page.open_tracks.length === 1, 'A3/A4 the conference page lists its open track')

  // eligibility (invites_check_eligibility): reviewers need one verified publication
  const msg = await chair.fail('POST', `/conferences/${cid}/invites`, { researcher_id: r1.id, track_no: 1, role: 'reviewer', max_load: 4 })
  ok(/not eligible/i.test(msg), 'trigger invites_check_eligibility blocks a reviewer without verified publications')
  for (const [i, r] of [r1, r2, r3, r4].entries())
    await r.post('/publications', { title: `Paper ${i} of ${r.name}`, venue: 'VLDB', year: 2024, doi: `10.9999/${RUN}.${i}` })
  ok((await r1.get('/publications'))[0].verification === 'waiting for admin', 'X1/X2 researchers list publications, which wait for verification')
  const queue = (await admin.get('/admin/publications')).filter(p => [r1.id, r2.id, r3.id, r4.id].includes(p.researcher_id))
  for (const p of queue) await admin.post(`/admin/publications/${p.researcher_id}/${p.record_no}/verify`)
  ok(queue.length === 4, 'X5/X6 the administrator verifies them')
  ok(/verified/i.test(await r1.fail('DELETE', '/publications/1')), 'X4 a verified publication can no longer be deleted')

  const candidates = await chair.get(`/conferences/${cid}/candidates?role=reviewer&track_no=1`)
  ok(candidates.find(c => c.researcher_id === r1.id)?.eligible == 1, 'X8 the candidate list shows the reviewer as eligible now')
  for (const r of [r1, r2, r3, r4]) await chair.post(`/conferences/${cid}/invites`, { researcher_id: r.id, track_no: 1, role: 'reviewer', max_load: 4 })
  await chair.post(`/conferences/${cid}/invites`, { researcher_id: ac.id, track_no: 1, role: 'area_chair' })
  ok((await chair.get(`/conferences/${cid}/invites`)).length === 5, 'X9/X10 the chair invites four reviewers and an area chair')
  for (const r of [r1, r2, r3, r4, ac]) await r.post('/invites/respond', { conf_id: cid, track_no: 1, response: 'accepted' })
  const committee = await chair.get(`/conferences/${cid}/committee`)
  ok(committee.reviewers.length === 4 && committee.area_chairs.length === 1, 'X11/X12 accepting fires invites_join_committee: they are on the committee')

  // --- 3.2.2 submissions ------------------------------------------------------------
  console.log('\n3.2.2 Submitting and managing papers')
  const co = await author.get(`/researchers/lookup?email=${encodeURIComponent(coauthor.email)}`)
  ok(co.user_id === coauthor.id, 'B1 a co-author is found by e-mail')
  const submission = (title, authorIds, file = pdf()) => {
    const f = new FormData()
    f.set('track_no', '1'); f.set('title', title); f.set('abstract', 'An abstract.')
    f.set('author_ids', JSON.stringify(authorIds)); f.set('keywords', JSON.stringify(['testing', 'databases']))
    f.set('area_ids', JSON.stringify([db])); f.set('file', file, 'paper.pdf')
    return f
  }
  ok(/registered/i.test(await author.fail('POST', `/conferences/${cid}/papers`, undefined, submission('Ghost', [author.id, 999999]))),
    'B3 every author must be a registered researcher')
  const notPdf = new FormData(); notPdf.set('track_no', '1'); notPdf.set('title', 'x'); notPdf.set('abstract', 'x')
  notPdf.set('keywords', '["a"]'); notPdf.set('area_ids', `[${db}]`); notPdf.set('file', new Blob(['hello']), 'x.pdf')
  ok(/pdf/i.test(await author.fail('POST', `/conferences/${cid}/papers`, undefined, notPdf)), 'a file that is not a PDF is refused')
  const { paper_id: pid } = await author.upload(`/conferences/${cid}/papers`, submission('Testing Databases End to End', [author.id, coauthor.id]))
  ok(pid > 0, 'B5-B9 the author submits a paper with a co-author (one transaction)')
  ok(/limit/i.test(await coauthor.fail('POST', `/conferences/${cid}/papers`, undefined, submission('Second', [coauthor.id]))),
    'B4 the co-author has reached the limit of one submission')
  const { paper_id: pid2 } = await other.upload(`/conferences/${cid}/papers`, submission('A Paper To Withdraw', [other.id]))
  await other.post(`/papers/${pid2}/withdraw`)
  ok((await other.get(`/papers/${pid2}`)).paper.status === 'withdrawn', 'B16 another author withdraws their paper')
  await author.put(`/papers/${pid}`, { title: 'Testing Databases End to End, Revised', abstract: 'A better abstract.' })
  const v2 = new FormData(); v2.set('file', pdf('v2'), 'v2.pdf')
  ok((await author.upload(`/papers/${pid}/versions`, v2)).version_no === 2, 'B12-B14 the author edits the paper and uploads version 2')
  const mine = await author.get('/papers/mine')
  ok(mine.find(p => p.paper_id === pid)?.latest_version === 2, 'B10 My Papers shows the paper and its latest version')
  const pdfRes = await fetch(`${BASE}/papers/${pid}/versions/2/file`, { headers: { Authorization: `Bearer ${author.token}` } })
  ok(pdfRes.ok && (await pdfRes.text()).startsWith('%PDF'), 'the uploaded PDF can be downloaded by its author')
  ok((await call('GET', `/papers/${pid}/versions/2/file`, null)).status === 401, 'nobody can download it without logging in')

  // --- 3.2.3 bidding ----------------------------------------------------------------------
  console.log('\n3.2.3 Bidding and conflicts')
  ok(/bidding phase/i.test(await r1.fail('PUT', `/papers/${pid}/bid`, { bid_level: 'eager' })), 'bids are refused before the bidding phase')
  await chair.post(`/conferences/${cid}/advance`)
  const bidding = await r1.get(`/conferences/${cid}/bidding`)
  ok(bidding.papers.length === 1 && !('authors' in bidding.papers[0]), 'C1 the reviewer sees the paper without author names (the withdrawn one is hidden)')
  await r1.put(`/papers/${pid}/bid`, { bid_level: 'eager' })
  await r2.put(`/papers/${pid}/bid`, { bid_level: 'willing' })
  await r3.put(`/papers/${pid}/bid`, { bid_level: 'in_a_pinch' })
  ok((await r1.get(`/conferences/${cid}/bidding`)).papers[0].my_bid === 'eager', 'C2 reviewers place bids')
  const bidForum = await r1.get(`/papers/${pid}/forum`)
  ok(bidForum.viewer.is_bidder && bidForum.paper.authors === null && bidForum.viewer.can_read_file,
    'forum: a reviewer of the track opens the paper while bidding, without author names (double-blind)')
  ok((await call('GET', `/papers/${pid}/forum`, other.token)).status === 403, 'forum: a researcher outside the committee cannot open an unpublished paper')
  ok((await call('GET', `/papers/${pid}/versions/2/file`, other.token)).status === 403, 'forum: nor download its PDF')
  const r4view = await r4.get(`/conferences/${cid}/bidding`)
  ok(r4view.detected_conflicts.some(c => c.paper_id === pid && c.reason === 'same affiliation'),
    'C6 view auto_conflict detects the reviewer who shares the author\'s affiliation')
  await r3.put(`/papers/${pid}/conflict`, { reason: 'I know the authors' })
  await r3.del(`/papers/${pid}/conflict`)
  ok(!(await r3.get(`/conferences/${cid}/bidding`)).papers[0].has_conflict, 'C4/C5 a reviewer declares a conflict and takes it back')
  const adv = await chair.post(`/conferences/${cid}/advance`)
  ok(adv.phase === 'reviewing' && adv.detected_conflicts >= 1, 'C7 closing bidding saves the detected conflicts')

  // --- 3.2.4 assignment -------------------------------------------------------------------
  console.log('\n3.2.4 Assigning reviewers')
  const sugg = await chair.get(`/papers/${pid}/suggestions`)
  ok(sugg[0].reviewer_id === r1.id && !sugg.some(s => s.reviewer_id === r4.id), 'D2 suggestions put the eager bidder first and leave out the conflicted reviewer')
  ok(/conflict of interest/i.test(await chair.fail('POST', `/papers/${pid}/reviewers`, { reviewer_id: r4.id })),
    'trigger assigns_check refuses the conflicted reviewer')
  ok(/not allowed|program chairs/i.test(await author.fail('POST', `/papers/${pid}/reviewers`, { reviewer_id: r1.id })), 'an author cannot assign reviewers')
  const auto = await chair.post(`/conferences/${cid}/auto-assign`)
  ok(auto.assignments_made === 3 && auto.papers_still_short === 0, 'D3 the chair fills the paper with three reviewers')
  const assigned = await chair.get(`/papers/${pid}/reviewers`)
  ok(assigned.map(a => a.anon_label).join('') === 'ABC', 'D5 the reviewers get the anonymous labels A, B, C')
  await chair.del(`/papers/${pid}/reviewers/${r1.id}`)
  ok((await chair.get(`/papers/${pid}/reviewers`)).length === 2, 'D6 the chair removes a reviewer who has not submitted')
  await chair.post(`/papers/${pid}/reviewers`, { reviewer_id: r1.id })
  ok((await chair.get(`/papers/${pid}/reviewers`)).find(a => a.reviewer_id === r1.id).anon_label === 'D', 'D3 re-assigned, they get the next free label (D), so labels never clash')
  await chair.put(`/papers/${pid}/area-chair`, { area_chair_id: ac.id })
  ok((await ac.get('/ac/papers')).some(p => p.paper_id === pid), 'D4 the chair assigns the area chair')

  // --- 3.2.5 reviews -----------------------------------------------------------------------
  console.log('\n3.2.5 Writing and submitting reviews')
  const form = await r1.get(`/papers/${pid}/review`)
  ok(form.paper.authors === null && form.criteria.length === 2 && form.is_open, 'E2/E3 the review form shows the paper without authors, and the criteria')
  const full = (rating, extra = {}) => ({
    summary: 'A summary.', strengths: 'Strong.', weaknesses: 'Weak.', questions: 'Why?', overall_rating: rating, confidence: 4,
    confidential_comments: 'Only for the chairs.', scores: [{ criterion_no: 1, score: 4 }, { criterion_no: 2, score: 3 }], ...extra,
  })
  ok(/between 1 and 4/.test(await r1.fail('PUT', `/papers/${pid}/review`, full(5, { scores: [{ criterion_no: 2, score: 9 }] }))),
    'E7 a score outside the criterion\'s range is refused')
  await r1.put(`/papers/${pid}/review`, { summary: 'Draft', scores: [{ criterion_no: 1, score: 3 }] })
  ok((await r1.get(`/papers/${pid}/review`)).review.status === 'draft', 'E5 a first save creates a draft')
  ok(/every criterion/i.test(await r1.fail('PUT', `/papers/${pid}/review`, { summary: 'Draft', overall_rating: 5, confidence: 3, submit: true })),
    'E8 a review cannot be submitted until every criterion is scored')
  ok(/summary, an overall rating and a confidence/i.test(await r1.fail('PUT', `/papers/${pid}/review`,
    { summary: 'x', scores: [{ criterion_no: 1, score: 3 }, { criterion_no: 2, score: 3 }], submit: true })),
    'CHECK review_complete_to_submit refuses an incomplete review')
  const s1 = await r1.put(`/papers/${pid}/review`, full(5, { submit: true }))
  ok(s1.status === 'submitted' && Number(s1.avg_score) === 5, 'E9/E10 the review is submitted and trigger review_update_avg sets the average to 5.00')
  await r2.put(`/papers/${pid}/review`, full(4, { submit: true }))
  const s3 = await r3.put(`/papers/${pid}/review`, full(3, { submit: true }))
  ok(Number(s3.avg_score) === 4, 'after three reviews (5, 4, 3) the average is 4.00')
  ok((await r1.get('/reviews/mine')).some(r => r.paper_id === pid && r.review_status === 'submitted'), 'E1 My Reviews shows the submitted review')
  ok((await author.get(`/papers/${pid}`)).reviews.length === 0, 'F2 authors cannot read the reviews during the reviewing phase')
  const authorForum1 = await author.get(`/papers/${pid}/forum`)
  ok(authorForum1.reviews.length === 0 && authorForum1.viewer.is_author, 'forum: the author sees no reviews during the reviewing phase')
  const r1Forum = await r1.get(`/papers/${pid}/forum`)
  ok(r1Forum.reviews.length === 3 && r1Forum.reviews.filter(r => r.confidential_comments !== undefined).length === 1
    && r1Forum.reviews.every(r => r.reviewer_name === undefined),
    'forum: a reviewer who submitted reads all three reviews, but only their own confidential comments and no names')
  ok((await r1.get('/tasks')).reviews.some(t => t.paper_id === pid && t.review_status === 'submitted'), 'tasks: the reviewer\'s Official Review task is completed')

  // --- 3.2.6 rebuttal --------------------------------------------------------------------
  console.log('\n3.2.6 Paper status, anonymous reviews and the rebuttal')
  await chair.post(`/conferences/${cid}/advance`)
  const view = await author.get(`/papers/${pid}`)
  const json = JSON.stringify(view.reviews)
  ok(view.reviews.length === 3 && view.reviews[0].reviewer === 'Reviewer B', 'F2 in the rebuttal phase the author reads three reviews, labelled Reviewer B, C, D')
  ok(!json.includes('Only for the chairs') && !json.includes(r1.name) && !json.includes('reviewer_id'),
    'view author_visible_review hides reviewer identities and confidential comments')
  ok(view.reviews[0].scores.length === 2, 'F3 the author sees each criterion score')
  await author.post(`/reviews/${view.reviews[2].review_id}/rebuttals`, { content: 'We disagree, respectfully.' })
  ok((await author.get(`/papers/${pid}`)).reviews[2].rebuttals.length === 1, 'the author posts a rebuttal')
  const authorForum2 = await author.get(`/papers/${pid}/forum`)
  const af2 = JSON.stringify(authorForum2)
  ok(authorForum2.reviews.length === 3 && authorForum2.rebuttals.length === 1 && !af2.includes('Only for the chairs') && !af2.includes(r1.name)
    && authorForum2.chair == null && authorForum2.meta_review == null,
    'forum: in the rebuttal phase the author reads the reviews and the rebuttal, without identities, confidential comments or chair data')
  ok(authorForum2.paper.authors.length === 2 && authorForum2.can.rebut, 'forum: the author sees the author list and may rebut')
  ok(view.paper.status === 'submitted' && view.paper.reviews_available === 3, 'F1 the status is "submitted" and three reviews are available')

  // --- discussion, quality ratings, meta-review, decision ----------------------------------
  console.log('\nDiscussion, review quality, meta-review and decision')
  await chair.post(`/conferences/${cid}/advance`)
  await ac.post(`/papers/${pid}/discussion`, { content: 'Reviewer C, does the rebuttal change your mind?' })
  await r3.post(`/papers/${pid}/discussion`, { content: 'Somewhat; I would raise my score.', parent_post_no: 1 })
  await chair.post(`/papers/${pid}/discussion`, { content: 'Chairs only note.', visibility: 'chairs_only' })
  const rd = await r1.get(`/papers/${pid}/discussion`)
  ok(rd.posts.length === 2 && rd.posts.every(p => p.author_name === null), 'reviewers see the thread by label only, without chairs-only posts')
  ok(rd.other_reviews.length === 2, 'a reviewer who submitted can read the other reviews')
  const r1Forum2 = await r1.get(`/papers/${pid}/forum`)
  const chairForum = await chair.get(`/papers/${pid}/forum`)
  ok(r1Forum2.comments.length === 2 && r1Forum2.comments.every(c => c.author_name == null) && r1Forum2.comments[0].signature === 'Area Chair',
    'forum: reviewers see the two shared comments, signed by role only')
  ok(chairForum.comments.length === 3 && chairForum.comments.every(c => c.author_name) && chairForum.reviews.every(r => r.reviewer_name),
    'forum: the chairs see every comment and every reviewer\'s name')
  ok((await author.get(`/papers/${pid}/forum`)).comments.length === 0, 'forum: the authors never see the discussion')
  await r3.put(`/papers/${pid}/review`, full(4))
  ok(Number((await chair.get(`/papers/${pid}/full`)).paper.avg_score) === 4.33, 'a reviewer revises their score after the rebuttal; the average follows (4.33)')
  const acReviews = await ac.get('/ac/reviews')
  ok(acReviews.filter(r => r.paper_id === pid).length === 3, 'X13 the area chair sees the three submitted reviews')
  for (const [i, r] of acReviews.filter(r => r.paper_id === pid).entries())
    await ac.put(`/reviews/${r.review_id}/rating`, { rating: i === 0 ? 3 : 2, comment: 'Thanks' })
  ok(/quality rating/i.test(await ac.fail('PUT', `/reviews/${acReviews[0].review_id}/rating`, { rating: 7 })), 'CHECK review_quality_scale refuses a rating of 7')
  ok(/only rate/i.test(await r1.fail('PUT', `/reviews/${acReviews[0].review_id}/rating`, { rating: 3 })), 'X14 only the paper\'s area chair can rate its reviews')
  await ac.put(`/papers/${pid}/meta-review`, { recommendation: 'accept_oral', justification: 'Strong paper after the rebuttal.' })
  ok((await chair.get(`/papers/${pid}/full`)).meta_review.recommendation === 'accept_oral', 'the area chair writes the meta-review')

  await chair.post(`/conferences/${cid}/advance`)
  ok(/decision/i.test(await chair.fail('POST', `/conferences/${cid}/advance`)), 'decisions cannot be released while a paper is undecided')
  await chair.post(`/papers/${pid}/decision`, { decision: 'accept', presentation_type: 'oral' })
  ok((await author.get(`/papers/${pid}`)).paper.status === 'under review', 'F1 the decision stays hidden from the author until it is released')
  const venueCount = async () => (await author.get('/conferences')).find(c => c.conf_id === cid).accepted_papers
  ok((await author.get(`/researchers/${author.id}`)).record.accepted_papers === 0 && await venueCount() === 0,
    'the accepted-paper counts of the profile and the venue list do not reveal the decision before it is released')
  const hidden = await author.get(`/papers/${pid}/forum`)
  ok(hidden.meta_review === null, 'FR7 before the release the author does not see the meta-review')
  ok(hidden.paper.status === 'submitted' && hidden.decision === null && hidden.paper.presentation_type === null,
    'forum: before the release the author sees neither the decision nor the presentation type')
  ok((await author.get(`/search?term=${encodeURIComponent('Testing Databases')}`)).papers.find(p => p.paper_id === pid).presentation_type === null,
    'search: the author\'s own paper does not reveal the decision before it is released')
  ok((await other.get(`/conferences/${cid}/accepted`)).length === 0, 'the accepted papers are not listed before the release')
  ok((await chair.get(`/papers/${pid}/forum`)).decision.decision === 'accept', 'forum: the chair sees the decision')
  await chair.post(`/conferences/${cid}/advance`)
  const released = await author.get(`/papers/${pid}`)
  ok(released.paper.status === 'accepted' && released.decision.presentation_type === 'oral', 'after release the author sees: accepted, oral')
  const releasedForum = await author.get(`/papers/${pid}/forum`)
  ok(releasedForum.meta_review.recommendation === 'accept_oral' && !JSON.stringify(releasedForum).includes(ac.name),
    'FR7 after the release the author reads the meta-review, without the area chair\'s name')
  ok((await author.get(`/researchers/${author.id}`)).record.accepted_papers === 1 && await venueCount() === 1, 'and the counts include the paper')
  const publicForum = await other.get(`/papers/${pid}/forum`)
  ok(publicForum.paper.status === 'accepted' && publicForum.paper.authors.length === 2 && publicForum.reviews.length === 0 && publicForum.meta_review === null && publicForum.viewer.can_read_file,
    'forum: once released, anyone reads the accepted paper with its authors, but not its reviews')
  ok((await other.get(`/conferences/${cid}/accepted`)).some(p => p.paper_id === pid && p.presentation_type === 'oral'), 'the venue lists the paper under Accept (Oral)')
  ok((await other.get(`/search?term=${encodeURIComponent('Testing Databases')}`)).papers.some(p => p.paper_id === pid), 'search: anyone finds the accepted paper')
  const cr = new FormData(); cr.set('file', pdf('camera ready'), 'final.pdf')
  ok((await author.upload(`/papers/${pid}/versions`, cr)).version_type === 'camera_ready', 'the author uploads the camera-ready version')

  // --- program --------------------------------------------------------------------------------
  console.log('\nProgram')
  const session = { title: 'Oral Session 1', session_type: 'oral', session_date: day(VENUE_DAY), start_time: '10:00', end_time: '11:30', building_code: 'EB', room_no: '204', chair_id: ac.id }
  const { session_id: sid } = await chair.post(`/conferences/${cid}/sessions`, session)
  ok(/already booked/i.test(await chair.fail('POST', `/conferences/${cid}/sessions`, { ...session, title: 'Clash', start_time: '11:00', end_time: '12:00' })),
    'trigger session_room_free: a room cannot hold two overlapping sessions')
  const race = await Promise.all(['Race A', 'Race B'].map(title => call('POST', `/conferences/${cid}/sessions`, chair.token, { ...session, title, start_time: '15:00', end_time: '16:00' })))
  ok(race.map(r => r.status).sort().join() === '200,400', 'two bookings of the same room at the same moment: only one succeeds')
  await chair.del(`/conferences/${cid}/sessions/${race.find(r => r.status === 200).data.session_id}`)
  const next = await chair.post(`/conferences/${cid}/sessions`, { ...session, title: 'Next', start_time: '11:30', end_time: '12:00' })
  await chair.del(`/conferences/${cid}/sessions/${next.session_id}`)
  ok(true, 'a session may start when the previous one in the room ends')
  ok(/conference days/i.test(await chair.fail('POST', `/conferences/${cid}/sessions`, { ...session, session_date: day(VENUE_DAY + 100) })), 'sessions must be on a conference day')
  await chair.put(`/papers/${pid}/session`, { session_id: sid })
  await chair.post(`/conferences/${cid}/advance`)
  const program = await author.get(`/conferences/${cid}/program`)
  ok(program.sessions[0].papers[0].paper_id === pid, 'the published program lists the paper in its session')
  ok((await other.get(`/conferences/${cid}/program`)).sessions.length === 1, 'any logged-in researcher can read the program')

  // --- track record -----------------------------------------------------------------------------
  console.log('\nTrack record')
  const profile = await author.get(`/researchers/${r1.id}`)
  ok(profile.record.reviews_written >= 1 && Number(profile.record.on_time_rate) === 1 && profile.record.verified_pubs === 1,
    'X15 the reviewer\'s profile counts the review, the on-time rate and the verified publication')
  const authorProfile = await r1.get(`/researchers/${author.id}`)
  ok(authorProfile.record.accepted_papers === 1, 'the author\'s track record counts the accepted paper')
  const top = await author.get('/top-reviewers')
  ok(Array.isArray(top), 'X16 the Top Reviewers list loads')
  ok((await chair.post(`/conferences/${cid}/advance`)).phase === 'completed', 'the chair marks the conference as completed')

  await chairRules({ admin, conf, chair, author, coauthor, other, r1, r2, r3, db })
  console.log(`\nAll ${passed} checks passed.`)
}

// A second conference for the rules of functionalities 2 and 3: score disagreement, additional reviewers,
// decisions, a chair with a paper of their own, camera-ready removal, parallel sessions, reports, guests.
async function chairRules({ admin, conf, chair, author, coauthor, other, r1, r2, r3, db }) {
  console.log('\nDecision rules, program rules and administration')
  const cochair = await register('Ceren', 'Cochair', `Cochair College ${RUN}`, [db])
  const { conf_id: cid } = await chair.post('/conferences', {
    ...conf, name: `Second Test Conference ${RUN}`, acronym: `E2F${RUN}`.toUpperCase(), start_date: day(VENUE_DAY + 1), end_date: day(VENUE_DAY + 2),
    min_pubs_reviewer: 0, max_submissions_per_author: 3, max_papers_per_reviewer: 6, min_reviewers_per_paper: 2,
    criteria: [{ name: 'Quality', min_score: 1, max_score: 5 }],
  })
  await chair.post(`/conferences/${cid}/chairs`, { email: cochair.email })
  await admin.post(`/admin/conferences/${cid}/approval`, { decision: 'approved' })
  const advance = () => chair.post(`/conferences/${cid}/advance`)
  await advance()
  for (const r of [r1, r2, r3]) {
    await chair.post(`/conferences/${cid}/invites`, { researcher_id: r.id, track_no: 1, role: 'reviewer', max_load: 6 })
    await r.post('/invites/respond', { conf_id: cid, track_no: 1, response: 'accepted' })
  }
  const submit = async (who, title, ids) => {
    const f = new FormData()
    f.set('track_no', '1'); f.set('title', `${title} ${RUN}`); f.set('abstract', 'An abstract.'); f.set('author_ids', JSON.stringify(ids))
    f.set('keywords', '["rules"]'); f.set('area_ids', `[${db}]`); f.set('file', pdf(), 'paper.pdf')
    return (await who.upload(`/conferences/${cid}/papers`, f)).paper_id
  }
  const A = await submit(author, 'Disputed Paper', [author.id, coauthor.id])
  const B = await submit(author, 'Agreed Paper', [author.id])
  const C = await submit(chair, 'Paper of the Chair', [chair.id])
  const D = await submit(other, 'Late Paper', [other.id])
  await advance(); await advance()

  ok(/another program chair/i.test(await chair.fail('POST', `/papers/${C}/reviewers`, { reviewer_id: r1.id })), 'a chair cannot assign reviewers to their own paper')
  for (const [who, p] of [[chair, A], [chair, B], [cochair, C], [chair, D]])
    for (const r of [r1, r2]) await who.post(`/papers/${p}/reviewers`, { reviewer_id: r.id })
  const review = (r, p, rating) => r.put(`/papers/${p}/review`, { summary: 'S', overall_rating: rating, confidence: 3, scores: [{ criterion_no: 1, score: 3 }], submit: true })
  for (const [r, p, n] of [[r1, A, 6], [r2, A, 2], [r1, B, 5], [r2, B, 5], [r1, C, 4], [r2, C, 5], [r1, D, 4]]) await review(r, p, n)

  const list = await chair.get(`/conferences/${cid}/papers`), row = (l, p) => l.find(x => x.paper_id === p)
  ok(row(list, A).score_gap === 4 && row(list, B).score_gap === 0 && row(list, D).reviews_submitted === 1 && row(list, D).assigned === 2,
    '2(b) the paper list shows the score disagreement (6 and 2 give 4) and the completed reviews')
  ok(row(list, C).own_paper == 1 && row(list, C).avg_score === null && row(list, C).score_gap === null, 'the chair does not see the scores of their own paper')
  ok(row(await cochair.get(`/conferences/${cid}/papers`), C).score_gap === 1, 'the co-chair does')
  const ownForum = await chair.get(`/papers/${C}/forum`)
  ok(!ownForum.viewer.is_chair && ownForum.reviews.length === 0 && ownForum.chair === null, 'forum: the chair opens their own paper as an author, without reviews or reviewer names')
  for (const p of ['full', 'reviewers', 'discussion', 'suggestions'])
    if ((await call('GET', `/papers/${C}/${p}`, chair.token)).status !== 403) throw new Error(`FAILED: /papers/{own}/${p} is open to its chair-author`)
  ok(true, 'reviewer names, discussion and suggestions of their own paper are refused too')

  await advance(); await advance()
  await chair.post(`/papers/${A}/reviewers`, { reviewer_id: r3.id })
  ok((await r3.get(`/papers/${A}/forum`)).my_review.can_edit, '2(b) an additional reviewer is added in the discussion phase and gets an open review form')
  ok(Number((await review(r3, A, 4)).avg_score) === 4 && (await chair.get(`/papers/${A}/reviewers`)).at(-1).review_status === 'submitted', 'their review counts towards the average')
  await advance()

  const accept = (type = 'oral') => ({ decision: 'accept', presentation_type: type })
  ok(/every assigned review/i.test(await chair.fail('POST', `/papers/${D}/decision`, accept())), '2(c) trigger paper_decision_check refuses a decision while a review is missing')
  await chair.del(`/papers/${D}/reviewers/${r2.id}`)
  await chair.post(`/papers/${D}/decision`, accept('poster'))
  ok(true, 'after the missing reviewer is removed the paper can be decided')
  ok(/another program chair/i.test(await chair.fail('POST', `/papers/${C}/decision`, accept())), '2(c) a chair cannot decide on their own paper')
  await cochair.post(`/papers/${C}/decision`, accept())
  ok(row(await chair.get(`/conferences/${cid}/papers`), C).status === 'submitted', 'the co-chair decides; the chair-author does not see it before the release')
  for (const p of [A, B]) await chair.post(`/papers/${p}/decision`, accept())
  await advance()

  const slot = { session_type: 'oral', session_date: day(VENUE_DAY + 1), start_time: '10:00', end_time: '11:00' }
  const { session_id: s1 } = await chair.post(`/conferences/${cid}/sessions`, { ...slot, title: 'Session One', building_code: 'EA', room_no: '409' })
  const { session_id: s2 } = await chair.post(`/conferences/${cid}/sessions`, { ...slot, title: 'Session Two', building_code: 'EB', room_no: '204', start_time: '10:30', end_time: '11:30' })
  ok((await chair.put(`/papers/${A}/session`, { session_id: s1 })).warnings.length === 0, 'placing a first paper gives no warning')
  const warned = await chair.put(`/papers/${B}/session`, { session_id: s2 })
  ok(warned.warnings.length === 1 && warned.warnings[0].includes(author.name), '2(e) the chair is warned that an author has papers in two parallel sessions')
  ok((await chair.get(`/conferences/${cid}/program`)).warnings.length === 1, 'the warning stays on the Program page')
  await chair.put(`/papers/${D}/session`, { session_id: s1 })
  for (const [who, p] of [[author, A], [author, B], [chair, C]]) {
    const f = new FormData(); f.set('file', pdf('final'), 'final.pdf'); await who.upload(`/papers/${p}/versions`, f)
  }
  ok((await call('GET', `/public/venues/${cid}/program`)).status === 404, 'guests cannot read the program before it is published')
  ok((await chair.get(`/conferences/${cid}/overview`)).missing_camera_ready === 1, 'the chair sees that one camera-ready version is missing')
  ok((await advance()).removed_papers === 1, '2(d) trigger conference_drop_unfinished removes the paper without a camera-ready version')
  const inProgram = (await author.get(`/conferences/${cid}/program`)).sessions.flatMap(s => s.papers).map(p => p.paper_id)
  ok(inProgram.includes(A) && inProgram.includes(B) && !inProgram.includes(D), 'it is no longer in the program')
  const late = (await other.get(`/papers/${D}/forum`)).paper
  ok(late.status === 'removed' && late.missed_camera_ready, 'its author sees why')

  const guest = p => call('GET', p, null).then(must)
  ok((await guest(`/public/venues/${cid}/program`)).length === 2, 'FR3 guests read the published program without logging in')
  const found = await guest(`/public/papers?conf_id=${cid}&q=Asli`)
  ok(found.length === 2 && !JSON.stringify(found).includes('@'), 'FR3 guests search the accepted papers by author; no e-mail addresses are shown')
  ok((await guest(`/public/papers?conf_id=${cid}&q=Late`)).length === 0, 'the removed paper is not in the proceedings')

  const [t] = await admin.get(`/admin/reports/tracks?conf_id=${cid}`)
  ok(t.submissions === 4 && t.accepted === 4 && Number(t.acceptance_rate) === 100, '3(b) report: submissions and acceptance rate per track')
  const work = await admin.get(`/admin/reports/reviewers?conf_id=${cid}&sort=assigned`)
  ok(work.length === 3 && work[0].user_id === r1.id && Number(work[0].assigned) === 4 && Number(work[0].completed) === 4 && work[0].avg_days !== null,
    '3(b) report: reviewer workload and average completion time')
  const active = (await admin.get('/admin/reports/authors?year=2030&min_papers=3')).find(x => x.user_id === author.id)
  ok(active && Number(active.papers) === 3 && Number(active.conferences) === 2, '3(b) report: the most active authors across conferences')
  ok((await call('GET', '/admin/reports/tracks', chair.token)).status === 403, 'only administrators read the reports')

  const { area_id } = await admin.post('/admin/areas', { name: `Area ${RUN}` })
  await admin.put(`/admin/areas/${area_id}`, { name: `Renamed ${RUN}` })
  ok((await guest('/areas')).some(a => a.name === `Renamed ${RUN}`), '3(a) an administrator adds and renames a research area')
  await admin.del(`/admin/areas/${area_id}`)
  ok(/in use/i.test(await admin.fail('DELETE', `/admin/areas/${db}`)), '3(a) an unused area can be deleted, one that is in use cannot')
  await admin.post(`/admin/users/${r3.id}/status`, { account_status: 'suspended' })
  ok((await call('GET', '/tasks', r3.token)).status === 401, '3(a) a suspended user loses access at once')
  await admin.post(`/admin/users/${r3.id}/status`, { account_status: 'active' })
  ok((await call('GET', '/tasks', r3.token)).status === 200, 'and gets it back when reactivated')
}

main().catch(e => {
  console.error(`\n${e.message}\n(${passed} checks passed before this)`)
  process.exit(1)
})
