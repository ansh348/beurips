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

DELIMITER ;
