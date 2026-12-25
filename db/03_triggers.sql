-- BeurIPS: triggers (Design Report, Section 4.2).
-- Each rejecting trigger raises SQLSTATE 45000; the API shows the message on the page.

DELIMITER //

-- 4.2.1 A reviewer may only be assigned if they sit on the paper's track committee,
-- have no conflict of interest with it and are below their paper limit.
CREATE TRIGGER assigns_check
BEFORE INSERT ON assigns
FOR EACH ROW
BEGIN
    IF NOT EXISTS (SELECT 1
                     FROM paper p
                     JOIN reviews_for rf ON rf.conf_id = p.conf_id AND rf.track_no = p.track_no
                    WHERE p.paper_id = NEW.paper_id
                      AND rf.reviewer_id = NEW.reviewer_id) THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'This reviewer is not on the committee of the paper''s track';
    END IF;
    IF EXISTS (SELECT 1 FROM writes         WHERE paper_id = NEW.paper_id AND author_id   = NEW.reviewer_id)
    OR EXISTS (SELECT 1 FROM conflicts_with WHERE paper_id = NEW.paper_id AND reviewer_id = NEW.reviewer_id)
    OR EXISTS (SELECT 1 FROM auto_conflict  WHERE paper_id = NEW.paper_id AND reviewer_id = NEW.reviewer_id) THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'This reviewer has a conflict of interest with the paper';
    END IF;
    IF EXISTS (SELECT 1
                 FROM reviewer_load rl
                 JOIN paper p ON p.conf_id = rl.conf_id
                WHERE p.paper_id = NEW.paper_id
                  AND rl.reviewer_id = NEW.reviewer_id
                  AND rl.assigned >= rl.capacity) THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'This reviewer already has the maximum number of papers';
    END IF;
END //

-- 4.2.2 Keep paper.avg_score equal to the average of the submitted overall ratings.
CREATE TRIGGER review_update_avg
AFTER UPDATE ON review
FOR EACH ROW
BEGIN
    UPDATE paper
       SET avg_score = (SELECT ROUND(AVG(overall_rating), 2)
                          FROM review
                         WHERE paper_id = NEW.paper_id
                           AND status = 'submitted')
     WHERE paper_id = NEW.paper_id;
END //

-- 4.2.3 Reject invitations to researchers who do not meet the conference's rules.
CREATE TRIGGER invites_check_eligibility
BEFORE INSERT ON invites
FOR EACH ROW
BEGIN
    DECLARE v_pubs, v_reviews INT;
    DECLARE v_quality DECIMAL(3,2);
    DECLARE v_min_pubs, v_min_reviews INT;
    DECLARE v_min_quality DECIMAL(3,2);
    SELECT verified_pubs, reviews_written, COALESCE(avg_review_quality, 0)
      INTO v_pubs, v_reviews, v_quality
      FROM researcher_track_record
     WHERE researcher_id = NEW.researcher_id;
    SELECT min_pubs_reviewer, min_reviews_ac, min_quality_ac
      INTO v_min_pubs, v_min_reviews, v_min_quality
      FROM conference
     WHERE conf_id = NEW.conf_id;
    IF NEW.role = 'reviewer' AND v_pubs < v_min_pubs THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Not eligible: too few verified publications to review for this conference';
    END IF;
    IF NEW.role = 'area_chair' AND (v_reviews < v_min_reviews OR v_quality < v_min_quality) THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Not eligible: too few past reviews or too low review quality to be an area chair';
    END IF;
END //

-- 4.2.4 An accepted invitation puts the researcher on the track's committee.
CREATE TRIGGER invites_join_committee
AFTER UPDATE ON invites
FOR EACH ROW
BEGIN
    IF OLD.status = 'pending' AND NEW.status = 'accepted' THEN
        IF NEW.role = 'reviewer' THEN
            INSERT INTO reviewer (user_id) VALUES (NEW.researcher_id)
                ON DUPLICATE KEY UPDATE user_id = user_id;      -- may already have the role
            INSERT INTO reviews_for (reviewer_id, conf_id, track_no, max_load)
                VALUES (NEW.researcher_id, NEW.conf_id, NEW.track_no, NEW.max_load);
        ELSE
            INSERT INTO area_chair (user_id) VALUES (NEW.researcher_id)
                ON DUPLICATE KEY UPDATE user_id = user_id;
            INSERT INTO ac_for (area_chair_id, conf_id, track_no)
                VALUES (NEW.researcher_id, NEW.conf_id, NEW.track_no);
        END IF;
    END IF;
END //

-- 4.2.5 A decision needs every assigned review, and nobody decides on their own paper (2(c)).
CREATE TRIGGER paper_decision_check
BEFORE UPDATE ON paper
FOR EACH ROW
BEGIN
    DECLARE v_assigned, v_completed INT;
    IF NEW.decision IS NOT NULL
       AND NOT (NEW.decision <=> OLD.decision AND NEW.decided_by <=> OLD.decided_by) THEN
        IF EXISTS (SELECT 1 FROM writes
                    WHERE paper_id = NEW.paper_id AND author_id = NEW.decided_by) THEN
            SIGNAL SQLSTATE '45000'
                SET MESSAGE_TEXT = 'A chair cannot decide on their own paper; another program chair has to';
        END IF;
        SELECT COUNT(*), COUNT(r.review_id)
          INTO v_assigned, v_completed
          FROM assigns a
          LEFT JOIN review r ON r.reviewer_id = a.reviewer_id
                            AND r.paper_id = a.paper_id
                            AND r.status = 'submitted'
         WHERE a.paper_id = NEW.paper_id;
        IF v_completed = 0 OR v_completed < v_assigned THEN
            SIGNAL SQLSTATE '45000'
                SET MESSAGE_TEXT = 'A decision needs every assigned review: wait for the missing reviews or remove those reviewers';
        END IF;
    END IF;
END //

-- 4.2.6 When a conference leaves the camera-ready phase, accepted papers without a
-- camera-ready version are removed from the program (2(d)).
CREATE TRIGGER conference_drop_unfinished
AFTER UPDATE ON conference
FOR EACH ROW
BEGIN
    IF OLD.phase = 'camera_ready' AND NEW.phase = 'program' THEN
        UPDATE paper
           SET status = 'removed', session_id = NULL, slot_order = NULL
         WHERE conf_id = NEW.conf_id
           AND status = 'accepted'
           AND paper_id NOT IN (SELECT paper_id FROM paper_version WHERE version_type = 'camera_ready');
    END IF;
END //

-- 4.2.7 A room cannot host two sessions that overlap in time, in any conference (2(e)).
-- The room's row is locked first, so two chairs who book it at the same moment wait for each other.
CREATE TRIGGER session_room_free
BEFORE INSERT ON session
FOR EACH ROW
BEGIN
    DECLARE v_capacity INT;
    DECLARE v_clash, v_message VARCHAR(128);
    SELECT capacity INTO v_capacity
      FROM room
     WHERE building_code = NEW.building_code AND room_no = NEW.room_no
       FOR UPDATE;
    SELECT CONCAT('"', LEFT(s.title, 60), '" (', c.acronym, ' ', c.year, ')')
      INTO v_clash
      FROM session s
      JOIN conference c ON c.conf_id = s.conf_id
     WHERE s.building_code = NEW.building_code
       AND s.room_no = NEW.room_no
       AND s.session_date = NEW.session_date
       AND s.start_time < NEW.end_time
       AND NEW.start_time < s.end_time
     LIMIT 1
       FOR SHARE;
    IF v_clash IS NOT NULL THEN
        SET v_message = CONCAT('The room is already booked then for ', v_clash);
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = v_message;
    END IF;
END //

DELIMITER ;
