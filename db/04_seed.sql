-- BeurIPS: demonstration data (Design Report, Section 5: "a script that fills the
-- database with mock conferences, papers and reviews for the demo").
--
-- Every date is relative to NOW(), so the demo stays meaningful whenever it is loaded.
-- Reviews are inserted as drafts and then submitted, and committee invitations are
-- inserted as pending and then accepted, so the triggers of Section 4.2 do their work.
--
-- Every account's password is: beurips123
SET NAMES utf8mb4;
SET @pw = '$2a$10$w8NntHtlkSxqsXxorG4Lm.pYzc3g7pJIntfX.WylVUXAUJt4I1xbO';

-- Users --------------------------------------------------------------------------

INSERT INTO users (user_id, email, password_hash, first_name, last_name, affiliation, country, created_at) VALUES
 (1,  'admin@beurips.dev',  @pw, 'Deniz',  'Arslan',  'Bilkent University',                  'Türkiye',     NOW() - INTERVAL 400 DAY),
 (2,  'elif@beurips.dev',   @pw, 'Elif',   'Kaya',    'Bilkent University',                  'Türkiye',     NOW() - INTERVAL 380 DAY),
 (3,  'ayse@beurips.dev',   @pw, 'Ayşe',   'Demir',   'Middle East Technical University',    'Türkiye',     NOW() - INTERVAL 370 DAY),
 (4,  'can@beurips.dev',    @pw, 'Can',    'Yıldız',  'Koç University',                      'Türkiye',     NOW() - INTERVAL 365 DAY),
 (5,  'zeynep@beurips.dev', @pw, 'Zeynep', 'Aydın',   'Sabancı University',                  'Türkiye',     NOW() - INTERVAL 360 DAY),
 (6,  'mehmet@beurips.dev', @pw, 'Mehmet', 'Öztürk',  'Hacettepe University',                'Türkiye',     NOW() - INTERVAL 355 DAY),
 (7,  'lena@beurips.dev',   @pw, 'Lena',   'Fischer', 'ETH Zürich',                          'Switzerland', NOW() - INTERVAL 350 DAY),
 (8,  'arjun@beurips.dev',  @pw, 'Arjun',  'Patel',   'University of Toronto',               'Canada',      NOW() - INTERVAL 345 DAY),
 (9,  'sofia@beurips.dev',  @pw, 'Sofia',  'Rossi',   'Politecnico di Milano',               'Italy',       NOW() - INTERVAL 340 DAY),
 (10, 'emre@beurips.dev',   @pw, 'Emre',   'Çelik',   'Bilkent University',                  'Türkiye',     NOW() - INTERVAL 335 DAY),
 (11, 'hana@beurips.dev',   @pw, 'Hana',   'Sato',    'University of Tokyo',                 'Japan',       NOW() - INTERVAL 330 DAY),
 (12, 'omar@beurips.dev',   @pw, 'Omar',   'Haddad',  'EPFL',                                'Switzerland', NOW() - INTERVAL 325 DAY),
 (13, 'mert@beurips.dev',   @pw, 'Mert',   'Kaplan',  'Middle East Technical University',    'Türkiye',     NOW() - INTERVAL 320 DAY),
 (14, 'grace@beurips.dev',  @pw, 'Grace',  'Liu',     'Stanford University',                 'USA',         NOW() - INTERVAL 315 DAY);
ALTER TABLE users AUTO_INCREMENT = 100;

INSERT INTO administrator (user_id, admin_since) VALUES (1, CURDATE() - INTERVAL 400 DAY);

INSERT INTO researcher (user_id, orcid, homepage_url) VALUES
 (2,  '0000-0002-1825-0097', 'https://cs.bilkent.edu.tr/~ekaya'),
 (3,  '0000-0001-5109-3700', NULL),
 (4,  '0000-0002-9079-593X', NULL),
 (5,  NULL, NULL), (6, NULL, NULL),
 (7,  '0000-0003-1415-9265', NULL),
 (8,  NULL, NULL), (9, NULL, NULL), (10, NULL, NULL), (11, NULL, NULL),
 (12, NULL, NULL), (13, NULL, NULL), (14, NULL, NULL);

INSERT INTO program_chair (user_id) VALUES (2), (5), (12);
INSERT INTO author        (user_id) VALUES (9), (10), (11), (12), (13);
INSERT INTO reviewer      (user_id) VALUES (3), (4), (5), (6), (8), (12), (14);
INSERT INTO area_chair    (user_id) VALUES (3), (7);

-- Catalogue ----------------------------------------------------------------------

INSERT INTO department (dept_code, name, faculty) VALUES
 ('CS',   'Computer Engineering',                    'Faculty of Engineering'),
 ('EEE',  'Electrical and Electronics Engineering',  'Faculty of Engineering'),
 ('IE',   'Industrial Engineering',                  'Faculty of Engineering'),
 ('MATH', 'Mathematics',                             'Faculty of Science'),
 ('PSY',  'Psychology',                              'Faculty of Economics, Administrative and Social Sciences');

INSERT INTO research_area (area_id, name) VALUES
 (1, 'Databases'), (2, 'Machine Learning'), (3, 'Computer Vision'),
 (4, 'Natural Language Processing'), (5, 'Human-Computer Interaction'),
 (6, 'Systems'), (7, 'Security and Privacy'), (8, 'Theory'),
 (9, 'Information Retrieval'), (10, 'Robotics');

INSERT INTO building (building_code, name) VALUES
 ('EA', 'Engineering Building A'),
 ('EB', 'Engineering Building B'),
 ('B',  'Faculty of Business Administration');

INSERT INTO room (building_code, room_no, capacity, room_type) VALUES
 ('EA', 'Z01', 300, 'auditorium'),
 ('EA', '409',  40, 'seminar_room'),
 ('EA', '502',  60, 'classroom'),
 ('EB', '101', 150, 'lecture_hall'),
 ('EB', '204',  30, 'seminar_room'),
 ('B',  'Z08', 250, 'auditorium');

INSERT INTO has_expertise (researcher_id, area_id, level) VALUES
 (2, 1, 'expert'), (2, 6, 'experienced'),
 (3, 1, 'expert'), (3, 9, 'experienced'),
 (4, 1, 'experienced'), (4, 2, 'expert'),
 (5, 2, 'expert'), (5, 5, 'experienced'),
 (6, 1, 'experienced'), (6, 6, 'familiar'),
 (7, 1, 'expert'), (7, 2, 'experienced'),
 (8, 2, 'expert'), (8, 3, 'experienced'),
 (9, 1, 'experienced'), (9, 2, 'familiar'),
 (10, 1, 'experienced'),
 (11, 2, 'expert'), (11, 4, 'experienced'),
 (12, 2, 'experienced'), (12, 6, 'expert'),
 (13, 2, 'familiar'), (13, 1, 'familiar'),
 (14, 1, 'experienced'), (14, 2, 'experienced'), (14, 4, 'expert');

-- Publication records (some verified, some waiting for an administrator) -----------

INSERT INTO publication_record (researcher_id, record_no, title, venue, year, doi, verified_by, verified_at) VALUES
 (3, 1, 'Cost-Based Pruning of Recursive Queries',               'VLDB',    2023, '10.5555/demo.2023.0101', 1, NOW() - INTERVAL 300 DAY),
 (3, 2, 'Sampling Joins Without Replacement',                    'SIGMOD',  2024, '10.5555/demo.2024.0102', 1, NOW() - INTERVAL 200 DAY),
 (4, 1, 'Gradient-Free Tuning of Database Knobs',                'ICML',    2023, '10.5555/demo.2023.0201', 1, NOW() - INTERVAL 290 DAY),
 (4, 2, 'Learned Buffer Replacement',                            'CIDR',    2025, '10.5555/demo.2025.0202', 1, NOW() - INTERVAL 120 DAY),
 (5, 1, 'Calibrated Uncertainty for Interactive Labelling',      'CHI',     2024, '10.5555/demo.2024.0301', 1, NOW() - INTERVAL 210 DAY),
 (5, 2, 'Explaining Model Errors to Non-Experts',                'IUI',     2026, '10.5555/demo.2026.0302', NULL, NULL),
 (6, 1, 'Log-Structured Storage on Persistent Memory',           'EuroSys', 2022, '10.5555/demo.2022.0401', 1, NOW() - INTERVAL 280 DAY),
 (7, 1, 'Adaptive Query Processing Revisited',                   'VLDB',    2021, '10.5555/demo.2021.0501', 1, NOW() - INTERVAL 330 DAY),
 (7, 2, 'Robustness Metrics for Query Optimisers',               'SIGMOD',  2023, '10.5555/demo.2023.0502', 1, NOW() - INTERVAL 330 DAY),
 (7, 3, 'Benchmarking Learned Components',                       'PVLDB',   2025, '10.5555/demo.2025.0503', 1, NOW() - INTERVAL 100 DAY),
 (8, 1, 'Self-Supervised Depth from Sparse Views',               'CVPR',    2024, '10.5555/demo.2024.0601', 1, NOW() - INTERVAL 220 DAY),
 (12, 1, 'Scheduling Inference on Shared Accelerators',          'OSDI',    2024, '10.5555/demo.2024.0701', 1, NOW() - INTERVAL 230 DAY),
 (14, 1, 'Retrieval-Augmented Query Rewriting',                  'ACL',     2024, '10.5555/demo.2024.0801', 1, NOW() - INTERVAL 240 DAY),
 (14, 2, 'Tabular Foundation Models: A Survey',                  'TMLR',    2025, '10.5555/demo.2025.0802', 1, NOW() - INTERVAL 90 DAY),
 (9, 1, 'Workload Forecasting for Cloud Databases',              'ICDE',    2025, '10.5555/demo.2025.0901', NULL, NULL),
 (11, 1, 'Token Pruning for Efficient Transformers',             'NeurIPS', 2024, '10.5555/demo.2024.1001', NULL, NULL);

-- ===================================================================================
-- Conference 1: BeurIPS 2026, finished reviewing, program published.
-- ===================================================================================

INSERT INTO conference (conf_id, name, acronym, year, description, review_mode, phase, location, start_date, end_date,
    submission_deadline, review_deadline, rebuttal_start, rebuttal_end, decision_date, camera_ready_deadline,
    min_pubs_reviewer, min_reviews_ac, min_quality_ac, max_submissions_per_author, max_papers_per_reviewer, min_reviewers_per_paper,
    approved_by, approval_decision, approval_decided_at)
VALUES (1, 'Bilkent Conference on Learning and Data Systems', 'BeurIPS', 2026,
    'The annual Bilkent meeting on machine learning, data systems and everything in between.',
    'double_blind', 'program', 'Ankara', CURDATE() + INTERVAL 30 DAY, CURDATE() + INTERVAL 32 DAY,
    NOW() - INTERVAL 150 DAY, NOW() - INTERVAL 110 DAY, NOW() - INTERVAL 105 DAY, NOW() - INTERVAL 98 DAY,
    NOW() - INTERVAL 90 DAY, NOW() - INTERVAL 45 DAY,
    0, 0, 0, 5, 4, 3,
    1, 'approved', NOW() - INTERVAL 200 DAY);

INSERT INTO chairs (chair_id, conf_id, is_general_chair) VALUES (2, 1, TRUE);
INSERT INTO covers (conf_id, area_id) VALUES (1, 1), (1, 2), (1, 6);
INSERT INTO track (conf_id, track_no, name, description, submission_deadline, dept_code) VALUES
 (1, 1, 'Data Systems',     'Query processing, storage, transactions and learned database components.', NULL, 'CS'),
 (1, 2, 'Machine Learning', 'Learning algorithms, efficient models and their evaluation.',               NULL, 'CS');
INSERT INTO review_criterion (conf_id, criterion_no, name, description, min_score, max_score) VALUES
 (1, 1, 'Originality',  'Novelty of the approach',                     1, 5),
 (1, 2, 'Clarity',      'Is the paper well written and organised?',    1, 5),
 (1, 3, 'Significance', 'Will the community build on this work?',      1, 5),
 (1, 4, 'Soundness',    'Are the claims supported by the evidence?',   1, 4);

INSERT INTO reviews_for (reviewer_id, conf_id, track_no, max_load, joined_at) VALUES
 (3, 1, 1, 4, NOW() - INTERVAL 180 DAY), (4, 1, 1, 4, NOW() - INTERVAL 180 DAY),
 (6, 1, 1, 4, NOW() - INTERVAL 180 DAY), (12, 1, 1, 4, NOW() - INTERVAL 180 DAY),
 (5, 1, 2, 4, NOW() - INTERVAL 180 DAY), (8, 1, 2, 4, NOW() - INTERVAL 180 DAY),
 (14, 1, 2, 4, NOW() - INTERVAL 180 DAY), (4, 1, 2, 4, NOW() - INTERVAL 180 DAY);
INSERT INTO ac_for (area_chair_id, conf_id, track_no, joined_at) VALUES
 (7, 1, 1, NOW() - INTERVAL 180 DAY), (3, 1, 2, NOW() - INTERVAL 180 DAY);

-- the program (sessions are created before the papers that are placed in them)
INSERT INTO session (session_id, conf_id, building_code, room_no, chair_id, title, session_type, session_date, start_time, end_time) VALUES
 (1, 1, 'EA', 'Z01', 2,  'Keynote: Databases That Learn',        'keynote',   CURDATE() + INTERVAL 30 DAY, '09:00', '10:00'),
 (2, 1, 'EA', 'Z01', 7,  'Oral Session 1: Data Systems',         'oral',      CURDATE() + INTERVAL 30 DAY, '10:30', '12:00'),
 (3, 1, 'EB', '101', 3,  'Spotlights: Efficient Models',         'spotlight', CURDATE() + INTERVAL 30 DAY, '13:30', '14:30'),
 (4, 1, 'B',  'Z08', 12, 'Poster Session A',                     'poster',    CURDATE() + INTERVAL 31 DAY, '15:00', '17:00');

INSERT INTO paper (paper_id, conf_id, track_no, title, abstract, status, submitted_at, decided_by, decision, presentation_type, decided_at, session_id, slot_order) VALUES
 (1, 1, 1, 'Adaptive Indexing for Shifting Workloads',
  'We present an index that reorganises itself as the query workload changes, without a separate tuning phase. On four benchmarks it matches a hand-tuned index within 6% while adapting to workload shifts in seconds.',
  'accepted', NOW() - INTERVAL 158 DAY, 2, 'accept', 'oral', NOW() - INTERVAL 90 DAY, 2, 1),
 (2, 1, 1, 'Learned Cardinality Estimation Under Data Drift',
  'Learned cardinality estimators degrade when the data changes. We measure this degradation on six real datasets and propose a cheap drift detector that triggers retraining only when it pays off.',
  'accepted', NOW() - INTERVAL 157 DAY, 2, 'accept', 'poster', NOW() - INTERVAL 90 DAY, 4, 1),
 (3, 1, 2, 'Sparse Mixture Routing for Small Language Models',
  'Mixture-of-experts routing is usually studied at scale. We show that a sparse router with a load-balancing prior improves small (under 1B parameter) models at equal compute.',
  'accepted', NOW() - INTERVAL 156 DAY, 2, 'accept', 'spotlight', NOW() - INTERVAL 90 DAY, 3, 1),
 (4, 1, 2, 'A Note on Gradient Noise in Federated Training',
  'We revisit the role of gradient noise in federated averaging and argue that client sampling noise dominates in practice.',
  'rejected', NOW() - INTERVAL 155 DAY, 2, 'reject', NULL, NOW() - INTERVAL 90 DAY, NULL, NULL),
 (5, 1, 1, 'Query Optimisation with Large Language Models',
  'An early study of prompting language models to choose join orders.',
  'withdrawn', NOW() - INTERVAL 154 DAY, NULL, NULL, NULL, NULL, NULL, NULL);

INSERT INTO writes (author_id, paper_id, author_order, is_corresponding) VALUES
 (9, 1, 1, TRUE), (11, 1, 2, FALSE),
 (10, 2, 1, TRUE), (13, 2, 2, FALSE),
 (11, 3, 1, TRUE), (12, 3, 2, FALSE),
 (13, 4, 1, TRUE),
 (9, 5, 1, TRUE);

INSERT INTO paper_keyword (paper_id, keyword) VALUES
 (1, 'indexing'), (1, 'adaptive systems'), (1, 'workloads'),
 (2, 'cardinality estimation'), (2, 'data drift'),
 (3, 'mixture of experts'), (3, 'efficiency'),
 (4, 'federated learning'), (4, 'optimisation'),
 (5, 'query optimisation'), (5, 'language models');

INSERT INTO tagged_with (paper_id, area_id, is_primary) VALUES
 (1, 1, TRUE), (1, 6, FALSE), (2, 1, TRUE), (2, 2, FALSE),
 (3, 2, TRUE), (3, 4, FALSE), (4, 2, TRUE), (5, 1, TRUE);

INSERT INTO paper_version (paper_id, version_no, file_path, version_type, uploaded_at) VALUES
 (1, 1, 'seed/p1-v1.pdf', 'submission',   NOW() - INTERVAL 158 DAY),
 (1, 2, 'seed/p1-v2.pdf', 'camera_ready', NOW() - INTERVAL 50 DAY),
 (2, 1, 'seed/p2-v1.pdf', 'submission',   NOW() - INTERVAL 157 DAY),
 (2, 2, 'seed/p2-v2.pdf', 'camera_ready', NOW() - INTERVAL 48 DAY),
 (3, 1, 'seed/p3-v1.pdf', 'submission',   NOW() - INTERVAL 156 DAY),
 (3, 2, 'seed/p3-v2.pdf', 'camera_ready', NOW() - INTERVAL 47 DAY),
 (4, 1, 'seed/p4-v1.pdf', 'submission',   NOW() - INTERVAL 155 DAY),
 (5, 1, 'seed/p5-v1.pdf', 'submission',   NOW() - INTERVAL 154 DAY);

INSERT INTO bids (reviewer_id, paper_id, bid_level, bid_at) VALUES
 (3, 1, 'eager', NOW() - INTERVAL 140 DAY), (4, 1, 'willing', NOW() - INTERVAL 140 DAY),
 (6, 2, 'eager', NOW() - INTERVAL 140 DAY), (12, 2, 'willing', NOW() - INTERVAL 140 DAY),
 (5, 3, 'eager', NOW() - INTERVAL 140 DAY), (14, 3, 'eager', NOW() - INTERVAL 140 DAY),
 (8, 4, 'in_a_pinch', NOW() - INTERVAL 140 DAY);

-- the conflict the system detected when bidding closed (Ayşe and Mert share an affiliation)
INSERT INTO conflicts_with (reviewer_id, paper_id, reason, source, recorded_at) VALUES
 (3, 2, 'same affiliation', 'detected', NOW() - INTERVAL 135 DAY);

-- assignments go through the assigns_check trigger
INSERT INTO assigns (reviewer_id, paper_id, assigned_by, assigned_at, due_date, anon_label) VALUES
 (3, 1, 2, NOW() - INTERVAL 134 DAY, NOW() - INTERVAL 110 DAY, 'A'),
 (4, 1, 2, NOW() - INTERVAL 134 DAY, NOW() - INTERVAL 110 DAY, 'B'),
 (6, 1, 2, NOW() - INTERVAL 134 DAY, NOW() - INTERVAL 110 DAY, 'C'),
 (4, 2, 2, NOW() - INTERVAL 134 DAY, NOW() - INTERVAL 110 DAY, 'A'),
 (6, 2, 2, NOW() - INTERVAL 134 DAY, NOW() - INTERVAL 110 DAY, 'B'),
 (12, 2, 2, NOW() - INTERVAL 134 DAY, NOW() - INTERVAL 110 DAY, 'C'),
 (5, 3, 2, NOW() - INTERVAL 134 DAY, NOW() - INTERVAL 110 DAY, 'A'),
 (8, 3, 2, NOW() - INTERVAL 134 DAY, NOW() - INTERVAL 110 DAY, 'B'),
 (14, 3, 2, NOW() - INTERVAL 134 DAY, NOW() - INTERVAL 110 DAY, 'C'),
 (5, 4, 2, NOW() - INTERVAL 134 DAY, NOW() - INTERVAL 110 DAY, 'A'),
 (8, 4, 2, NOW() - INTERVAL 134 DAY, NOW() - INTERVAL 110 DAY, 'B'),
 (4, 4, 2, NOW() - INTERVAL 134 DAY, NOW() - INTERVAL 110 DAY, 'C');

INSERT INTO oversees (paper_id, area_chair_id, assigned_at) VALUES
 (1, 7, NOW() - INTERVAL 133 DAY), (2, 7, NOW() - INTERVAL 133 DAY),
 (3, 3, NOW() - INTERVAL 133 DAY), (4, 3, NOW() - INTERVAL 133 DAY);

-- ===================================================================================
-- Conference 2: BilDB 2027, in the reviewing phase.
-- ===================================================================================

INSERT INTO conference (conf_id, name, acronym, year, description, review_mode, phase, location, start_date, end_date,
    submission_deadline, review_deadline, rebuttal_start, rebuttal_end, decision_date, camera_ready_deadline,
    min_pubs_reviewer, min_reviews_ac, min_quality_ac, max_submissions_per_author, max_papers_per_reviewer, min_reviewers_per_paper,
    approved_by, approval_decision, approval_decided_at)
VALUES (2, 'Bilkent Workshop on Data Management', 'BilDB', 2027,
    'A focused two-day workshop on query processing and data management for machine learning.',
    'double_blind', 'reviewing', 'Antalya', CURDATE() + INTERVAL 80 DAY, CURDATE() + INTERVAL 81 DAY,
    NOW() - INTERVAL 12 DAY, NOW() + INTERVAL 18 DAY, NOW() + INTERVAL 20 DAY, NOW() + INTERVAL 27 DAY,
    NOW() + INTERVAL 34 DAY, NOW() + INTERVAL 50 DAY,
    0, 0, 0, 3, 3, 3,
    1, 'approved', NOW() - INTERVAL 60 DAY);

INSERT INTO chairs (chair_id, conf_id, is_general_chair) VALUES (2, 2, TRUE);
INSERT INTO covers (conf_id, area_id) VALUES (2, 1), (2, 2), (2, 9);
INSERT INTO track (conf_id, track_no, name, description, submission_deadline, dept_code) VALUES
 (2, 1, 'Query Processing',          'Optimisation, execution and cost models.',             NULL, 'CS'),
 (2, 2, 'Data for Machine Learning', 'Curation, valuation and storage of training data.',     NULL, 'CS');
INSERT INTO review_criterion (conf_id, criterion_no, name, description, min_score, max_score) VALUES
 (2, 1, 'Novelty',         'How new is the idea?',                           1, 5),
 (2, 2, 'Technical depth', 'Quality of the analysis and the experiments',    1, 5),
 (2, 3, 'Presentation',    'Clarity of the writing and the figures',         1, 4);

INSERT INTO reviews_for (reviewer_id, conf_id, track_no, max_load, joined_at) VALUES
 (3, 2, 1, 3, NOW() - INTERVAL 40 DAY), (4, 2, 1, 3, NOW() - INTERVAL 40 DAY),
 (6, 2, 1, 3, NOW() - INTERVAL 40 DAY), (14, 2, 1, 3, NOW() - INTERVAL 40 DAY),
 (5, 2, 2, 3, NOW() - INTERVAL 40 DAY), (8, 2, 2, 3, NOW() - INTERVAL 40 DAY),
 (12, 2, 2, 3, NOW() - INTERVAL 40 DAY), (14, 2, 2, 3, NOW() - INTERVAL 40 DAY);
INSERT INTO ac_for (area_chair_id, conf_id, track_no, joined_at) VALUES
 (7, 2, 1, NOW() - INTERVAL 40 DAY), (7, 2, 2, NOW() - INTERVAL 40 DAY);

INSERT INTO paper (paper_id, conf_id, track_no, title, abstract, submitted_at) VALUES
 (6, 2, 1, 'Robust Join Ordering with Bounded Regret',
  'We give a join-ordering algorithm whose plans are never more than a constant factor worse than the optimum under bounded cardinality errors, and show it is practical on JOB and STATS.',
  NOW() - INTERVAL 20 DAY),
 (7, 2, 1, 'Incremental View Maintenance for Streaming Graphs',
  'We maintain recursive graph views under high-rate edge insertions and deletions with a delta-propagation scheme that avoids recomputation for most updates.',
  NOW() - INTERVAL 19 DAY),
 (8, 2, 2, 'Data Valuation for Training Set Curation',
  'We compare Shapley-based and influence-based data valuation for removing harmful training examples and propose a cheaper estimator with similar quality.',
  NOW() - INTERVAL 18 DAY),
 (9, 2, 2, 'Columnar Compression for Feature Stores',
  'Feature stores keep many slowly changing columns. We adapt lightweight columnar encodings to this setting and halve storage at no cost in read latency.',
  NOW() - INTERVAL 17 DAY),
 (10, 2, 1, 'Cost Models for Serverless Query Engines',
  'Serverless engines bill per request and per byte scanned. We build a cost model that predicts monetary cost, not just latency, and use it to pick plans.',
  NOW() - INTERVAL 16 DAY);

INSERT INTO writes (author_id, paper_id, author_order, is_corresponding) VALUES
 (9, 6, 1, TRUE), (10, 6, 2, FALSE),
 (13, 7, 1, TRUE),
 (11, 8, 1, TRUE),
 (10, 9, 1, TRUE),
 (9, 10, 1, TRUE), (11, 10, 2, FALSE);

INSERT INTO paper_keyword (paper_id, keyword) VALUES
 (6, 'join ordering'), (6, 'robustness'),
 (7, 'view maintenance'), (7, 'graphs'), (7, 'streaming'),
 (8, 'data valuation'), (8, 'shapley values'),
 (9, 'compression'), (9, 'feature stores'),
 (10, 'serverless'), (10, 'cost models');

INSERT INTO tagged_with (paper_id, area_id, is_primary) VALUES
 (6, 1, TRUE), (7, 1, TRUE), (7, 6, FALSE), (8, 2, TRUE), (8, 1, FALSE),
 (9, 1, TRUE), (9, 2, FALSE), (10, 1, TRUE), (10, 6, FALSE);

INSERT INTO paper_version (paper_id, version_no, file_path, version_type, uploaded_at) VALUES
 (6, 1, 'seed/p6-v1.pdf', 'submission', NOW() - INTERVAL 20 DAY),
 (6, 2, 'seed/p6-v2.pdf', 'submission', NOW() - INTERVAL 13 DAY),
 (7, 1, 'seed/p7-v1.pdf', 'submission', NOW() - INTERVAL 19 DAY),
 (8, 1, 'seed/p8-v1.pdf', 'submission', NOW() - INTERVAL 18 DAY),
 (9, 1, 'seed/p9-v1.pdf', 'submission', NOW() - INTERVAL 17 DAY),
 (10, 1, 'seed/p10-v1.pdf', 'submission', NOW() - INTERVAL 16 DAY);

INSERT INTO bids (reviewer_id, paper_id, bid_level, bid_at) VALUES
 (3, 6, 'eager', NOW() - INTERVAL 10 DAY), (3, 10, 'willing', NOW() - INTERVAL 10 DAY),
 (4, 6, 'willing', NOW() - INTERVAL 10 DAY), (4, 7, 'eager', NOW() - INTERVAL 10 DAY), (4, 10, 'in_a_pinch', NOW() - INTERVAL 10 DAY),
 (14, 10, 'eager', NOW() - INTERVAL 10 DAY), (14, 7, 'willing', NOW() - INTERVAL 10 DAY), (14, 8, 'willing', NOW() - INTERVAL 10 DAY),
 (6, 6, 'willing', NOW() - INTERVAL 10 DAY), (6, 7, 'willing', NOW() - INTERVAL 10 DAY),
 (5, 8, 'eager', NOW() - INTERVAL 10 DAY), (5, 9, 'eager', NOW() - INTERVAL 10 DAY),
 (8, 8, 'willing', NOW() - INTERVAL 10 DAY), (8, 9, 'willing', NOW() - INTERVAL 10 DAY),
 (12, 9, 'eager', NOW() - INTERVAL 10 DAY);

-- a declared conflict, plus the conflicts the system detected when bidding closed (query C7)
INSERT INTO conflicts_with (reviewer_id, paper_id, reason, source, recorded_at) VALUES
 (6, 10, 'I supervised the first author''s master''s thesis', 'declared', NOW() - INTERVAL 9 DAY);
INSERT INTO conflicts_with (reviewer_id, paper_id, reason, source, recorded_at)
SELECT ac.reviewer_id, ac.paper_id, MIN(ac.reason), 'detected', NOW() - INTERVAL 8 DAY
FROM auto_conflict ac
JOIN paper p ON p.paper_id = ac.paper_id
WHERE p.conf_id = 2
  AND NOT EXISTS (SELECT 1 FROM conflicts_with cw
                   WHERE cw.reviewer_id = ac.reviewer_id AND cw.paper_id = ac.paper_id)
GROUP BY ac.reviewer_id, ac.paper_id;

INSERT INTO assigns (reviewer_id, paper_id, assigned_by, assigned_at, due_date, anon_label) VALUES
 (3, 6, 2, NOW() - INTERVAL 7 DAY, NOW() + INTERVAL 18 DAY, 'A'),
 (4, 6, 2, NOW() - INTERVAL 7 DAY, NOW() + INTERVAL 18 DAY, 'B'),
 (6, 6, 2, NOW() - INTERVAL 7 DAY, NOW() + INTERVAL 18 DAY, 'C'),
 (4, 7, 2, NOW() - INTERVAL 7 DAY, NOW() + INTERVAL 18 DAY, 'A'),
 (14, 7, 2, NOW() - INTERVAL 7 DAY, NOW() + INTERVAL 18 DAY, 'B'),
 (6, 7, 2, NOW() - INTERVAL 7 DAY, NOW() + INTERVAL 18 DAY, 'C'),
 (14, 10, 2, NOW() - INTERVAL 7 DAY, NOW() + INTERVAL 18 DAY, 'A'),
 (5, 8, 2, NOW() - INTERVAL 7 DAY, NOW() + INTERVAL 18 DAY, 'A'),
 (8, 8, 2, NOW() - INTERVAL 7 DAY, NOW() + INTERVAL 18 DAY, 'B'),
 (5, 9, 2, NOW() - INTERVAL 7 DAY, NOW() + INTERVAL 18 DAY, 'A'),
 (8, 9, 2, NOW() - INTERVAL 7 DAY, NOW() + INTERVAL 18 DAY, 'B'),
 (12, 9, 2, NOW() - INTERVAL 7 DAY, NOW() + INTERVAL 18 DAY, 'C');

INSERT INTO oversees (paper_id, area_chair_id, assigned_at) VALUES
 (6, 7, NOW() - INTERVAL 7 DAY), (7, 7, NOW() - INTERVAL 7 DAY), (9, 7, NOW() - INTERVAL 7 DAY);

-- Reviews (conferences 1 and 2) ------------------------------------------------------
-- Inserted as drafts; the UPDATE below submits them, which fires review_update_avg.

INSERT INTO review (review_id, reviewer_id, paper_id, summary, strengths, weaknesses, questions, overall_rating, confidence, confidential_comments, updated_at) VALUES
 (1, 3, 1, 'The paper proposes an index that adapts continuously to the query workload.',
     'Clear motivation; strong experiments on four benchmarks; the code is available.',
     'The worst-case reorganisation cost is not analysed.',
     'How does the index behave under a sudden 100% shift in the workload?', 5, 4, NULL, NOW() - INTERVAL 115 DAY),
 (2, 4, 1, 'An adaptive index that avoids an explicit tuning phase.',
     'Simple design that is easy to adopt.',
     'Comparison with database cracking is missing.',
     'Can the approach be combined with cracking?', 5, 3, 'Solid paper; I would be happy to see it accepted.', NOW() - INTERVAL 114 DAY),
 (3, 6, 1, 'The authors present a self-reorganising index and evaluate it thoroughly.',
     'Excellent evaluation; the adaptation speed is impressive.',
     'Minor: some figures are hard to read in greyscale.',
     NULL, 6, 4, NULL, NOW() - INTERVAL 113 DAY),
 (4, 4, 2, 'Measures how learned cardinality estimators degrade under drift.',
     'Important practical question; six real datasets.',
     'The drift detector is fairly simple and its thresholds are hand-picked.',
     'How sensitive are the results to the detector threshold?', 4, 4, NULL, NOW() - INTERVAL 113 DAY),
 (5, 6, 2, 'Empirical study of drift for learned cardinality estimation.',
     'Useful benchmark that others can reuse.',
     'Limited novelty in the proposed method.',
     NULL, 4, 3, 'Borderline; fine as a poster.', NOW() - INTERVAL 108 DAY),
 (6, 12, 2, 'A study of learned estimators over changing data, with a retraining trigger.',
     'Well executed and clearly written.',
     'Would benefit from a cost analysis of retraining.',
     'What is the retraining cost on the largest dataset?', 5, 4, NULL, NOW() - INTERVAL 112 DAY),
 (7, 5, 3, 'Sparse expert routing applied to small language models.',
     'Surprising result at small scale; careful compute-matched comparison.',
     'Only two model sizes are evaluated.',
     'Does the gain persist at 2B parameters?', 5, 4, NULL, NOW() - INTERVAL 116 DAY),
 (8, 8, 3, 'Mixture-of-experts routing for sub-billion-parameter models.',
     'Practical and well motivated.',
     'The load-balancing prior needs more ablation.',
     NULL, 4, 3, NULL, NOW() - INTERVAL 115 DAY),
 (9, 14, 3, 'The paper shows that sparse routing helps small models.',
     'Strong baselines; honest discussion of limitations.',
     'Writing could be tightened in Section 4.',
     NULL, 5, 4, NULL, NOW() - INTERVAL 114 DAY),
 (10, 5, 4, 'A short note on gradient noise in federated averaging.',
     'Interesting question.',
     'The main claim is supported by a single synthetic experiment.',
     'Can you show the effect on a real federated benchmark?', 2, 4, 'Not ready for the main conference.', NOW() - INTERVAL 113 DAY),
 (11, 8, 4, 'Argues that client sampling noise dominates gradient noise.',
     'Clear writing.',
     'Prior work already makes a similar observation.',
     NULL, 3, 3, NULL, NOW() - INTERVAL 112 DAY),
 (12, 4, 4, 'Revisits gradient noise in federated learning.',
     'The analysis in Section 2 is neat.',
     'Experiments are too small to support the conclusion.',
     NULL, 2, 4, NULL, NOW() - INTERVAL 111 DAY),
 (13, 3, 6, 'Join ordering with a provable regret bound under estimation errors.',
     'Strong theory and a practical algorithm; good results on JOB.',
     'The bound assumes errors are bounded, which real estimators violate.',
     'What happens when an estimate is off by more than the assumed factor?', 4, 4, NULL, NOW() - INTERVAL 3 DAY),
 (14, 4, 6, 'Robust join ordering.', NULL, NULL, NULL, 3, NULL, NULL, NOW() - INTERVAL 2 DAY),
 (15, 4, 7, 'Incremental maintenance of recursive graph views.',
     'Relevant problem; the delta rules are elegant.',
     'Deletions are only evaluated on one dataset.',
     NULL, 3, 3, NULL, NOW() - INTERVAL 2 DAY),
 (16, 14, 7, 'Delta propagation for recursive views over streaming graphs.',
     'Large speed-ups over recomputation.',
     'Memory overhead is not reported.',
     'How much state does the method keep per vertex?', 4, 4, NULL, NOW() - INTERVAL 1 DAY),
 (17, 5, 9, 'Lightweight columnar encodings adapted to feature stores.',
     'Clear practical value; halving storage is significant.',
     'Only read latency is measured, not write throughput.',
     NULL, 5, 4, NULL, NOW() - INTERVAL 3 DAY),
 (18, 8, 9, 'Compression for slowly changing feature columns.',
     'Well engineered system.',
     'Novelty over existing columnar formats is limited.',
     NULL, 4, 3, NULL, NOW() - INTERVAL 2 DAY),
 (19, 12, 9, 'Columnar compression tailored to feature stores.',
     'Thorough evaluation.',
     'Some related work on time-series compression is missing.',
     NULL, 4, 4, NULL, NOW() - INTERVAL 2 DAY),
 (20, 5, 8, 'Compares data valuation methods for curation.', NULL, NULL, NULL, NULL, NULL, NULL, NOW() - INTERVAL 1 DAY);
ALTER TABLE review AUTO_INCREMENT = 100;

-- the criterion scores follow each reviewer's overall rating, kept inside each criterion's range
INSERT INTO scores (review_id, conf_id, criterion_no, score)
SELECT r.review_id, rc.conf_id, rc.criterion_no,
       LEAST(rc.max_score, GREATEST(rc.min_score, r.overall_rating - 1 + MOD(r.review_id + rc.criterion_no, 2)))
FROM review r
JOIN paper p             ON p.paper_id = r.paper_id
JOIN review_criterion rc ON rc.conf_id = p.conf_id
WHERE r.overall_rating IS NOT NULL;

-- submit the finished reviews (fires review_update_avg); review 5 came in after the deadline
UPDATE review r
JOIN assigns a ON a.reviewer_id = r.reviewer_id AND a.paper_id = r.paper_id
SET r.status = 'submitted',
    r.submitted_at = CASE WHEN r.review_id = 5 THEN a.due_date + INTERVAL 2 DAY ELSE r.updated_at END
WHERE r.review_id NOT IN (14, 20);

-- area chairs rate review quality (1 poor, 2 good, 3 excellent)
INSERT INTO rates (review_id, area_chair_id, rating, comment, rated_at) VALUES
 (1, 7, 2, 'Fair, but the questions could be sharper.', NOW() - INTERVAL 100 DAY),
 (2, 7, 3, 'Constructive and specific.',                NOW() - INTERVAL 100 DAY),
 (3, 7, 2, NULL,                                         NOW() - INTERVAL 100 DAY),
 (4, 7, 3, 'Very useful to the authors.',               NOW() - INTERVAL 100 DAY),
 (5, 7, 1, 'Late and too short.',                       NOW() - INTERVAL 100 DAY),
 (6, 7, 2, NULL,                                         NOW() - INTERVAL 100 DAY),
 (7, 3, 3, 'Excellent, actionable review.',             NOW() - INTERVAL 100 DAY),
 (8, 3, 2, NULL,                                         NOW() - INTERVAL 100 DAY),
 (9, 3, 2, NULL,                                         NOW() - INTERVAL 100 DAY),
 (10, 3, 3, 'Clear justification for the score.',      NOW() - INTERVAL 100 DAY),
 (11, 3, 2, NULL,                                        NOW() - INTERVAL 100 DAY),
 (12, 3, 3, NULL,                                        NOW() - INTERVAL 100 DAY);

INSERT INTO rebuttal (review_id, rebuttal_no, author_id, content, posted_at) VALUES
 (2, 1, 9, 'Thank you. We added a comparison with database cracking in the appendix: our index converges 3x faster on shifting workloads.', NOW() - INTERVAL 103 DAY),
 (10, 1, 13, 'We have since run the experiment on a real federated benchmark and observe the same trend.', NOW() - INTERVAL 102 DAY);

INSERT INTO discussion_post (paper_id, post_no, posted_by, parent_post_no, content, visibility, posted_at) VALUES
 (2, 1, 7, NULL, 'Reviewers A and C lean accept, B is borderline. Is the limited novelty a reason to reject, or is this a good poster?', 'reviewers', NOW() - INTERVAL 96 DAY),
 (2, 2, 4, 1,    'I think the benchmark alone is a useful contribution. Poster sounds right.', 'reviewers', NOW() - INTERVAL 95 DAY),
 (4, 1, 3, NULL, 'All three reviews agree the evidence is too thin. I will recommend reject.', 'chairs_only', NOW() - INTERVAL 95 DAY);

INSERT INTO meta_review (paper_id, recommendation, justification, submitted_at) VALUES
 (1, 'accept_oral',      'Unanimously positive reviews and a convincing rebuttal on database cracking.', NOW() - INTERVAL 93 DAY),
 (2, 'accept_poster',    'A useful empirical study; novelty is limited, so a poster is the right format.', NOW() - INTERVAL 93 DAY),
 (3, 'accept_spotlight', 'Surprising and well-supported result for small models.', NOW() - INTERVAL 93 DAY),
 (4, 'reject',           'The evidence does not yet support the main claim.', NOW() - INTERVAL 93 DAY);

-- ===================================================================================
-- Conference 3: BeurIPS 2027, open for submissions, committee being formed.
-- ===================================================================================

INSERT INTO conference (conf_id, name, acronym, year, description, review_mode, phase, location, start_date, end_date,
    submission_deadline, review_deadline, rebuttal_start, rebuttal_end, decision_date, camera_ready_deadline,
    min_pubs_reviewer, min_reviews_ac, min_quality_ac, max_submissions_per_author, max_papers_per_reviewer, min_reviewers_per_paper,
    approved_by, approval_decision, approval_decided_at)
VALUES (3, 'Bilkent Conference on Learning and Data Systems', 'BeurIPS', 2027,
    'The second edition of BeurIPS, now with a track on human-centred AI.',
    'double_blind', 'submission', 'Ankara', CURDATE() + INTERVAL 160 DAY, CURDATE() + INTERVAL 163 DAY,
    NOW() + INTERVAL 45 DAY, NOW() + INTERVAL 90 DAY, NOW() + INTERVAL 95 DAY, NOW() + INTERVAL 102 DAY,
    NOW() + INTERVAL 110 DAY, NOW() + INTERVAL 130 DAY,
    1, 2, 2.00, 3, 6, 3,
    1, 'approved', NOW() - INTERVAL 20 DAY);

INSERT INTO chairs (chair_id, conf_id, is_general_chair) VALUES (2, 3, TRUE);
INSERT INTO covers (conf_id, area_id) VALUES (3, 1), (3, 2), (3, 4), (3, 5);
INSERT INTO track (conf_id, track_no, name, description, submission_deadline, dept_code) VALUES
 (3, 1, 'Data Systems',      'Query processing, storage and learned database components.',  NULL, 'CS'),
 (3, 2, 'Machine Learning',  'Learning algorithms, efficient models and evaluation.',       NOW() + INTERVAL 40 DAY, 'CS'),
 (3, 3, 'Human-Centred AI',  'How people use, understand and are affected by AI systems.',   NULL, 'PSY');
INSERT INTO review_criterion (conf_id, criterion_no, name, description, min_score, max_score) VALUES
 (3, 1, 'Originality',     'Novelty of the approach',                           1, 5),
 (3, 2, 'Clarity',         'Is the paper well written and organised?',          1, 5),
 (3, 3, 'Significance',    'Will the community build on this work?',            1, 5),
 (3, 4, 'Reproducibility', 'Could another group reproduce the main results?',   1, 4);

-- invitations go through invites_check_eligibility; accepting fires invites_join_committee
INSERT INTO invites (researcher_id, conf_id, track_no, invited_by, role, max_load, sent_at) VALUES
 (4,  3, 1, 2, 'area_chair', 6, NOW() - INTERVAL 15 DAY),
 (8,  3, 1, 2, 'reviewer',   5, NOW() - INTERVAL 15 DAY),
 (5,  3, 2, 2, 'reviewer',   6, NOW() - INTERVAL 15 DAY),
 (6,  3, 1, 2, 'reviewer',   4, NOW() - INTERVAL 14 DAY),
 (14, 3, 1, 2, 'reviewer',   6, NOW() - INTERVAL 5 DAY),
 (3,  3, 2, 2, 'reviewer',   5, NOW() - INTERVAL 4 DAY);
UPDATE invites SET status = 'accepted', responded_at = NOW() - INTERVAL 12 DAY
 WHERE conf_id = 3 AND researcher_id IN (4, 8, 5);
UPDATE invites SET status = 'declined', responded_at = NOW() - INTERVAL 11 DAY
 WHERE conf_id = 3 AND researcher_id = 6;

INSERT INTO paper (paper_id, conf_id, track_no, title, abstract, submitted_at) VALUES
 (11, 3, 1, 'Workload-Aware Learned Indexes',
  'Learned indexes are trained on the data alone. We also train on the query workload and cut lookup latency by 30% on skewed workloads.',
  NOW() - INTERVAL 3 DAY),
 (12, 3, 2, 'Contrastive Pretraining for Tabular Data',
  'We pretrain tabular encoders with a contrastive objective over row corruptions and transfer them across schemas.',
  NOW() - INTERVAL 1 DAY);
INSERT INTO writes (author_id, paper_id, author_order, is_corresponding) VALUES
 (9, 11, 1, TRUE), (11, 11, 2, FALSE),
 (9, 12, 1, TRUE);
INSERT INTO paper_keyword (paper_id, keyword) VALUES
 (11, 'learned indexes'), (11, 'workloads'), (12, 'tabular data'), (12, 'contrastive learning');
INSERT INTO tagged_with (paper_id, area_id, is_primary) VALUES
 (11, 1, TRUE), (11, 2, FALSE), (12, 2, TRUE);
INSERT INTO paper_version (paper_id, version_no, file_path, version_type, uploaded_at) VALUES
 (11, 1, 'seed/p11-v1.pdf', 'submission', NOW() - INTERVAL 3 DAY),
 (12, 1, 'seed/p12-v1.pdf', 'submission', NOW() - INTERVAL 1 DAY);

-- ===================================================================================
-- Conference 4: Istanbul ML Days 2027, open for submissions (another location).
-- ===================================================================================

INSERT INTO conference (conf_id, name, acronym, year, description, review_mode, phase, location, start_date, end_date,
    submission_deadline, review_deadline, rebuttal_start, rebuttal_end, decision_date, camera_ready_deadline,
    max_submissions_per_author, max_papers_per_reviewer, min_reviewers_per_paper,
    approved_by, approval_decision, approval_decided_at)
VALUES (4, 'Istanbul Machine Learning Days', 'IMLD', 2027,
    'A single-track meeting on machine learning, vision and language, co-organised with Bilkent.',
    'single_blind', 'submission', 'Istanbul', CURDATE() + INTERVAL 100 DAY, CURDATE() + INTERVAL 101 DAY,
    NOW() + INTERVAL 25 DAY, NOW() + INTERVAL 55 DAY, NOW() + INTERVAL 58 DAY, NOW() + INTERVAL 63 DAY,
    NOW() + INTERVAL 70 DAY, NOW() + INTERVAL 85 DAY,
    4, 5, 3,
    1, 'approved', NOW() - INTERVAL 10 DAY);
INSERT INTO chairs (chair_id, conf_id, is_general_chair) VALUES (12, 4, TRUE);
INSERT INTO covers (conf_id, area_id) VALUES (4, 2), (4, 3), (4, 4);
INSERT INTO track (conf_id, track_no, name, description, submission_deadline, dept_code) VALUES
 (4, 1, 'Main Track', 'All topics in machine learning, vision and language.', NULL, 'CS');
INSERT INTO review_criterion (conf_id, criterion_no, name, description, min_score, max_score) VALUES
 (4, 1, 'Quality', 'Technical quality of the work', 1, 5),
 (4, 2, 'Clarity', 'Quality of the writing',        1, 5);

-- ===================================================================================
-- Conference 5: TurkHCI 2027, proposed and waiting for an administrator's approval.
-- ===================================================================================

INSERT INTO conference (conf_id, name, acronym, year, description, review_mode, phase, location, start_date, end_date,
    submission_deadline, review_deadline, rebuttal_start, rebuttal_end, decision_date, camera_ready_deadline)
VALUES (5, 'Turkish Symposium on Human-Computer Interaction', 'TurkHCI', 2027,
    'Interaction design, accessibility and user studies.',
    'double_blind', 'setup', 'İzmir', CURDATE() + INTERVAL 150 DAY, CURDATE() + INTERVAL 151 DAY,
    NOW() + INTERVAL 60 DAY, NOW() + INTERVAL 100 DAY, NOW() + INTERVAL 102 DAY, NOW() + INTERVAL 108 DAY,
    NOW() + INTERVAL 115 DAY, NOW() + INTERVAL 135 DAY);
INSERT INTO chairs (chair_id, conf_id, is_general_chair) VALUES (5, 5, TRUE);
INSERT INTO covers (conf_id, area_id) VALUES (5, 5);
INSERT INTO track (conf_id, track_no, name, description, submission_deadline, dept_code) VALUES
 (5, 1, 'Interaction Design', 'Novel interaction techniques and studies of them.', NULL, 'PSY');
INSERT INTO review_criterion (conf_id, criterion_no, name, description, min_score, max_score) VALUES
 (5, 1, 'Relevance', 'Fit with the symposium',   1, 5),
 (5, 2, 'Rigour',    'Quality of the user study', 1, 5);

ALTER TABLE conference AUTO_INCREMENT = 100;
ALTER TABLE paper AUTO_INCREMENT = 100;
ALTER TABLE session AUTO_INCREMENT = 100;
