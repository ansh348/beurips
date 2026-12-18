-- BeurIPS: relational schema (Design Report, Section 2).
-- MySQL 8. Run against an empty database (scripts/db-reset.ps1 does this).
-- The CHECK constraints the pages can trip over are named so that the API can
-- turn a violation into a readable message (server/BeurIPS.Api/Infrastructure/Errors.cs).

SET NAMES utf8mb4;

-- 2.1 Users ------------------------------------------------------------------

CREATE TABLE users (
    user_id         INT           AUTO_INCREMENT PRIMARY KEY,
    email           VARCHAR(255)  NOT NULL UNIQUE,
    password_hash   VARCHAR(255)  NOT NULL,                 -- bcrypt hash, never the plain password
    first_name      VARCHAR(60)   NOT NULL,
    last_name       VARCHAR(60)   NOT NULL,
    affiliation     VARCHAR(150),
    country         VARCHAR(60),
    account_status  VARCHAR(10)   NOT NULL DEFAULT 'active',
    created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT users_status_valid CHECK (account_status IN ('active', 'suspended')),
    CONSTRAINT users_email_valid  CHECK (email LIKE '%_@_%._%')
);

CREATE TABLE administrator (
    user_id      INT   PRIMARY KEY,
    admin_since  DATE  NOT NULL DEFAULT (CURRENT_DATE),
    FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE
);

CREATE TABLE researcher (
    user_id       INT           PRIMARY KEY,
    orcid         CHAR(19)      UNIQUE,
    homepage_url  VARCHAR(255),
    FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE
);

-- Researcher roles (no attributes of their own)
CREATE TABLE author (
    user_id  INT  PRIMARY KEY,
    FOREIGN KEY (user_id) REFERENCES researcher (user_id) ON DELETE CASCADE
);

CREATE TABLE reviewer (
    user_id  INT  PRIMARY KEY,
    FOREIGN KEY (user_id) REFERENCES researcher (user_id) ON DELETE CASCADE
);

CREATE TABLE area_chair (
    user_id  INT  PRIMARY KEY,
    FOREIGN KEY (user_id) REFERENCES researcher (user_id) ON DELETE CASCADE
);

CREATE TABLE program_chair (
    user_id  INT  PRIMARY KEY,
    FOREIGN KEY (user_id) REFERENCES researcher (user_id) ON DELETE CASCADE
);

-- 2.2 Campus and catalogue data ----------------------------------------------

CREATE TABLE department (
    dept_code  VARCHAR(10)   PRIMARY KEY,
    name       VARCHAR(120)  NOT NULL UNIQUE,
    faculty    VARCHAR(120)  NOT NULL
);

CREATE TABLE research_area (
    area_id  INT           AUTO_INCREMENT PRIMARY KEY,
    name     VARCHAR(100)  NOT NULL UNIQUE
);

CREATE TABLE building (
    building_code  VARCHAR(10)   PRIMARY KEY,
    name           VARCHAR(120)  NOT NULL
);

CREATE TABLE room (                                         -- weak entity of Building
    building_code  VARCHAR(10),
    room_no        VARCHAR(10),
    capacity       SMALLINT     NOT NULL CHECK (capacity > 0),
    room_type      VARCHAR(20)  NOT NULL,
    PRIMARY KEY (building_code, room_no),
    FOREIGN KEY (building_code) REFERENCES building (building_code) ON DELETE CASCADE,
    CONSTRAINT room_type_valid CHECK (room_type IN ('classroom', 'lecture_hall', 'seminar_room', 'auditorium'))
);

-- 2.3 Conferences, tracks and committees --------------------------------------

CREATE TABLE conference (
    conf_id                     INT           AUTO_INCREMENT PRIMARY KEY,
    name                        VARCHAR(200)  NOT NULL,
    acronym                     VARCHAR(20)   NOT NULL,
    year                        SMALLINT      NOT NULL,
    description                 TEXT,
    review_mode                 VARCHAR(12)   NOT NULL DEFAULT 'double_blind',
    phase                       VARCHAR(12)   NOT NULL DEFAULT 'setup',
    location                    VARCHAR(120)  NOT NULL,     -- (revised): location filter
    start_date                  DATE          NOT NULL,     -- (revised): conference-dates filter
    end_date                    DATE          NOT NULL,     -- (revised)
    -- deadlines
    submission_deadline         DATETIME      NOT NULL,
    review_deadline             DATETIME      NOT NULL,
    rebuttal_start              DATETIME      NOT NULL,
    rebuttal_end                DATETIME      NOT NULL,
    decision_date               DATETIME      NOT NULL,
    camera_ready_deadline       DATETIME      NOT NULL,
    -- eligibility rules (additional functionality)
    min_pubs_reviewer           SMALLINT      NOT NULL DEFAULT 0,
    min_reviews_ac              SMALLINT      NOT NULL DEFAULT 0,
    min_quality_ac              DECIMAL(3,2)  NOT NULL DEFAULT 0,
    -- limits (revised)
    max_submissions_per_author  SMALLINT      NOT NULL DEFAULT 5,
    max_papers_per_reviewer     SMALLINT      NOT NULL DEFAULT 8,
    min_reviewers_per_paper     SMALLINT      NOT NULL DEFAULT 3,
    -- Approves (Administrator - Conference)
    approved_by                 INT,
    approval_decision           VARCHAR(8),
    approval_decided_at         DATETIME,
    UNIQUE (acronym, year),
    FOREIGN KEY (approved_by) REFERENCES administrator (user_id),
    CONSTRAINT conf_review_mode_valid CHECK (review_mode IN ('single_blind', 'double_blind')),
    CONSTRAINT conf_phase_valid CHECK (phase IN ('setup', 'submission', 'bidding', 'reviewing', 'rebuttal',
                     'discussion', 'decision', 'camera_ready', 'program', 'completed')),
    CONSTRAINT conf_approval_valid CHECK (approval_decision IN ('approved', 'rejected')),
    CONSTRAINT conf_eligibility_valid CHECK (min_pubs_reviewer >= 0 AND min_reviews_ac >= 0 AND min_quality_ac BETWEEN 0 AND 3),
    CONSTRAINT conf_limits_valid CHECK (max_submissions_per_author > 0 AND max_papers_per_reviewer > 0 AND min_reviewers_per_paper > 0),
    -- a conference cannot open until an administrator approves it
    -- (COALESCE because a CHECK that comes out NULL counts as passed)
    CONSTRAINT approval_before_opening CHECK (phase = 'setup' OR COALESCE(approval_decision, '') = 'approved'),
    CONSTRAINT conf_dates_in_order CHECK (start_date <= end_date),
    -- the deadlines must come in this order
    CONSTRAINT deadlines_in_order CHECK (submission_deadline < review_deadline
       AND review_deadline     <= rebuttal_start
       AND rebuttal_start      <  rebuttal_end
       AND rebuttal_end        <= decision_date
       AND decision_date       <  camera_ready_deadline
       AND DATE(camera_ready_deadline) <= start_date)
);

CREATE TABLE track (                                        -- weak entity of Conference
    conf_id              INT,
    track_no             SMALLINT,
    name                 VARCHAR(150)  NOT NULL,
    description          TEXT,
    submission_deadline  DATETIME,                          -- (revised) NULL = same as the conference deadline
    dept_code            VARCHAR(10)   NOT NULL,            -- Hosts
    PRIMARY KEY (conf_id, track_no),
    UNIQUE (conf_id, name),
    FOREIGN KEY (conf_id) REFERENCES conference (conf_id) ON DELETE CASCADE,
    FOREIGN KEY (dept_code) REFERENCES department (dept_code)
);

CREATE TABLE covers (                                       -- (revised) Conference - ResearchArea
    conf_id   INT,
    area_id   INT,
    PRIMARY KEY (conf_id, area_id),
    FOREIGN KEY (conf_id) REFERENCES conference (conf_id) ON DELETE CASCADE,
    FOREIGN KEY (area_id) REFERENCES research_area (area_id)
);

CREATE TABLE chairs (                                       -- ProgramChair - Conference
    chair_id          INT,
    conf_id           INT,
    is_general_chair  BOOLEAN  NOT NULL DEFAULT FALSE,
    PRIMARY KEY (chair_id, conf_id),
    FOREIGN KEY (chair_id) REFERENCES program_chair (user_id),
    FOREIGN KEY (conf_id) REFERENCES conference (conf_id) ON DELETE CASCADE
);

CREATE TABLE reviews_for (                                  -- Reviewer - Track (program committee)
    reviewer_id  INT,
    conf_id      INT,
    track_no     SMALLINT,
    max_load     SMALLINT  NOT NULL,
    joined_at    DATETIME  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (reviewer_id, conf_id, track_no),
    FOREIGN KEY (reviewer_id) REFERENCES reviewer (user_id),
    FOREIGN KEY (conf_id, track_no) REFERENCES track (conf_id, track_no) ON DELETE CASCADE,
    CONSTRAINT reviews_for_load_positive CHECK (max_load > 0)
);

CREATE TABLE ac_for (                                       -- AreaChair - Track
    area_chair_id  INT,
    conf_id        INT,
    track_no       SMALLINT,
    joined_at      DATETIME  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (area_chair_id, conf_id, track_no),
    FOREIGN KEY (area_chair_id) REFERENCES area_chair (user_id),
    FOREIGN KEY (conf_id, track_no) REFERENCES track (conf_id, track_no) ON DELETE CASCADE
);

CREATE TABLE invites (                                      -- ternary ProgramChair - Researcher - Track
    researcher_id  INT,
    conf_id        INT,
    track_no       SMALLINT,
    invited_by     INT          NOT NULL,                   -- one inviting chair per (researcher, track)
    role           VARCHAR(10)  NOT NULL,
    status         VARCHAR(8)   NOT NULL DEFAULT 'pending',
    max_load       SMALLINT     NOT NULL DEFAULT 6,
    sent_at        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    responded_at   DATETIME,
    PRIMARY KEY (researcher_id, conf_id, track_no),
    FOREIGN KEY (researcher_id) REFERENCES researcher (user_id),
    FOREIGN KEY (conf_id, track_no) REFERENCES track (conf_id, track_no) ON DELETE CASCADE,
    FOREIGN KEY (invited_by) REFERENCES program_chair (user_id),
    CONSTRAINT invite_role_valid CHECK (role IN ('reviewer', 'area_chair')),
    CONSTRAINT invite_status_valid CHECK (status IN ('pending', 'accepted', 'declined')),
    CONSTRAINT invite_load_positive CHECK (max_load > 0)
);

CREATE TABLE review_criterion (                             -- (revised) weak entity of Conference
    conf_id       INT,
    criterion_no  SMALLINT,
    name          VARCHAR(60)  NOT NULL,
    description   TEXT,
    min_score     SMALLINT     NOT NULL DEFAULT 1,
    max_score     SMALLINT     NOT NULL DEFAULT 4,
    PRIMARY KEY (conf_id, criterion_no),
    UNIQUE (conf_id, name),
    FOREIGN KEY (conf_id) REFERENCES conference (conf_id) ON DELETE CASCADE,
    CONSTRAINT valid_score_range CHECK (min_score < max_score)
);

-- 2.4 Program sessions -------------------------------------------------------

CREATE TABLE session (
    session_id     INT           AUTO_INCREMENT PRIMARY KEY,
    conf_id        INT           NOT NULL,                  -- BelongsTo
    building_code  VARCHAR(10)   NOT NULL,                  -- HeldIn
    room_no        VARCHAR(10)   NOT NULL,
    chair_id       INT,                                     -- ChairsSession
    title          VARCHAR(200)  NOT NULL,
    session_type   VARCHAR(10)   NOT NULL,
    session_date   DATE          NOT NULL,
    start_time     TIME          NOT NULL,
    end_time       TIME          NOT NULL,
    FOREIGN KEY (conf_id) REFERENCES conference (conf_id) ON DELETE CASCADE,
    FOREIGN KEY (building_code, room_no) REFERENCES room (building_code, room_no),
    FOREIGN KEY (chair_id) REFERENCES researcher (user_id),
    CONSTRAINT session_type_valid CHECK (session_type IN ('oral', 'spotlight', 'poster', 'keynote')),
    CONSTRAINT session_times_in_order CHECK (start_time < end_time)
);

-- 2.5 Papers -----------------------------------------------------------------

CREATE TABLE paper (
    paper_id           INT           AUTO_INCREMENT PRIMARY KEY,
    conf_id            INT           NOT NULL,              -- SubmittedTo
    track_no           SMALLINT      NOT NULL,
    title              VARCHAR(300)  NOT NULL,
    abstract           TEXT          NOT NULL,
    status             VARCHAR(10)   NOT NULL DEFAULT 'submitted',
    submitted_at       DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    avg_score          DECIMAL(3,2),                        -- (revised) updated by a trigger
    decided_by         INT,                                 -- Decides
    decision           VARCHAR(6),
    presentation_type  VARCHAR(10),
    decided_at         DATETIME,
    session_id         INT,                                 -- PresentedIn
    slot_order         SMALLINT,
    FOREIGN KEY (conf_id, track_no) REFERENCES track (conf_id, track_no),
    FOREIGN KEY (decided_by) REFERENCES program_chair (user_id),
    FOREIGN KEY (session_id) REFERENCES session (session_id),
    UNIQUE (session_id, slot_order),
    CONSTRAINT paper_status_valid CHECK (status IN ('submitted', 'withdrawn', 'accepted', 'rejected', 'removed')),
    CONSTRAINT paper_avg_in_range CHECK (avg_score BETWEEN 1 AND 6),
    CONSTRAINT paper_decision_valid CHECK (decision IN ('accept', 'reject')),
    CONSTRAINT paper_presentation_valid CHECK (presentation_type IN ('oral', 'spotlight', 'poster')),
    -- only accepted papers get a presentation type and a place in the program
    CONSTRAINT only_accepted_get_type CHECK (presentation_type IS NULL OR decision = 'accept'),
    CONSTRAINT only_accepted_in_program CHECK (session_id IS NULL OR status = 'accepted')
);

CREATE TABLE paper_keyword (                                -- multivalued attribute Paper.keywords
    paper_id  INT,
    keyword   VARCHAR(60)  CHECK (keyword <> ''),
    PRIMARY KEY (paper_id, keyword),
    FOREIGN KEY (paper_id) REFERENCES paper (paper_id) ON DELETE CASCADE
);

CREATE TABLE paper_version (                                -- weak entity of Paper
    paper_id      INT,
    version_no    SMALLINT,
    file_path     VARCHAR(500)  NOT NULL,
    version_type  VARCHAR(12)   NOT NULL DEFAULT 'submission',
    uploaded_at   DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (paper_id, version_no),
    FOREIGN KEY (paper_id) REFERENCES paper (paper_id) ON DELETE CASCADE,
    CONSTRAINT version_is_pdf CHECK (file_path LIKE '%.pdf'),
    CONSTRAINT version_type_valid CHECK (version_type IN ('submission', 'camera_ready'))
);

CREATE TABLE writes (                                       -- Author - Paper
    author_id         INT,
    paper_id          INT,
    author_order      SMALLINT  NOT NULL CHECK (author_order > 0),
    is_corresponding  BOOLEAN   NOT NULL DEFAULT FALSE,
    PRIMARY KEY (author_id, paper_id),
    UNIQUE (paper_id, author_order),                        -- no two authors in the same position
    FOREIGN KEY (author_id) REFERENCES author (user_id),
    FOREIGN KEY (paper_id) REFERENCES paper (paper_id) ON DELETE CASCADE
);

CREATE TABLE tagged_with (                                  -- Paper - ResearchArea
    paper_id    INT,
    area_id     INT,
    is_primary  BOOLEAN  NOT NULL DEFAULT FALSE,
    PRIMARY KEY (paper_id, area_id),
    FOREIGN KEY (paper_id) REFERENCES paper (paper_id) ON DELETE CASCADE,
    FOREIGN KEY (area_id) REFERENCES research_area (area_id)
);

CREATE TABLE has_expertise (                                -- Researcher - ResearchArea
    researcher_id  INT,
    area_id        INT,
    level          VARCHAR(12)  NOT NULL DEFAULT 'familiar',
    PRIMARY KEY (researcher_id, area_id),
    FOREIGN KEY (researcher_id) REFERENCES researcher (user_id) ON DELETE CASCADE,
    FOREIGN KEY (area_id) REFERENCES research_area (area_id),
    CONSTRAINT expertise_level_valid CHECK (level IN ('familiar', 'experienced', 'expert'))
);

CREATE TABLE publication_record (                           -- weak entity of Researcher
    researcher_id  INT,
    record_no      SMALLINT,
    title          VARCHAR(300)  NOT NULL,
    venue          VARCHAR(200)  NOT NULL,
    year           SMALLINT      NOT NULL,
    doi            VARCHAR(100),
    verified_by    INT,                                     -- VerifiedBy
    verified_at    DATETIME,
    PRIMARY KEY (researcher_id, record_no),
    UNIQUE (researcher_id, doi),
    FOREIGN KEY (researcher_id) REFERENCES researcher (user_id) ON DELETE CASCADE,
    FOREIGN KEY (verified_by) REFERENCES administrator (user_id),
    CONSTRAINT publication_year_valid CHECK (year BETWEEN 1950 AND 2100),
    CONSTRAINT verification_recorded_fully CHECK ((verified_by IS NULL) = (verified_at IS NULL))
);

-- 2.6 Bidding, conflicts and assignments ---------------------------------------

CREATE TABLE bids (                                         -- Reviewer - Paper
    reviewer_id  INT,
    paper_id     INT,
    bid_level    VARCHAR(11)  NOT NULL,
    bid_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (reviewer_id, paper_id),
    FOREIGN KEY (reviewer_id) REFERENCES reviewer (user_id),
    FOREIGN KEY (paper_id) REFERENCES paper (paper_id) ON DELETE CASCADE,
    CONSTRAINT bid_level_valid CHECK (bid_level IN ('eager', 'willing', 'in_a_pinch', 'not_willing'))
);

CREATE TABLE conflicts_with (                               -- Reviewer - Paper
    reviewer_id  INT,
    paper_id     INT,
    reason       VARCHAR(200),
    source       VARCHAR(8)  NOT NULL DEFAULT 'declared',  -- declared by the reviewer or detected by the system
    recorded_at  DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (reviewer_id, paper_id),
    FOREIGN KEY (reviewer_id) REFERENCES reviewer (user_id),
    FOREIGN KEY (paper_id) REFERENCES paper (paper_id) ON DELETE CASCADE,
    CONSTRAINT conflict_source_valid CHECK (source IN ('declared', 'detected'))
);

CREATE TABLE assigns (                                      -- ternary ProgramChair - Reviewer - Paper
    reviewer_id  INT,
    paper_id     INT,
    assigned_by  INT       NOT NULL,                        -- one assigning chair per (reviewer, paper)
    assigned_at  DATETIME  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    due_date     DATETIME  NOT NULL,
    anon_label   CHAR(1)   NOT NULL,                        -- shown to authors as "Reviewer A", "Reviewer B", ...
    PRIMARY KEY (reviewer_id, paper_id),
    UNIQUE (paper_id, anon_label),
    FOREIGN KEY (reviewer_id) REFERENCES reviewer (user_id),
    FOREIGN KEY (paper_id) REFERENCES paper (paper_id) ON DELETE CASCADE,
    FOREIGN KEY (assigned_by) REFERENCES program_chair (user_id)
);

-- 2.7 Reviews and what is attached to them --------------------------------------

CREATE TABLE review (
    review_id              INT         AUTO_INCREMENT PRIMARY KEY,
    reviewer_id            INT         NOT NULL,
    paper_id               INT         NOT NULL,
    summary                TEXT,
    strengths              TEXT,
    weaknesses             TEXT,
    questions              TEXT,
    overall_rating         SMALLINT,
    confidence             SMALLINT,
    confidential_comments  TEXT,                            -- (revised) only the chairs see this
    status                 VARCHAR(9)  NOT NULL DEFAULT 'draft',
    submitted_at           DATETIME,
    updated_at             DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (reviewer_id, paper_id),                         -- Produces: one review per assignment
    FOREIGN KEY (reviewer_id, paper_id) REFERENCES assigns (reviewer_id, paper_id) ON DELETE CASCADE,
    CONSTRAINT overall_rating_range CHECK (overall_rating BETWEEN 1 AND 6),
    CONSTRAINT confidence_range CHECK (confidence BETWEEN 1 AND 5),
    CONSTRAINT review_status_valid CHECK (status IN ('draft', 'submitted')),
    -- a review can only be submitted once it is complete
    CONSTRAINT review_complete_to_submit CHECK (status = 'draft' OR (summary IS NOT NULL AND overall_rating IS NOT NULL
                                AND confidence IS NOT NULL AND submitted_at IS NOT NULL))
);

CREATE TABLE scores (                                       -- (revised) Review - ReviewCriterion
    review_id     INT,
    conf_id       INT,
    criterion_no  SMALLINT,
    score         SMALLINT  NOT NULL,
    PRIMARY KEY (review_id, conf_id, criterion_no),
    FOREIGN KEY (review_id) REFERENCES review (review_id) ON DELETE CASCADE,
    FOREIGN KEY (conf_id, criterion_no) REFERENCES review_criterion (conf_id, criterion_no) ON DELETE CASCADE
);

CREATE TABLE rates (                                        -- AreaChair - Review (additional functionality)
    review_id      INT       PRIMARY KEY,
    area_chair_id  INT       NOT NULL,
    rating         SMALLINT  NOT NULL,                      -- 1 poor, 2 good, 3 excellent
    comment        TEXT,
    rated_at       DATETIME  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (review_id) REFERENCES review (review_id) ON DELETE CASCADE,
    FOREIGN KEY (area_chair_id) REFERENCES area_chair (user_id),
    CONSTRAINT review_quality_scale CHECK (rating BETWEEN 1 AND 3)
);

CREATE TABLE rebuttal (                                     -- weak entity of Review
    review_id    INT,
    rebuttal_no  SMALLINT,
    author_id    INT       NOT NULL,                        -- PostsRebuttal
    content      TEXT      NOT NULL,
    posted_at    DATETIME  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (review_id, rebuttal_no),
    FOREIGN KEY (review_id) REFERENCES review (review_id) ON DELETE CASCADE,
    FOREIGN KEY (author_id) REFERENCES author (user_id)
);

CREATE TABLE discussion_post (                              -- weak entity of Paper
    paper_id        INT,
    post_no         INT,
    posted_by       INT          NOT NULL,                  -- Posts
    parent_post_no  INT,                                    -- RepliesTo (NULL = starts a new thread)
    content         TEXT         NOT NULL,
    visibility      VARCHAR(11)  NOT NULL DEFAULT 'reviewers',
    posted_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (paper_id, post_no),
    FOREIGN KEY (paper_id) REFERENCES paper (paper_id) ON DELETE CASCADE,
    FOREIGN KEY (posted_by) REFERENCES researcher (user_id),
    FOREIGN KEY (paper_id, parent_post_no) REFERENCES discussion_post (paper_id, post_no) ON DELETE CASCADE,
    CONSTRAINT post_visibility_valid CHECK (visibility IN ('reviewers', 'chairs_only'))
);

CREATE TABLE oversees (                                     -- AreaChair - Paper
    paper_id       INT       PRIMARY KEY,
    area_chair_id  INT       NOT NULL,
    assigned_at    DATETIME  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (paper_id) REFERENCES paper (paper_id) ON DELETE CASCADE,
    FOREIGN KEY (area_chair_id) REFERENCES area_chair (user_id)
);

CREATE TABLE meta_review (
    meta_review_id  INT          AUTO_INCREMENT PRIMARY KEY,
    paper_id        INT          NOT NULL UNIQUE,           -- Concludes: one meta-review per oversees row
    recommendation  VARCHAR(16)  NOT NULL,
    justification   TEXT         NOT NULL,
    submitted_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (paper_id) REFERENCES oversees (paper_id) ON DELETE CASCADE,
    CONSTRAINT recommendation_valid CHECK (recommendation IN ('accept_oral', 'accept_spotlight', 'accept_poster', 'reject'))
);
