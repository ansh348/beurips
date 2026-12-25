-- BeurIPS: views (Design Report, Section 4.1).

-- 4.1.1 A reviewer's limit in a conference next to the papers already assigned.
CREATE VIEW reviewer_load AS
SELECT rf.reviewer_id,
       rf.conf_id,
       LEAST(MAX(rf.max_load), MAX(c.max_papers_per_reviewer)) AS capacity,
       (SELECT COUNT(*)
          FROM assigns a
          JOIN paper p ON p.paper_id = a.paper_id
         WHERE a.reviewer_id = rf.reviewer_id
           AND p.conf_id = rf.conf_id) AS assigned
FROM reviews_for rf
JOIN conference c ON c.conf_id = rf.conf_id
GROUP BY rf.reviewer_id, rf.conf_id;

-- 4.1.2 Conflicts the system detects: earlier co-authorship and shared affiliation.
CREATE VIEW auto_conflict AS
SELECT DISTINCT rf.reviewer_id, p.paper_id, 'co-authorship' AS reason
FROM paper p
JOIN writes wa      ON wa.paper_id = p.paper_id                                   -- an author of the paper
JOIN writes wo      ON wo.author_id = wa.author_id AND wo.paper_id <> p.paper_id  -- another paper of that author
JOIN paper po       ON po.paper_id = wo.paper_id AND po.submitted_at < p.submitted_at
JOIN writes wr      ON wr.paper_id = po.paper_id AND wr.author_id <> wa.author_id -- a co-author on that earlier paper
JOIN reviews_for rf ON rf.reviewer_id = wr.author_id AND rf.conf_id = p.conf_id   -- who reviews for this conference
UNION
SELECT rf.reviewer_id, p.paper_id, 'same affiliation'
FROM paper p
JOIN writes w       ON w.paper_id = p.paper_id
JOIN users ua       ON ua.user_id = w.author_id
JOIN reviews_for rf ON rf.conf_id = p.conf_id AND rf.reviewer_id <> w.author_id
JOIN users ur       ON ur.user_id = rf.reviewer_id
WHERE ua.affiliation = ur.affiliation;

-- 4.1.3 What authors may see of a review: no reviewer identity, no confidential comments.
CREATE VIEW author_visible_review AS
SELECT r.review_id,
       r.paper_id,
       a.anon_label,
       r.summary,
       r.strengths,
       r.weaknesses,
       r.questions,
       r.overall_rating,
       r.confidence,
       r.submitted_at
FROM review r
JOIN assigns a    ON a.reviewer_id = r.reviewer_id AND a.paper_id = r.paper_id
JOIN paper p      ON p.paper_id = r.paper_id
JOIN conference c ON c.conf_id = p.conf_id
WHERE r.status = 'submitted'
  AND c.phase IN ('rebuttal', 'discussion', 'decision', 'camera_ready', 'program', 'completed');

-- 4.1.4 The derived track-record attributes of Researcher. An accepted paper counts once the
-- decisions are released, so the number does not give a decision away early.
CREATE VIEW researcher_track_record AS
SELECT r.user_id AS researcher_id,
       u.first_name,
       u.last_name,
       u.affiliation,
       (SELECT COUNT(*)
          FROM publication_record pr
         WHERE pr.researcher_id = r.user_id
           AND pr.verified_at IS NOT NULL) AS verified_pubs,
       (SELECT COUNT(*)
          FROM writes w
          JOIN paper p      ON p.paper_id = w.paper_id
          JOIN conference c ON c.conf_id = p.conf_id
         WHERE w.author_id = r.user_id
           AND p.status = 'accepted'
           AND c.phase IN ('camera_ready', 'program', 'completed')) AS accepted_papers,
       (SELECT COUNT(*)
          FROM review rv
         WHERE rv.reviewer_id = r.user_id
           AND rv.status = 'submitted') AS reviews_written,
       (SELECT ROUND(AVG(CASE WHEN rv.submitted_at <= a.due_date THEN 1 ELSE 0 END), 2)
          FROM review rv
          JOIN assigns a ON a.reviewer_id = rv.reviewer_id AND a.paper_id = rv.paper_id
         WHERE rv.reviewer_id = r.user_id
           AND rv.status = 'submitted') AS on_time_rate,
       (SELECT ROUND(AVG(rt.rating), 2)
          FROM rates rt
          JOIN review rv ON rv.review_id = rt.review_id
         WHERE rv.reviewer_id = r.user_id) AS avg_review_quality
FROM researcher r
JOIN users u ON u.user_id = r.user_id;

-- 4.1.5 Review progress and score disagreement of a paper (functionality 2(b)):
-- score_gap is the difference between the highest and the lowest overall rating.
CREATE VIEW paper_score_summary AS
SELECT p.paper_id,
       p.conf_id,
       COUNT(a.reviewer_id) AS assigned,
       COUNT(r.review_id)   AS completed,
       MIN(r.overall_rating) AS lowest,
       MAX(r.overall_rating) AS highest,
       MAX(r.overall_rating) - MIN(r.overall_rating) AS score_gap
FROM paper p
LEFT JOIN assigns a ON a.paper_id = p.paper_id
LEFT JOIN review r  ON r.reviewer_id = a.reviewer_id
                   AND r.paper_id = a.paper_id
                   AND r.status = 'submitted'
GROUP BY p.paper_id, p.conf_id;

-- 4.1.6 Admin report: submissions and acceptance rate per track (functionality 3(b)).
-- The rate counts decided papers only.
CREATE VIEW track_statistics AS
SELECT t.conf_id,
       t.track_no,
       COUNT(p.paper_id) AS submissions,
       COUNT(CASE WHEN p.status = 'withdrawn'  THEN 1 END) AS withdrawn,
       COUNT(CASE WHEN p.decision = 'accept'   THEN 1 END) AS accepted,
       COUNT(CASE WHEN p.decision = 'reject'   THEN 1 END) AS rejected,
       ROUND(100 * COUNT(CASE WHEN p.decision = 'accept' THEN 1 END)
                 / NULLIF(COUNT(p.decision), 0), 1) AS acceptance_rate
FROM track t
LEFT JOIN paper p ON p.conf_id = t.conf_id AND p.track_no = t.track_no
GROUP BY t.conf_id, t.track_no;

-- 4.1.7 Admin report: reviewer workload and average review completion time (3(b)).
CREATE VIEW reviewer_workload AS
SELECT a.reviewer_id,
       p.conf_id,
       COUNT(*) AS assigned,
       COUNT(r.review_id) AS completed,
       COUNT(CASE WHEN r.submitted_at > a.due_date
                    OR (r.review_id IS NULL AND a.due_date < NOW()) THEN 1 END) AS late,
       ROUND(AVG(TIMESTAMPDIFF(HOUR, a.assigned_at, r.submitted_at)) / 24, 1) AS avg_days
FROM assigns a
JOIN paper p       ON p.paper_id = a.paper_id
LEFT JOIN review r ON r.reviewer_id = a.reviewer_id
                  AND r.paper_id = a.paper_id
                  AND r.status = 'submitted'
GROUP BY a.reviewer_id, p.conf_id;

-- 4.1.8 Authors with papers in two sessions of a conference that overlap in time (2(e)).
-- Any author may present, so every author of both papers counts.
CREATE VIEW parallel_presentation AS
SELECT s1.conf_id,
       w1.author_id,
       p1.paper_id AS paper_1, s1.session_id AS session_1,
       p2.paper_id AS paper_2, s2.session_id AS session_2
FROM session s1
JOIN session s2 ON s2.conf_id = s1.conf_id
               AND s2.session_id <> s1.session_id
               AND s2.session_date = s1.session_date
               AND s1.start_time < s2.end_time
               AND s2.start_time < s1.end_time
JOIN paper p1  ON p1.session_id = s1.session_id
JOIN paper p2  ON p2.session_id = s2.session_id AND p1.paper_id < p2.paper_id
JOIN writes w1 ON w1.paper_id = p1.paper_id
JOIN writes w2 ON w2.paper_id = p2.paper_id AND w2.author_id = w1.author_id;
