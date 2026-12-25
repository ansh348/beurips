using System.Security.Claims;
using System.Text.Json;
using BeurIPS.Api.Infrastructure;

namespace BeurIPS.Api.Endpoints;

/// <summary>Design Report 3.2.1 (browse conferences) plus what a program chair needs to set up
/// and run a conference: details, tracks, criteria, co-chairs, phases and the program.</summary>
public static class ConferenceEndpoints
{
    public static void Map(RouteGroupBuilder api)
    {
        api.MapGet("/catalogue", async (Db db) => new
        {
            areas = await db.Query("SELECT area_id, name FROM research_area ORDER BY name"),
            departments = await db.Query("SELECT dept_code, name, faculty FROM department ORDER BY name"),
            buildings = await db.Query("SELECT building_code, name FROM building ORDER BY building_code"),
            rooms = await db.Query("""
                SELECT r.building_code, r.room_no, r.capacity, r.room_type, b.name AS building
                FROM room r JOIN building b ON b.building_code = r.building_code
                ORDER BY r.building_code, r.room_no
                """),
        });

        // A1  Filter drop-downs: research areas and the locations of open conferences
        api.MapGet("/conferences/filters", async (Db db) => new
        {
            areas = await db.Query("SELECT area_id, name FROM research_area ORDER BY name"),
            locations = (await db.Query("SELECT DISTINCT location FROM conference WHERE phase = 'submission' ORDER BY location"))
                .Select(r => r.Str("location")),
        });

        // A2  Open conferences. Every filter is optional: NULL means "not used".
        api.MapGet("/conferences/open", (int? area_id, DateTime? deadline_from, DateTime? deadline_to, string? location,
                DateTime? dates_from, DateTime? dates_to, Db db) => db.Query("""
            SELECT c.conf_id, c.acronym, c.year, c.name, c.location,
                   c.start_date, c.end_date,
                   MIN(COALESCE(t.submission_deadline, c.submission_deadline)) AS closes_at
            FROM conference c
            JOIN track t ON t.conf_id = c.conf_id
            WHERE c.phase = 'submission'
              AND COALESCE(t.submission_deadline, c.submission_deadline) > NOW()
              AND (@area_id IS NULL OR EXISTS (SELECT 1 FROM covers cv
                                                WHERE cv.conf_id = c.conf_id
                                                  AND cv.area_id = @area_id))
              AND (@deadline_from IS NULL OR COALESCE(t.submission_deadline, c.submission_deadline) >= @deadline_from)
              AND (@deadline_to   IS NULL OR COALESCE(t.submission_deadline, c.submission_deadline) <= @deadline_to)
              AND (@location      IS NULL OR c.location = @location)
              AND (@dates_from    IS NULL OR c.start_date >= @dates_from)
              AND (@dates_to      IS NULL OR c.end_date   <= @dates_to)
            GROUP BY c.conf_id
            ORDER BY closes_at
            """, new
        {
            area_id,
            deadline_from,
            // "to" dates include the whole day
            deadline_to = deadline_to?.Date.AddDays(1).AddSeconds(-1),
            location = string.IsNullOrWhiteSpace(location) ? null : location,
            dates_from,
            dates_to,
        }));

        // Every approved conference (for the program and the archive)
        api.MapGet("/conferences", (Db db) => db.Query("""
            SELECT c.conf_id, c.acronym, c.year, c.name, c.location, c.start_date, c.end_date, c.phase,
                   (SELECT COUNT(*) FROM paper p WHERE p.conf_id = c.conf_id AND p.status = 'accepted') AS accepted_papers
            FROM conference c
            WHERE c.approval_decision = 'approved'
            ORDER BY c.start_date DESC
            """));

        api.MapGet("/conferences/{confId:int}", async (int confId, ClaimsPrincipal user, Db db, Access access) =>
        {
            var uid = user.Uid();
            var isChair = await access.IsChair(uid, confId);

            // A3  Conference page: details and research areas
            var conf = await db.One("""
                SELECT c.conf_id, c.name, c.acronym, c.year, c.description, c.review_mode, c.location,
                       c.start_date, c.end_date, c.max_submissions_per_author,
                       (SELECT GROUP_CONCAT(ra.name ORDER BY ra.name SEPARATOR ', ')
                          FROM covers cv JOIN research_area ra ON ra.area_id = cv.area_id
                         WHERE cv.conf_id = c.conf_id) AS research_areas,
                       c.phase, c.submission_deadline, c.review_deadline, c.rebuttal_start, c.rebuttal_end,
                       c.decision_date, c.camera_ready_deadline,
                       c.min_pubs_reviewer, c.min_reviews_ac, c.min_quality_ac,
                       c.max_papers_per_reviewer, c.min_reviewers_per_paper,
                       c.approval_decision, c.approval_decided_at
                FROM conference c
                WHERE c.conf_id = @conf_id
                """, new { conf_id = confId }) ?? throw ApiError.NotFound("No such conference.");

            if (conf.Str("approval_decision") != "approved" && !isChair && !user.IsAdmin())
                throw ApiError.NotFound("This conference has not been approved yet.");

            // A4  Conference page: the tracks that are still open
            var openTracks = await db.Query("""
                SELECT t.track_no, t.name, t.description, d.name AS host_department,
                       COALESCE(t.submission_deadline, c.submission_deadline) AS deadline
                FROM track t
                JOIN conference c ON c.conf_id = t.conf_id
                JOIN department d ON d.dept_code = t.dept_code
                WHERE t.conf_id = @conf_id
                  AND c.phase = 'submission'
                  AND COALESCE(t.submission_deadline, c.submission_deadline) > NOW()
                ORDER BY t.track_no
                """, new { conf_id = confId });

            var tracks = await db.Query("""
                SELECT t.track_no, t.name, t.description, t.dept_code, d.name AS host_department,
                       t.submission_deadline AS own_deadline,
                       COALESCE(t.submission_deadline, c.submission_deadline) AS deadline,
                       (SELECT COUNT(*) FROM paper p WHERE p.conf_id = t.conf_id AND p.track_no = t.track_no) AS papers
                FROM track t
                JOIN conference c ON c.conf_id = t.conf_id
                JOIN department d ON d.dept_code = t.dept_code
                WHERE t.conf_id = @conf_id
                ORDER BY t.track_no
                """, new { conf_id = confId });

            var areas = await db.Query("""
                SELECT ra.area_id, ra.name FROM covers cv JOIN research_area ra ON ra.area_id = cv.area_id
                WHERE cv.conf_id = @conf_id ORDER BY ra.name
                """, new { conf_id = confId });

            var criteria = await db.Query("""
                SELECT criterion_no, name, description, min_score, max_score
                FROM review_criterion WHERE conf_id = @conf_id ORDER BY criterion_no
                """, new { conf_id = confId });

            var chairs = await db.Query("""
                SELECT ch.chair_id AS user_id, u.first_name, u.last_name, u.affiliation, u.email, ch.is_general_chair
                FROM chairs ch JOIN users u ON u.user_id = ch.chair_id
                WHERE ch.conf_id = @conf_id
                ORDER BY ch.is_general_chair DESC, u.last_name
                """, new { conf_id = confId });

            var myRoles = (await db.Query("""
                SELECT 'program chair' AS role FROM chairs WHERE chair_id = @uid AND conf_id = @conf_id
                UNION SELECT 'area chair' FROM ac_for WHERE area_chair_id = @uid AND conf_id = @conf_id
                UNION SELECT 'reviewer' FROM reviews_for WHERE reviewer_id = @uid AND conf_id = @conf_id
                UNION SELECT 'author' FROM writes w JOIN paper p ON p.paper_id = w.paper_id
                       WHERE w.author_id = @uid AND p.conf_id = @conf_id
                """, new { uid, conf_id = confId })).Select(r => r.Str("role")).ToList();

            var mySubmissions = Convert.ToInt32(await db.Scalar("""
                SELECT COUNT(*) FROM writes w JOIN paper p ON p.paper_id = w.paper_id
                WHERE w.author_id = @uid AND p.conf_id = @conf_id AND p.status <> 'withdrawn'
                """, new { uid, conf_id = confId }));

            return new
            {
                conference = conf,
                open_tracks = openTracks,
                tracks,
                areas,
                criteria,
                chairs,
                my_roles = myRoles,
                my_submissions = mySubmissions,
                next_phase = Phases.Next(conf.Str("phase")),
            };
        });

        // A researcher proposes a conference; they become its general chair and an
        // administrator must approve it before it can leave the setup phase.
        api.MapPost("/conferences", async (JsonElement b, ClaimsPrincipal user, Db db) =>
        {
            user.RequireResearcher();
            var uid = user.Uid();
            var tracks = b.Arr("tracks");
            var criteria = b.Arr("criteria");
            if (tracks.Count == 0) throw ApiError.BadRequest("Add at least one track.");
            if (criteria.Count == 0) throw ApiError.BadRequest("Add at least one review criterion.");

            await using var s = await db.Begin();
            var confId = (int)await s.Insert("""
                INSERT INTO conference (name, acronym, year, description, review_mode, location, start_date, end_date,
                    submission_deadline, review_deadline, rebuttal_start, rebuttal_end, decision_date, camera_ready_deadline,
                    min_pubs_reviewer, min_reviews_ac, min_quality_ac,
                    max_submissions_per_author, max_papers_per_reviewer, min_reviewers_per_paper)
                VALUES (@name, @acronym, @year, @description, @review_mode, @location, @start_date, @end_date,
                    @submission_deadline, @review_deadline, @rebuttal_start, @rebuttal_end, @decision_date, @camera_ready_deadline,
                    @min_pubs_reviewer, @min_reviews_ac, @min_quality_ac,
                    @max_submissions_per_author, @max_papers_per_reviewer, @min_reviewers_per_paper)
                """, ConferenceFields(b));
            await s.Exec("INSERT INTO program_chair (user_id) VALUES (@uid) ON DUPLICATE KEY UPDATE user_id = user_id", new { uid });
            await s.Exec("INSERT INTO chairs (chair_id, conf_id, is_general_chair) VALUES (@uid, @conf_id, TRUE)",
                new { uid, conf_id = confId });
            foreach (var areaId in b.IntList("area_ids"))
                await s.Exec("INSERT INTO covers (conf_id, area_id) VALUES (@conf_id, @area_id)", new { conf_id = confId, area_id = areaId });
            var no = 1;
            foreach (var t in tracks) await InsertTrack(s, confId, no++, t);
            no = 1;
            foreach (var c in criteria) await InsertCriterion(s, confId, no++, c);
            await s.Commit();
            return new { conf_id = confId };
        });

        api.MapPut("/conferences/{confId:int}", async (int confId, JsonElement b, ClaimsPrincipal user, Db db, Access access) =>
        {
            await access.RequireChair(user.Uid(), confId);
            var f = ConferenceFields(b);
            await db.Exec("""
                UPDATE conference
                SET name = @name, acronym = @acronym, year = @year, description = @description,
                    review_mode = @review_mode, location = @location, start_date = @start_date, end_date = @end_date,
                    submission_deadline = @submission_deadline, review_deadline = @review_deadline,
                    rebuttal_start = @rebuttal_start, rebuttal_end = @rebuttal_end,
                    decision_date = @decision_date, camera_ready_deadline = @camera_ready_deadline,
                    min_pubs_reviewer = @min_pubs_reviewer, min_reviews_ac = @min_reviews_ac, min_quality_ac = @min_quality_ac,
                    max_submissions_per_author = @max_submissions_per_author,
                    max_papers_per_reviewer = @max_papers_per_reviewer,
                    min_reviewers_per_paper = @min_reviewers_per_paper
                WHERE conf_id = @conf_id
                """, new Dictionary<string, object?>(f) { ["conf_id"] = confId });
            return new { ok = true };
        });

        api.MapPut("/conferences/{confId:int}/areas", async (int confId, JsonElement b, ClaimsPrincipal user, Db db, Access access) =>
        {
            await access.RequireChair(user.Uid(), confId);
            await using var s = await db.Begin();
            await s.Exec("DELETE FROM covers WHERE conf_id = @conf_id", new { conf_id = confId });
            foreach (var areaId in b.IntList("area_ids"))
                await s.Exec("INSERT INTO covers (conf_id, area_id) VALUES (@conf_id, @area_id)", new { conf_id = confId, area_id = areaId });
            await s.Commit();
            return new { ok = true };
        });

        // Tracks ----------------------------------------------------------------------
        api.MapPost("/conferences/{confId:int}/tracks", async (int confId, JsonElement b, ClaimsPrincipal user, Db db, Access access) =>
        {
            await access.RequireChair(user.Uid(), confId);
            await RequirePhase(access, confId, "setup", "submission", "add tracks");
            await using var s = await db.Begin();
            var no = Convert.ToInt32(await s.Scalar("SELECT COALESCE(MAX(track_no), 0) + 1 FROM track WHERE conf_id = @conf_id",
                new { conf_id = confId }));
            await InsertTrack(s, confId, no, b);
            await s.Commit();
            return new { track_no = no };
        });

        api.MapPut("/conferences/{confId:int}/tracks/{trackNo:int}",
            async (int confId, int trackNo, JsonElement b, ClaimsPrincipal user, Db db, Access access) =>
            {
                await access.RequireChair(user.Uid(), confId);
                await db.Exec("""
                    UPDATE track SET name = @name, description = @description,
                           submission_deadline = @submission_deadline, dept_code = @dept_code
                    WHERE conf_id = @conf_id AND track_no = @track_no
                    """, new
                {
                    conf_id = confId, track_no = trackNo, name = b.ReqStr("name"), description = b.Str("description"),
                    submission_deadline = b.Date("submission_deadline"), dept_code = b.ReqStr("dept_code"),
                });
                return new { ok = true };
            });

        api.MapDelete("/conferences/{confId:int}/tracks/{trackNo:int}",
            async (int confId, int trackNo, ClaimsPrincipal user, Db db, Access access) =>
            {
                await access.RequireChair(user.Uid(), confId);
                if (await db.Exists("SELECT 1 FROM paper WHERE conf_id = @conf_id AND track_no = @track_no",
                        new { conf_id = confId, track_no = trackNo }))
                    throw ApiError.Conflict("Papers were submitted to this track, so it cannot be deleted.");
                await db.Exec("DELETE FROM track WHERE conf_id = @conf_id AND track_no = @track_no",
                    new { conf_id = confId, track_no = trackNo });
                return new { ok = true };
            });

        // Review criteria (revision R2) -------------------------------------------------
        api.MapPost("/conferences/{confId:int}/criteria", async (int confId, JsonElement b, ClaimsPrincipal user, Db db, Access access) =>
        {
            await access.RequireChair(user.Uid(), confId);
            await RequirePhase(access, confId, "setup", "bidding", "add review criteria");
            await using var s = await db.Begin();
            var no = Convert.ToInt32(await s.Scalar(
                "SELECT COALESCE(MAX(criterion_no), 0) + 1 FROM review_criterion WHERE conf_id = @conf_id", new { conf_id = confId }));
            await InsertCriterion(s, confId, no, b);
            await s.Commit();
            return new { criterion_no = no };
        });

        api.MapDelete("/conferences/{confId:int}/criteria/{no:int}", async (int confId, int no, ClaimsPrincipal user, Db db, Access access) =>
        {
            await access.RequireChair(user.Uid(), confId);
            await RequirePhase(access, confId, "setup", "bidding", "remove review criteria");
            await db.Exec("DELETE FROM review_criterion WHERE conf_id = @conf_id AND criterion_no = @no", new { conf_id = confId, no });
            return new { ok = true };
        });

        // Co-chairs -----------------------------------------------------------------------
        api.MapPost("/conferences/{confId:int}/chairs", async (int confId, JsonElement b, ClaimsPrincipal user, Db db, Access access) =>
        {
            await access.RequireChair(user.Uid(), confId);
            var r = await db.One("""
                SELECT u.user_id FROM users u JOIN researcher r ON r.user_id = u.user_id
                WHERE u.email = @email AND u.account_status = 'active'
                """, new { email = b.ReqStr("email") }) ?? throw ApiError.NotFound("No active researcher has that e-mail address.");
            await using var s = await db.Begin();
            await s.Exec("INSERT INTO program_chair (user_id) VALUES (@id) ON DUPLICATE KEY UPDATE user_id = user_id", new { id = r.Int("user_id") });
            await s.Exec("INSERT INTO chairs (chair_id, conf_id, is_general_chair) VALUES (@id, @conf_id, FALSE)",
                new { id = r.Int("user_id"), conf_id = confId });
            await s.Commit();
            return new { ok = true };
        });

        api.MapDelete("/conferences/{confId:int}/chairs/{chairId:int}", async (int confId, int chairId, ClaimsPrincipal user, Db db, Access access) =>
        {
            await access.RequireChair(user.Uid(), confId);
            var n = await db.Exec("DELETE FROM chairs WHERE conf_id = @conf_id AND chair_id = @chair_id AND is_general_chair = FALSE",
                new { conf_id = confId, chair_id = chairId });
            if (n == 0) throw ApiError.BadRequest("The general chair cannot be removed.");
            return new { ok = true };
        });

        // Phases ------------------------------------------------------------------------------
        api.MapPost("/conferences/{confId:int}/advance", async (int confId, ClaimsPrincipal user, Db db, Access access) =>
        {
            await access.RequireChair(user.Uid(), confId);
            var conf = await access.Conference(confId);
            var phase = conf.Str("phase");
            var next = Phases.Next(phase) ?? throw ApiError.BadRequest("The conference is already completed.");

            await using var s = await db.Begin();
            int detected = 0, removed = 0;
            switch (phase)
            {
                case "setup":
                    if (conf.Str("approval_decision") != "approved")
                        throw ApiError.BadRequest(conf.Str("approval_decision") == "rejected"
                            ? "An administrator rejected this conference, so it cannot open."
                            : "An administrator has to approve the conference before it can open for submissions.");
                    if (!await s.Exists("SELECT 1 FROM track WHERE conf_id = @conf_id", new { conf_id = confId }))
                        throw ApiError.BadRequest("Add at least one track first.");
                    if (!await s.Exists("SELECT 1 FROM review_criterion WHERE conf_id = @conf_id", new { conf_id = confId }))
                        throw ApiError.BadRequest("Add at least one review criterion first.");
                    break;
                case "bidding":
                    // C7  When bidding closes the chair saves every detected conflict
                    detected = await s.Exec("""
                        INSERT INTO conflicts_with (reviewer_id, paper_id, reason, source)
                        SELECT ac.reviewer_id, ac.paper_id, MIN(ac.reason), 'detected'
                        FROM auto_conflict ac
                        JOIN paper p ON p.paper_id = ac.paper_id
                        WHERE p.conf_id = @conf_id
                          AND NOT EXISTS (SELECT 1 FROM conflicts_with cw
                                           WHERE cw.reviewer_id = ac.reviewer_id AND cw.paper_id = ac.paper_id)
                        GROUP BY ac.reviewer_id, ac.paper_id
                        """, new { conf_id = confId });
                    break;
                case "decision":
                    var undecided = Convert.ToInt32(await s.Scalar(
                        "SELECT COUNT(*) FROM paper WHERE conf_id = @conf_id AND status = 'submitted'", new { conf_id = confId }));
                    if (undecided > 0)
                        throw ApiError.BadRequest($"{undecided} paper(s) still have no decision. Decide every paper before releasing the decisions.");
                    break;
                case "camera_ready":
                    // trigger conference_drop_unfinished removes them when the phase changes below
                    removed = Convert.ToInt32(await s.Scalar(MissingCameraReady, new { conf_id = confId }));
                    break;
            }
            await s.Exec("UPDATE conference SET phase = @next WHERE conf_id = @conf_id AND phase = @phase",
                new { next, conf_id = confId, phase });
            await s.Commit();
            return new { phase = next, detected_conflicts = detected, removed_papers = removed };
        });

        // Chair overview -------------------------------------------------------------------
        api.MapGet("/conferences/{confId:int}/overview", async (int confId, ClaimsPrincipal user, Db db, Access access) =>
        {
            await access.RequireChair(user.Uid(), confId);
            return await db.One($"""
                SELECT
                  ({MissingCameraReady}) AS missing_camera_ready,
                  (SELECT COUNT(*) FROM paper WHERE conf_id = @conf_id) AS papers,
                  (SELECT COUNT(*) FROM paper WHERE conf_id = @conf_id AND status = 'submitted') AS active_papers,
                  (SELECT COUNT(*) FROM paper WHERE conf_id = @conf_id AND status = 'withdrawn') AS withdrawn_papers,
                  (SELECT COUNT(*) FROM paper WHERE conf_id = @conf_id AND status = 'accepted') AS accepted_papers,
                  (SELECT COUNT(*) FROM paper WHERE conf_id = @conf_id AND status = 'rejected') AS rejected_papers,
                  (SELECT COUNT(DISTINCT reviewer_id) FROM reviews_for WHERE conf_id = @conf_id) AS reviewers,
                  (SELECT COUNT(DISTINCT area_chair_id) FROM ac_for WHERE conf_id = @conf_id) AS area_chairs,
                  (SELECT COUNT(*) FROM assigns a JOIN paper p ON p.paper_id = a.paper_id WHERE p.conf_id = @conf_id) AS assignments,
                  (SELECT COUNT(*) FROM review r JOIN paper p ON p.paper_id = r.paper_id
                    WHERE p.conf_id = @conf_id AND r.status = 'submitted') AS submitted_reviews,
                  (SELECT COUNT(*) FROM bids b JOIN paper p ON p.paper_id = b.paper_id WHERE p.conf_id = @conf_id) AS bids,
                  (SELECT COUNT(*) FROM invites WHERE conf_id = @conf_id AND status = 'pending') AS pending_invitations,
                  (SELECT COUNT(*) FROM paper p WHERE p.conf_id = @conf_id AND p.status = 'submitted'
                      AND (SELECT COUNT(*) FROM assigns a WHERE a.paper_id = p.paper_id) <
                          (SELECT min_reviewers_per_paper FROM conference WHERE conf_id = @conf_id)) AS papers_needing_reviewers
                """, new { conf_id = confId });
        });

        // All papers of a conference for the chairs: scores, reviews, meta-reviews, decisions
        api.MapGet("/conferences/{confId:int}/papers", async (int confId, ClaimsPrincipal user, Db db, Access access) =>
        {
            var uid = user.Uid();
            await access.RequireChair(uid, confId);
            var released = Phases.DecisionsReleased((await access.Conference(confId)).Str("phase"));
            var papers = await db.Query("""
                SELECT p.paper_id, p.title, p.track_no, t.name AS track, p.status, p.avg_score,
                       ps.lowest, ps.highest, ps.score_gap,
                       EXISTS (SELECT 1 FROM writes w WHERE w.paper_id = p.paper_id AND w.author_id = @uid) AS own_paper,
                       EXISTS (SELECT 1 FROM paper_version v
                                WHERE v.paper_id = p.paper_id AND v.version_type = 'camera_ready') AS has_camera_ready,
                       p.decision, p.presentation_type, p.session_id, p.slot_order,
                       (SELECT GROUP_CONCAT(CONCAT(u.first_name, ' ', u.last_name) ORDER BY w.author_order SEPARATOR ', ')
                          FROM writes w JOIN users u ON u.user_id = w.author_id WHERE w.paper_id = p.paper_id) AS authors,
                       ps.assigned, ps.completed AS reviews_submitted,
                       c.min_reviewers_per_paper AS required,
                       CONCAT(acu.first_name, ' ', acu.last_name) AS area_chair,
                       mr.recommendation
                FROM paper p
                JOIN conference c  ON c.conf_id = p.conf_id
                JOIN track t       ON t.conf_id = p.conf_id AND t.track_no = p.track_no
                JOIN paper_score_summary ps ON ps.paper_id = p.paper_id
                LEFT JOIN oversees o    ON o.paper_id = p.paper_id
                LEFT JOIN users acu     ON acu.user_id = o.area_chair_id
                LEFT JOIN meta_review mr ON mr.paper_id = p.paper_id
                WHERE p.conf_id = @conf_id
                ORDER BY FIELD(p.status, 'submitted', 'accepted', 'rejected', 'withdrawn', 'removed'),
                         p.avg_score IS NULL, p.avg_score DESC, p.paper_id
                """, new { conf_id = confId, uid });
            // chairs learn about their own papers when every author does
            foreach (var own in papers.Where(r => r.Bool("own_paper")))
            {
                foreach (var k in new[] { "avg_score", "lowest", "highest", "score_gap", "assigned", "reviews_submitted", "area_chair", "recommendation" })
                    own[k] = null;
                if (released) continue;
                foreach (var k in new[] { "decision", "presentation_type", "session_id", "slot_order" }) own[k] = null;
                if (own.Str("status") is "accepted" or "rejected") own["status"] = "submitted";
            }
            return papers;
        });

        // Program sessions (Section 2.4) ------------------------------------------------------
        api.MapGet("/conferences/{confId:int}/program", async (int confId, ClaimsPrincipal user, Db db, Access access) =>
        {
            var conf = await access.Conference(confId);
            var uid = user.Uid();
            var isChair = await access.IsChair(uid, confId);
            var hideOwn = !Phases.DecisionsReleased(conf.Str("phase"));
            if (!Phases.AtLeast(conf.Str("phase"), "program") && !isChair)
                throw ApiError.NotFound("The program of this conference has not been published yet.");
            return new
            {
                conference = new { conf_id = confId, acronym = conf.Str("acronym"), year = conf.Int("year"), name = conf.Str("name"),
                                    location = conf.Str("location"), start_date = conf["start_date"], end_date = conf["end_date"],
                                    phase = conf.Str("phase") },
                sessions = await Sessions(db, confId, hideOwn ? uid : null),
                warnings = isChair ? await ParallelWarnings(db, confId, null, hideOwn ? uid : null) : [],
            };
        });

        api.MapPost("/conferences/{confId:int}/sessions", async (int confId, JsonElement b, ClaimsPrincipal user, Db db, Access access) =>
        {
            await access.RequireChair(user.Uid(), confId);
            var conf = await access.Conference(confId);
            if (!Phases.AtLeast(conf.Str("phase"), "decision"))
                throw ApiError.BadRequest("Sessions are planned once the decisions are being made.");
            var date = b.ReqDate("session_date").Date;
            if (date < Convert.ToDateTime(conf["start_date"]) || date > Convert.ToDateTime(conf["end_date"]))
                throw ApiError.BadRequest("The session must be on one of the conference days.");
            var start = TimeSpan.Parse(b.ReqStr("start_time"));
            var end = TimeSpan.Parse(b.ReqStr("end_time"));
            var room = new { building_code = b.ReqStr("building_code"), room_no = b.ReqStr("room_no") };

            await using var s = await db.Begin();
            var clash = await s.One("""
                SELECT s.title, c.acronym, c.year
                FROM session s JOIN conference c ON c.conf_id = s.conf_id
                WHERE s.building_code = @building_code AND s.room_no = @room_no AND s.session_date = @date
                  AND s.start_time < @end AND @start < s.end_time
                """, new { room.building_code, room.room_no, date, start, end });
            if (clash is not null)
                throw ApiError.Conflict($"The room is already booked then for \"{clash.Str("title")}\" ({clash.Str("acronym")} {clash.Int("year")}).");
            var id = await s.Insert("""
                INSERT INTO session (conf_id, building_code, room_no, chair_id, title, session_type, session_date, start_time, end_time)
                VALUES (@conf_id, @building_code, @room_no, @chair_id, @title, @session_type, @date, @start, @end)
                """, new
            {
                conf_id = confId, room.building_code, room.room_no, chair_id = b.Int("chair_id"), title = b.ReqStr("title"),
                session_type = b.Str("session_type").OneOf("session type", "oral", "spotlight", "poster", "keynote"),
                date, start, end,
            });
            await s.Commit();
            return new { session_id = id };
        });

        api.MapDelete("/conferences/{confId:int}/sessions/{sessionId:int}", async (int confId, int sessionId, ClaimsPrincipal user, Db db, Access access) =>
        {
            await access.RequireChair(user.Uid(), confId);
            await using var s = await db.Begin();
            await s.Exec("UPDATE paper SET session_id = NULL, slot_order = NULL WHERE session_id = @sid AND conf_id = @conf_id",
                new { sid = sessionId, conf_id = confId });
            await s.Exec("DELETE FROM session WHERE session_id = @sid AND conf_id = @conf_id", new { sid = sessionId, conf_id = confId });
            await s.Commit();
            return new { ok = true };
        });

        // Place an accepted paper in a session (PresentedIn), or take it out with session_id = null
        api.MapPut("/papers/{paperId:int}/session", async (int paperId, JsonElement b, ClaimsPrincipal user, Db db, Access access) =>
        {
            var paper = await access.ChairPaper(user.Uid(), paperId, ownAllowed: true);
            var sessionId = b.Int("session_id");
            await using var s = await db.Begin();
            if (sessionId is null)
            {
                await s.Exec("UPDATE paper SET session_id = NULL, slot_order = NULL WHERE paper_id = @paper_id", new { paper_id = paperId });
            }
            else
            {
                if (!await s.Exists("SELECT 1 FROM session WHERE session_id = @sid AND conf_id = @conf_id",
                        new { sid = sessionId, conf_id = paper.Int("conf_id") }))
                    throw ApiError.BadRequest("That session belongs to another conference.");
                if (DateTime.Now > Convert.ToDateTime(paper["camera_ready_deadline"])
                    && !await s.Exists("SELECT 1 FROM paper_version WHERE paper_id = @paper_id AND version_type = 'camera_ready'", new { paper_id = paperId }))
                    throw ApiError.BadRequest("The camera-ready deadline has passed and this paper has no camera-ready version, so it cannot be in the program.");
                var slot = b.Int("slot_order") ?? Convert.ToInt32(await s.Scalar(
                    "SELECT COALESCE(MAX(slot_order), 0) + 1 FROM paper WHERE session_id = @sid", new { sid = sessionId }));
                await s.Exec("UPDATE paper SET session_id = @sid, slot_order = @slot WHERE paper_id = @paper_id",
                    new { sid = sessionId, slot, paper_id = paperId });
            }
            await s.Commit();
            // the paper is placed; the chair is warned if one of its authors is now in two places at once
            return new { ok = true, warnings = await ParallelWarnings(db, paper.Int("conf_id"), paperId, null) };
        });
    }

    private const string MissingCameraReady = """
        SELECT COUNT(*) FROM paper p
        WHERE p.conf_id = @conf_id AND p.status = 'accepted'
          AND NOT EXISTS (SELECT 1 FROM paper_version v WHERE v.paper_id = p.paper_id AND v.version_type = 'camera_ready')
        """;

    /// <summary>Authors with papers in two parallel sessions (view parallel_presentation), as sentences.</summary>
    private static async Task<List<string>> ParallelWarnings(Db db, int confId, int? paperId, int? hideOwnOf) =>
        (await db.Query("""
            SELECT CONCAT(u.first_name, ' ', u.last_name) AS author, pp.paper_1, pp.paper_2, s1.title AS session_1, s2.title AS session_2
            FROM parallel_presentation pp
            JOIN users u    ON u.user_id = pp.author_id
            JOIN session s1 ON s1.session_id = pp.session_1
            JOIN session s2 ON s2.session_id = pp.session_2
            WHERE pp.conf_id = @conf_id
              AND (@paper_id IS NULL OR @paper_id IN (pp.paper_1, pp.paper_2))
              AND (@hide IS NULL OR NOT EXISTS (SELECT 1 FROM writes w WHERE w.author_id = @hide AND w.paper_id IN (pp.paper_1, pp.paper_2)))
            ORDER BY pp.paper_1, pp.paper_2, author
            """, new { conf_id = confId, paper_id = paperId, hide = hideOwnOf }))
        .Select(r => $"{r.Str("author")} has papers in two parallel sessions: #{r.Int("paper_1")} in \"{r.Str("session_1")}\" and #{r.Int("paper_2")} in \"{r.Str("session_2")}\".")
        .ToList();

    public static async Task<List<object>> Sessions(Db db, int confId, int? hideOwnOf = null)
    {
        var sessions = await db.Query("""
            SELECT s.session_id, s.title, s.session_type, s.session_date, s.start_time, s.end_time,
                   s.building_code, s.room_no, b.name AS building, r.capacity, r.room_type, s.chair_id,
                   CONCAT(u.first_name, ' ', u.last_name) AS chair_name
            FROM session s
            JOIN building b ON b.building_code = s.building_code
            JOIN room r     ON r.building_code = s.building_code AND r.room_no = s.room_no
            LEFT JOIN users u ON u.user_id = s.chair_id
            WHERE s.conf_id = @conf_id
            ORDER BY s.session_date, s.start_time
            """, new { conf_id = confId });
        var papers = await db.Query("""
            SELECT p.paper_id, p.title, p.session_id, p.slot_order, p.presentation_type,
                   (SELECT MAX(v.version_no) FROM paper_version v WHERE v.paper_id = p.paper_id) AS latest_version,
                   (SELECT GROUP_CONCAT(CONCAT(u.first_name, ' ', u.last_name) ORDER BY w.author_order SEPARATOR ', ')
                      FROM writes w JOIN users u ON u.user_id = w.author_id WHERE w.paper_id = p.paper_id) AS authors
            FROM paper p
            WHERE p.conf_id = @conf_id AND p.session_id IS NOT NULL
              AND (@hide IS NULL OR p.paper_id NOT IN (SELECT paper_id FROM writes WHERE author_id = @hide))
            ORDER BY p.session_id, p.slot_order
            """, new { conf_id = confId, hide = hideOwnOf });
        return sessions.Select(s => (object)new Dictionary<string, object?>(s)
        {
            ["papers"] = papers.Where(p => p.Int("session_id") == s.Int("session_id")).ToList(),
        }).ToList();
    }

    private static async Task RequirePhase(Access access, int confId, string from, string to, string what)
    {
        var phase = (await access.Conference(confId)).Str("phase");
        if (!Phases.Between(phase, from, to))
            throw ApiError.BadRequest($"You can only {what} up to the {to.Replace('_', ' ')} phase.");
    }

    private static Dictionary<string, object?> ConferenceFields(JsonElement b) => new()
    {
        ["name"] = b.ReqStr("name"),
        ["acronym"] = b.ReqStr("acronym"),
        ["year"] = b.ReqInt("year"),
        ["description"] = b.Str("description"),
        ["review_mode"] = (b.Str("review_mode") ?? "double_blind").OneOf("review mode", "single_blind", "double_blind"),
        ["location"] = b.ReqStr("location"),
        ["start_date"] = b.ReqDate("start_date").Date,
        ["end_date"] = b.ReqDate("end_date").Date,
        ["submission_deadline"] = b.ReqDate("submission_deadline"),
        ["review_deadline"] = b.ReqDate("review_deadline"),
        ["rebuttal_start"] = b.ReqDate("rebuttal_start"),
        ["rebuttal_end"] = b.ReqDate("rebuttal_end"),
        ["decision_date"] = b.ReqDate("decision_date"),
        ["camera_ready_deadline"] = b.ReqDate("camera_ready_deadline"),
        ["min_pubs_reviewer"] = b.Int("min_pubs_reviewer") ?? 0,
        ["min_reviews_ac"] = b.Int("min_reviews_ac") ?? 0,
        ["min_quality_ac"] = b.Dec("min_quality_ac") ?? 0,
        ["max_submissions_per_author"] = b.Int("max_submissions_per_author") ?? 5,
        ["max_papers_per_reviewer"] = b.Int("max_papers_per_reviewer") ?? 8,
        ["min_reviewers_per_paper"] = b.Int("min_reviewers_per_paper") ?? 3,
    };

    private static Task InsertTrack(Sql s, int confId, int no, JsonElement t) => s.Exec("""
        INSERT INTO track (conf_id, track_no, name, description, submission_deadline, dept_code)
        VALUES (@conf_id, @track_no, @name, @description, @submission_deadline, @dept_code)
        """, new
    {
        conf_id = confId, track_no = no, name = t.ReqStr("name"), description = t.Str("description"),
        submission_deadline = t.Date("submission_deadline"), dept_code = t.ReqStr("dept_code"),
    });

    private static Task InsertCriterion(Sql s, int confId, int no, JsonElement c) => s.Exec("""
        INSERT INTO review_criterion (conf_id, criterion_no, name, description, min_score, max_score)
        VALUES (@conf_id, @criterion_no, @name, @description, @min_score, @max_score)
        """, new
    {
        conf_id = confId, criterion_no = no, name = c.ReqStr("name"), description = c.Str("description"),
        min_score = c.Int("min_score") ?? 1, max_score = c.Int("max_score") ?? 4,
    });
}
