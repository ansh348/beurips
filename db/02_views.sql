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

-- 4.1.4 The derived track-record attributes of Researcher.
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
          JOIN paper p ON p.paper_id = w.paper_id
         WHERE w.author_id = r.user_id
           AND p.status = 'accepted') AS accepted_papers,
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
