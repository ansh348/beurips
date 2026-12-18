import type { Row } from '../api'
import { Field, toDateInput, toInput } from '../ui'

export type ConfForm = Record<string, string>

export function confFormFrom(c?: Row): ConfForm {
  const d = (days: number, h = 23, m = 59) => {
    const x = new Date()
    x.setDate(x.getDate() + days)
    x.setHours(h, m, 0, 0)
    const pad = (n: number) => String(n).padStart(2, '0')
    return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}T${pad(x.getHours())}:${pad(x.getMinutes())}`
  }
  if (!c) {
    return {
      name: '', acronym: '', year: String(new Date().getFullYear() + 1), description: '', review_mode: 'double_blind', location: 'Ankara',
      start_date: d(150).slice(0, 10), end_date: d(152).slice(0, 10),
      submission_deadline: d(45), review_deadline: d(85), rebuttal_start: d(88, 9, 0), rebuttal_end: d(95),
      decision_date: d(105), camera_ready_deadline: d(125),
      min_pubs_reviewer: '0', min_reviews_ac: '0', min_quality_ac: '0',
      max_submissions_per_author: '5', max_papers_per_reviewer: '8', min_reviewers_per_paper: '3',
    }
  }
  return {
    name: c.name ?? '', acronym: c.acronym ?? '', year: String(c.year ?? ''), description: c.description ?? '',
    review_mode: c.review_mode, location: c.location ?? '',
    start_date: toDateInput(c.start_date), end_date: toDateInput(c.end_date),
    submission_deadline: toInput(c.submission_deadline), review_deadline: toInput(c.review_deadline),
    rebuttal_start: toInput(c.rebuttal_start), rebuttal_end: toInput(c.rebuttal_end),
    decision_date: toInput(c.decision_date), camera_ready_deadline: toInput(c.camera_ready_deadline),
    min_pubs_reviewer: String(c.min_pubs_reviewer), min_reviews_ac: String(c.min_reviews_ac), min_quality_ac: String(c.min_quality_ac),
    max_submissions_per_author: String(c.max_submissions_per_author), max_papers_per_reviewer: String(c.max_papers_per_reviewer),
    min_reviewers_per_paper: String(c.min_reviewers_per_paper),
  }
}

export function ConferenceFields({ form, setForm }: { form: ConfForm; setForm: (f: ConfForm) => void }) {
  const bind = (k: string) => ({ value: form[k] ?? '', onChange: (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value }) })
  return (
    <div className="stack">
      <div className="grid3">
        <Field label="Name" className="span2"><input required {...bind('name')} /></Field>
        <div className="grid2">
          <Field label="Acronym"><input required maxLength={20} {...bind('acronym')} /></Field>
          <Field label="Year"><input required type="number" {...bind('year')} /></Field>
        </div>
      </div>
      <Field label="Description"><textarea {...bind('description')} /></Field>
      <div className="grid4">
        <Field label="Location"><input required {...bind('location')} /></Field>
        <Field label="First day"><input required type="date" {...bind('start_date')} /></Field>
        <Field label="Last day"><input required type="date" {...bind('end_date')} /></Field>
        <Field label="Review mode">
          <select {...bind('review_mode')}><option value="double_blind">Double-blind</option><option value="single_blind">Single-blind</option></select>
        </Field>
      </div>
      <h3>Deadlines</h3>
      <div className="grid3">
        <Field label="Submissions close"><input required type="datetime-local" {...bind('submission_deadline')} /></Field>
        <Field label="Reviews due"><input required type="datetime-local" {...bind('review_deadline')} /></Field>
        <Field label="Decisions"><input required type="datetime-local" {...bind('decision_date')} /></Field>
        <Field label="Rebuttal opens"><input required type="datetime-local" {...bind('rebuttal_start')} /></Field>
        <Field label="Rebuttal closes"><input required type="datetime-local" {...bind('rebuttal_end')} /></Field>
        <Field label="Camera-ready due"><input required type="datetime-local" {...bind('camera_ready_deadline')} /></Field>
      </div>
      <h3>Limits</h3>
      <div className="grid3">
        <Field label="Submissions per author"><input type="number" min={1} {...bind('max_submissions_per_author')} /></Field>
        <Field label="Papers per reviewer"><input type="number" min={1} {...bind('max_papers_per_reviewer')} /></Field>
        <Field label="Reviewers per paper"><input type="number" min={1} {...bind('min_reviewers_per_paper')} /></Field>
      </div>
      <h3>Committee eligibility</h3>
      <div className="grid3">
        <Field label="Reviewers: verified publications" hint="Minimum number of verified publications."><input type="number" min={0} {...bind('min_pubs_reviewer')} /></Field>
        <Field label="Area chairs: past reviews" hint="Minimum number of submitted reviews."><input type="number" min={0} {...bind('min_reviews_ac')} /></Field>
        <Field label="Area chairs: review quality" hint="Minimum average quality rating (0–3)."><input type="number" min={0} max={3} step={0.1} {...bind('min_quality_ac')} /></Field>
      </div>
    </div>
  )
}
