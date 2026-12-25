using System.Security.Claims;
using BeurIPS.Api.Infrastructure;

namespace BeurIPS.Api.Endpoints;

/// <summary>
/// The OpenReview-style pages: one forum per paper whose replies (reviews, rebuttals, comments,
/// meta-review, decision, review ratings) are filtered by what the viewer may read; the venue's
/// accepted papers; the Tasks page; the area chair console; and search.
/// The same rules as the other endpoints apply: authors read reviews only through the view
/// author_visible_review, decisions stay hidden until they are released (F1), confidential
/// comments and reviewer names are for the chairs and the area chair only.
/// </summary>
public static class ForumEndpoints
{
    public static void Map(RouteGroupBuilder api)
    {
        api.MapGet("/papers/{paperId:int}/forum", Forum);
        api.MapGet("/conferences/{confId:int}/accepted", Accepted);
        api.MapGet("/tasks", Tasks);
        api.MapGet("/conferences/{confId:int}/ac-console", AreaChairConsole);
        api.MapGet("/search", Search);
    }

    /// <summary>Who may open a paper's PDF: its authors, chairs, area chair and reviewers; reviewers of its
    /// track while they bid; and everyone once it is accepted and the decisions are released.</summary>
    public static async Task<bool> CanReadFile(Db db, Access access, int uid, Row paper)
    {
        var paperId = paper.Int("paper_id");
        if (await access.IsAuthor(uid, paperId) || await access.IsChair(uid, paper.Int("conf_id"))
            || await access.IsPaperAreaChair(uid, paperId) || await access.IsAssigned(uid, paperId))
            return true;
        var phase = paper.Str("phase");
        if (paper.Str("status") == "accepted" && Phases.DecisionsReleased(phase)) return true;
        return paper.Str("status") == "submitted" && phase == "bidding" && await IsTrackReviewer(db, uid, paper);
    }

    private static Task<bool> IsTrackReviewer(Db db, int uid, Row paper) => db.Exists("""
        SELECT 1 FROM reviews_for WHERE reviewer_id = @uid AND conf_id = @conf_id AND track_no = @track_no
        """, new { uid, conf_id = paper.Int("conf_id"), track_no = paper.Int("track_no") });

    private static async Task<object> Forum(int paperId, ClaimsPrincipal user, Db db, Access access)
    {
        var uid = user.Uid();
        var paper = await access.Paper(paperId);
        var confId = paper.Int("conf_id");
        var phase = paper.Str("phase");
        var rawStatus = paper.Str("status");
        var released = Phases.DecisionsReleased(phase);

        // a chair who wrote the paper sees it as an author, not as a chair
        var isAuthor = await access.IsAuthor(uid, paperId);
        var isChair = !isAuthor && await access.IsChair(uid, confId);
        var isAc = !isAuthor && await access.IsPaperAreaChair(uid, paperId);
        var isReviewer = await access.IsAssigned(uid, paperId);
        var isPublic = rawStatus == "accepted" && released;
        var isBidder = !isReviewer && rawStatus == "submitted" && Phases.Between(phase, "bidding", "discussion")
                       && await IsTrackReviewer(db, uid, paper);
        if (!(isChair || isAc || isAuthor || isReviewer || isPublic || isBidder))
            throw ApiError.Forbidden("You do not have permission to read this forum.");

        var staff = isChair || isAc;          // see reviewer names, confidential comments, ratings
        var decisionVisible = staff || released;
        // F1: before the release a decided paper still reads "submitted" to everyone but the chairs.
        var status = decisionVisible || rawStatus is not ("accepted" or "rejected") ? rawStatus : "submitted";
        var showAuthors = isChair || isAuthor || isPublic || paper.Str("review_mode") == "single_blind";

        var conference = await db.One("""
            SELECT c.conf_id, c.name, c.acronym, c.year, c.phase, c.review_mode, c.review_deadline,
                   c.rebuttal_start, c.rebuttal_end, c.decision_date, c.camera_ready_deadline
            FROM conference c WHERE c.conf_id = @conf_id
            """, new { conf_id = confId });

        var authors = showAuthors
            ? await db.Query("""
                SELECT w.author_id, w.author_order, CONCAT(u.first_name, ' ', u.last_name) AS name, u.affiliation,
                       w.is_corresponding
                FROM writes w JOIN users u ON u.user_id = w.author_id
                WHERE w.paper_id = @paper_id ORDER BY w.author_order
                """, new { paper_id = paperId })
            : null;
        var versions = await db.Query("""
            SELECT version_no, version_type, uploaded_at FROM paper_version WHERE paper_id = @paper_id ORDER BY version_no DESC
            """, new { paper_id = paperId });
        var keywords = (await db.Query("SELECT keyword FROM paper_keyword WHERE paper_id = @paper_id ORDER BY keyword",
            new { paper_id = paperId })).Select(r => r.Str("keyword")).ToList();
        var areas = (await db.Query("""
            SELECT ra.name FROM tagged_with tw JOIN research_area ra ON ra.area_id = tw.area_id
            WHERE tw.paper_id = @paper_id ORDER BY tw.is_primary DESC, ra.name
            """, new { paper_id = paperId })).Select(r => r.Str("name")).ToList();
        var session = decisionVisible && rawStatus == "accepted"
            ? await db.One("""
                SELECT s.session_id, s.title, s.session_date, s.start_time, s.end_time, s.building_code, s.room_no, p.slot_order
                FROM paper p JOIN session s ON s.session_id = p.session_id WHERE p.paper_id = @paper_id
                """, new { paper_id = paperId })
            : null;

        // Reviews ------------------------------------------------------------------------------
        var allReviews = await db.Query("""
            SELECT r.review_id, r.reviewer_id, a.anon_label, CONCAT(u.first_name, ' ', u.last_name) AS reviewer_name,
                   r.summary, r.strengths, r.weaknesses, r.questions, r.overall_rating, r.confidence,
                   r.confidential_comments, r.status, r.submitted_at, r.updated_at, a.due_date,
                   r.submitted_at <= a.due_date AS on_time
            FROM review r
            JOIN assigns a ON a.reviewer_id = r.reviewer_id AND a.paper_id = r.paper_id
            JOIN users u   ON u.user_id = r.reviewer_id
            WHERE r.paper_id = @paper_id
            ORDER BY a.anon_label
            """, new { paper_id = paperId });
        var mySubmitted = allReviews.Any(r => r.Int("reviewer_id") == uid && r.Str("status") == "submitted");
        // F2: what the authors may read comes from the view author_visible_review
        var authorVisible = isAuthor
            ? (await db.Query("SELECT review_id FROM author_visible_review WHERE paper_id = @paper_id", new { paper_id = paperId }))
                .Select(r => r.Int("review_id")).ToHashSet()
            : [];
        var visible = allReviews.Where(r =>
        {
            var mine = r.Int("reviewer_id") == uid;
            var submitted = r.Str("status") == "submitted";
            return (staff && submitted) || mine || (isReviewer && mySubmitted && submitted) || authorVisible.Contains(r.Int("review_id"));
        }).ToList();
        var visibleIds = visible.Select(r => r.Int("review_id")).ToList();

        var scores = visibleIds.Count == 0 ? [] : await db.Query("""
            SELECT s.review_id, rc.criterion_no, rc.name AS criterion, s.score, rc.min_score, rc.max_score
            FROM scores s JOIN review_criterion rc ON rc.conf_id = s.conf_id AND rc.criterion_no = s.criterion_no
            WHERE s.review_id IN (@ids) ORDER BY rc.criterion_no
            """, new { ids = visibleIds });
        var ratings = staff && visibleIds.Count > 0
            ? await db.Query("""
                SELECT rt.review_id, rt.rating, rt.comment, rt.rated_at, CONCAT(u.first_name, ' ', u.last_name) AS area_chair
                FROM rates rt JOIN users u ON u.user_id = rt.area_chair_id WHERE rt.review_id IN (@ids)
                """, new { ids = visibleIds })
            : [];
        var reviews = visible.Select(r =>
        {
            var mine = r.Int("reviewer_id") == uid;
            var d = new Dictionary<string, object?>
            {
                ["review_id"] = r["review_id"], ["anon_label"] = r["anon_label"], ["is_mine"] = mine,
                ["summary"] = r["summary"], ["strengths"] = r["strengths"], ["weaknesses"] = r["weaknesses"],
                ["questions"] = r["questions"], ["overall_rating"] = r["overall_rating"], ["confidence"] = r["confidence"],
                ["status"] = r["status"], ["submitted_at"] = r["submitted_at"], ["updated_at"] = r["updated_at"],
                ["scores"] = scores.Where(s => s.Int("review_id") == r.Int("review_id")).ToList(),
            };
            if (staff)
            {
                d["reviewer_id"] = r["reviewer_id"];
                d["reviewer_name"] = r["reviewer_name"];
                d["on_time"] = r["on_time"];
                d["quality"] = ratings.FirstOrDefault(x => x.Int("review_id") == r.Int("review_id"));
            }
            if (staff || mine)
            {
                d["confidential_comments"] = r["confidential_comments"];
                d["due_date"] = r["due_date"];
            }
            return d;
        }).ToList();

        // Rebuttals: to the reviews the viewer can read (the authors, the chairs, the area chair, the reviewers)
        var rebuttals = visibleIds.Count == 0 ? [] : await db.Query("""
            SELECT rb.review_id, rb.rebuttal_no, rb.content, rb.posted_at
            FROM rebuttal rb WHERE rb.review_id IN (@ids) ORDER BY rb.review_id, rb.rebuttal_no
            """, new { ids = visibleIds });

        // Official comments (the discussion): chairs, area chair and reviewers; never the authors
        List<Row> comments = [];
        if (staff || isReviewer)
        {
            comments = await db.Query("""
                SELECT d.post_no, d.parent_post_no, d.content, d.visibility, d.posted_at, d.posted_by = @uid AS is_mine,
                       CASE
                         WHEN EXISTS (SELECT 1 FROM chairs ch WHERE ch.chair_id = d.posted_by AND ch.conf_id = p.conf_id) THEN 'Program Chairs'
                         WHEN EXISTS (SELECT 1 FROM oversees o WHERE o.paper_id = d.paper_id AND o.area_chair_id = d.posted_by) THEN 'Area Chair'
                         ELSE CONCAT('Reviewer ', (SELECT a.anon_label FROM assigns a WHERE a.paper_id = d.paper_id AND a.reviewer_id = d.posted_by))
                       END AS signature,
                       CASE WHEN @staff THEN CONCAT(u.first_name, ' ', u.last_name) END AS author_name
                FROM discussion_post d
                JOIN paper p ON p.paper_id = d.paper_id
                JOIN users u ON u.user_id = d.posted_by
                WHERE d.paper_id = @paper_id
                  AND (d.visibility = 'reviewers' OR @staff)
                ORDER BY d.post_no
                """, new { paper_id = paperId, uid, staff });
        }

        // Meta-review: the chairs and the area chair; the authors once the decisions are released (FR7),
        // without the area chair's name
        var meta = staff || (isAuthor && released)
            ? await db.One("""
                SELECT mr.recommendation, mr.justification, mr.submitted_at,
                       CASE WHEN @staff THEN CONCAT(u.first_name, ' ', u.last_name) END AS area_chair
                FROM meta_review mr JOIN oversees o ON o.paper_id = mr.paper_id JOIN users u ON u.user_id = o.area_chair_id
                WHERE mr.paper_id = @paper_id
                """, new { paper_id = paperId, staff })
            : null;

        object? decision = null;
        if (decisionVisible && paper["decision"] is not null)
            decision = new { decision = paper["decision"], presentation_type = paper["presentation_type"], decided_at = paper["decided_at"] };

        // What this viewer can add ---------------------------------------------------------------
        object? myReview = null;
        if (isReviewer)
        {
            var mine = allReviews.FirstOrDefault(r => r.Int("reviewer_id") == uid);
            var assignment = await db.One("SELECT anon_label, due_date FROM assigns WHERE paper_id = @paper_id AND reviewer_id = @uid",
                new { paper_id = paperId, uid });
            var criteria = await db.Query("""
                SELECT rc.criterion_no, rc.name, rc.description, rc.min_score, rc.max_score, s.score
                FROM review_criterion rc
                LEFT JOIN review r ON r.paper_id = @paper_id AND r.reviewer_id = @uid
                LEFT JOIN scores s ON s.review_id = r.review_id AND s.conf_id = rc.conf_id AND s.criterion_no = rc.criterion_no
                WHERE rc.conf_id = @conf_id ORDER BY rc.criterion_no
                """, new { paper_id = paperId, uid, conf_id = confId });
            var open = await ReviewEndpoints.ReviewIsOpen(db, uid, paperId);
            var submitted = mine?.Str("status") == "submitted";
            myReview = new
            {
                anon_label = assignment?["anon_label"],
                due_date = assignment?["due_date"],
                review = mine,
                criteria,
                can_edit = submitted ? Phases.Between(phase, "reviewing", "discussion") : open,
            };
        }

        var canEditPaper = isAuthor && await db.Exists("""
            SELECT 1 FROM paper p
            JOIN track t ON t.conf_id = p.conf_id AND t.track_no = p.track_no
            JOIN conference c ON c.conf_id = p.conf_id
            WHERE p.paper_id = @paper_id AND p.status = 'submitted' AND c.phase = 'submission'
              AND COALESCE(t.submission_deadline, c.submission_deadline) > NOW()
            """, new { paper_id = paperId });

        object? chairInfo = null;
        if (staff)
        {
            chairInfo = new
            {
                avg_score = paper["avg_score"],
                raw_status = rawStatus,
                area_chair = await db.Scalar("""
                    SELECT CONCAT(u.first_name, ' ', u.last_name) FROM oversees o JOIN users u ON u.user_id = o.area_chair_id
                    WHERE o.paper_id = @paper_id
                    """, new { paper_id = paperId }),
                assigned = await db.Query("""
                    SELECT a.anon_label, CONCAT(u.first_name, ' ', u.last_name) AS name, COALESCE(r.status, 'not started') AS review_status
                    FROM assigns a JOIN users u ON u.user_id = a.reviewer_id
                    LEFT JOIN review r ON r.reviewer_id = a.reviewer_id AND r.paper_id = a.paper_id
                    WHERE a.paper_id = @paper_id ORDER BY a.anon_label
                    """, new { paper_id = paperId }),
                conflicts = await db.Query("""
                    SELECT CONCAT(u.first_name, ' ', u.last_name) AS reviewer, cw.reason, cw.source
                    FROM conflicts_with cw JOIN users u ON u.user_id = cw.reviewer_id
                    WHERE cw.paper_id = @paper_id ORDER BY u.last_name
                    """, new { paper_id = paperId }),
                min_reviewers = paper["min_reviewers_per_paper"],
            };
        }

        return new
        {
            paper = new
            {
                paper_id = paperId,
                title = paper["title"],
                @abstract = paper["abstract"],
                track = paper["track"],
                status,
                missed_camera_ready = rawStatus == "removed" && paper.StrOrNull("decision") == "accept",
                presentation_type = decisionVisible ? paper["presentation_type"] : null,
                submitted_at = paper["submitted_at"],
                last_modified = versions.Count > 0 ? versions[0]["uploaded_at"] : paper["submitted_at"],
                keywords,
                areas,
                authors,
                versions,
                session,
            },
            conference,
            viewer = new
            {
                is_chair = isChair, is_area_chair = isAc, is_author = isAuthor, is_reviewer = isReviewer, is_bidder = isBidder,
                can_read_file = await CanReadFile(db, access, uid, paper),
            },
            reviews,
            rebuttals,
            comments,
            meta_review = meta,
            decision,
            chair = chairInfo,
            my_review = myReview,
            can = new
            {
                comment = (staff || isReviewer) && Phases.Between(phase, "reviewing", "decision"),
                comment_chairs_only = staff,
                rebut = isAuthor && phase == "rebuttal",
                meta_review = isAc && Phases.Between(phase, "reviewing", "decision"),
                rate = isAc,
                decide = isChair && phase == "decision" && rawStatus is "submitted" or "accepted" or "rejected",
                assign = isChair && rawStatus == "submitted" && Phases.Between(phase, "bidding", "decision"),
                desk_reject = isChair && rawStatus == "submitted" && paper["decision"] is null,
                edit_paper = canEditPaper,
                withdraw = isAuthor && rawStatus == "submitted" && !Phases.AtLeast(phase, "decision"),
                camera_ready = isAuthor && released && rawStatus == "accepted" && phase == "camera_ready"
                               && DateTime.Now <= Convert.ToDateTime(conference!["camera_ready_deadline"]),
            },
        };
    }

    // The venue page's tabs: accepted papers once the decisions are released
    private static async Task<object> Accepted(int confId, Db db, Access access)
    {
        var conf = await access.Conference(confId);
        if (!Phases.DecisionsReleased(conf.Str("phase"))) return Array.Empty<object>();
        return await db.Query("""
            SELECT p.paper_id, p.title, p.abstract, p.presentation_type, p.submitted_at, t.name AS track,
                   (SELECT GROUP_CONCAT(CONCAT(u.first_name, ' ', u.last_name) ORDER BY w.author_order SEPARATOR ', ')
                      FROM writes w JOIN users u ON u.user_id = w.author_id WHERE w.paper_id = p.paper_id) AS authors,
                   (SELECT GROUP_CONCAT(w.author_id ORDER BY w.author_order SEPARATOR ',')
                      FROM writes w WHERE w.paper_id = p.paper_id) AS author_ids,
                   (SELECT GROUP_CONCAT(k.keyword ORDER BY k.keyword SEPARATOR ', ') FROM paper_keyword k WHERE k.paper_id = p.paper_id) AS keywords,
                   (SELECT MAX(v.uploaded_at) FROM paper_version v WHERE v.paper_id = p.paper_id) AS last_modified,
                   (SELECT MAX(v.version_no) FROM paper_version v WHERE v.paper_id = p.paper_id) AS latest_version
            FROM paper p JOIN track t ON t.conf_id = p.conf_id AND t.track_no = p.track_no
            WHERE p.conf_id = @conf_id AND p.status = 'accepted'
            ORDER BY FIELD(p.presentation_type, 'oral', 'spotlight', 'poster'), p.title
            """, new { conf_id = confId });
    }

    // Tasks: everything that waits for the user, grouped by venue on the page
    private static async Task<object> Tasks(ClaimsPrincipal user, Db db)
    {
        var uid = user.Uid();
        var p = new { uid };
        var invitations = await db.Query("""
            SELECT i.conf_id, c.acronym, c.year, c.name AS conference, i.track_no, t.name AS track, i.role, i.max_load,
                   i.status, i.sent_at, i.responded_at
            FROM invites i JOIN conference c ON c.conf_id = i.conf_id JOIN track t ON t.conf_id = i.conf_id AND t.track_no = i.track_no
            WHERE i.researcher_id = @uid ORDER BY i.sent_at DESC
            """, p);
        var bids = await db.Query("""
            SELECT c.conf_id, c.acronym, c.year, c.name AS conference, c.review_deadline,
                   (SELECT COUNT(*) FROM bids b JOIN paper pp ON pp.paper_id = b.paper_id WHERE b.reviewer_id = @uid AND pp.conf_id = c.conf_id) AS bids,
                   (SELECT COUNT(*) FROM paper pp JOIN reviews_for rf2 ON rf2.conf_id = pp.conf_id AND rf2.track_no = pp.track_no
                     WHERE rf2.reviewer_id = @uid AND pp.conf_id = c.conf_id AND pp.status = 'submitted') AS papers
            FROM conference c
            WHERE c.phase = 'bidding' AND EXISTS (SELECT 1 FROM reviews_for rf WHERE rf.reviewer_id = @uid AND rf.conf_id = c.conf_id)
            """, p);
        var reviews = await db.Query("""
            SELECT c.conf_id, c.acronym, c.year, c.name AS conference, c.phase, pp.paper_id, pp.title, a.anon_label, a.due_date,
                   COALESCE(r.status, 'not started') AS review_status, r.submitted_at
            FROM assigns a JOIN paper pp ON pp.paper_id = a.paper_id JOIN conference c ON c.conf_id = pp.conf_id
            LEFT JOIN review r ON r.reviewer_id = a.reviewer_id AND r.paper_id = a.paper_id
            WHERE a.reviewer_id = @uid AND c.phase IN ('reviewing', 'rebuttal', 'discussion', 'decision')
            ORDER BY a.due_date, pp.paper_id
            """, p);
        var rebuttals = await db.Query("""
            SELECT c.conf_id, c.acronym, c.year, c.name AS conference, pp.paper_id, pp.title, c.rebuttal_end AS due_date,
                   (SELECT COUNT(*) FROM author_visible_review v WHERE v.paper_id = pp.paper_id) AS reviews,
                   (SELECT COUNT(*) FROM rebuttal rb JOIN review r ON r.review_id = rb.review_id WHERE r.paper_id = pp.paper_id) AS rebuttals
            FROM writes w JOIN paper pp ON pp.paper_id = w.paper_id JOIN conference c ON c.conf_id = pp.conf_id
            WHERE w.author_id = @uid AND c.phase = 'rebuttal' AND pp.status = 'submitted'
            """, p);
        var metaReviews = await db.Query("""
            SELECT c.conf_id, c.acronym, c.year, c.name AS conference, pp.paper_id, pp.title, c.decision_date AS due_date,
                   mr.submitted_at,
                   (SELECT COUNT(*) FROM review r WHERE r.paper_id = pp.paper_id AND r.status = 'submitted') AS reviews_submitted,
                   (SELECT COUNT(*) FROM review r JOIN rates rt ON rt.review_id = r.review_id WHERE r.paper_id = pp.paper_id) AS reviews_rated
            FROM oversees o JOIN paper pp ON pp.paper_id = o.paper_id JOIN conference c ON c.conf_id = pp.conf_id
            LEFT JOIN meta_review mr ON mr.paper_id = pp.paper_id
            WHERE o.area_chair_id = @uid AND c.phase IN ('reviewing', 'rebuttal', 'discussion', 'decision') AND pp.status = 'submitted'
            ORDER BY pp.paper_id
            """, p);
        var decisions = await db.Query("""
            SELECT c.conf_id, c.acronym, c.year, c.name AS conference, c.decision_date AS due_date,
                   (SELECT COUNT(*) FROM paper pp WHERE pp.conf_id = c.conf_id AND pp.status = 'submitted') AS undecided,
                   (SELECT COUNT(*) FROM paper pp WHERE pp.conf_id = c.conf_id AND pp.status IN ('submitted', 'accepted', 'rejected')) AS papers
            FROM chairs ch JOIN conference c ON c.conf_id = ch.conf_id
            WHERE ch.chair_id = @uid AND c.phase = 'decision'
            """, p);
        var cameraReady = await db.Query("""
            SELECT c.conf_id, c.acronym, c.year, c.name AS conference, pp.paper_id, pp.title, c.camera_ready_deadline AS due_date,
                   (SELECT MAX(v.uploaded_at) FROM paper_version v WHERE v.paper_id = pp.paper_id AND v.version_type = 'camera_ready') AS submitted_at
            FROM writes w JOIN paper pp ON pp.paper_id = w.paper_id JOIN conference c ON c.conf_id = pp.conf_id
            WHERE w.author_id = @uid AND c.phase = 'camera_ready' AND pp.status = 'accepted'
            """, p);
        return new { invitations, bids, reviews, rebuttals, meta_reviews = metaReviews, decisions, camera_ready = cameraReady };
    }

    // Area Chair Console: the papers I oversee in one venue, with each reviewer's progress
    private static async Task<object> AreaChairConsole(int confId, ClaimsPrincipal user, Db db, Access access)
    {
        var uid = user.Uid();
        var conf = await access.Conference(confId);
        if (!await db.Exists("SELECT 1 FROM ac_for WHERE area_chair_id = @uid AND conf_id = @conf_id", new { uid, conf_id = confId }))
            throw ApiError.Forbidden("You are not an area chair of this venue.");
        var papers = await db.Query("""
            SELECT pp.paper_id, pp.title, t.name AS track, pp.status, pp.avg_score, mr.recommendation, mr.submitted_at AS meta_submitted_at,
                   (SELECT COUNT(*) FROM assigns a WHERE a.paper_id = pp.paper_id) AS assigned
            FROM oversees o JOIN paper pp ON pp.paper_id = o.paper_id
            JOIN track t ON t.conf_id = pp.conf_id AND t.track_no = pp.track_no
            LEFT JOIN meta_review mr ON mr.paper_id = pp.paper_id
            WHERE o.area_chair_id = @uid AND pp.conf_id = @conf_id
            ORDER BY pp.paper_id
            """, new { uid, conf_id = confId });
        var reviewers = await db.Query("""
            SELECT a.paper_id, a.anon_label, CONCAT(u.first_name, ' ', u.last_name) AS name, a.due_date,
                   COALESCE(r.status, 'not started') AS review_status, r.overall_rating, r.confidence, r.review_id, rt.rating AS quality
            FROM oversees o JOIN assigns a ON a.paper_id = o.paper_id JOIN users u ON u.user_id = a.reviewer_id
            LEFT JOIN review r ON r.reviewer_id = a.reviewer_id AND r.paper_id = a.paper_id
            LEFT JOIN rates rt ON rt.review_id = r.review_id
            JOIN paper pp ON pp.paper_id = a.paper_id
            WHERE o.area_chair_id = @uid AND pp.conf_id = @conf_id
            ORDER BY a.paper_id, a.anon_label
            """, new { uid, conf_id = confId });
        return new
        {
            conference = new { conf_id = confId, acronym = conf.Str("acronym"), year = conf.Int("year"), name = conf.Str("name"), phase = conf.Str("phase") },
            papers = papers.Select(pp => new Dictionary<string, object?>(pp)
            {
                ["reviewers"] = reviewers.Where(r => r.Int("paper_id") == pp.Int("paper_id")).ToList(),
            }),
        };
    }

    // Search: venues, people, and papers that anyone may read (accepted, decisions released) or that I wrote
    private static async Task<object> Search(string? term, ClaimsPrincipal user, Db db)
    {
        var q = (term ?? "").Trim();
        if (q.Length < 2) return new { venues = Array.Empty<object>(), papers = Array.Empty<object>(), people = Array.Empty<object>() };
        var p = new { q, uid = user.Uid() };
        return new
        {
            venues = await db.Query("""
                SELECT conf_id, acronym, year, name, location, phase, start_date, end_date FROM conference
                WHERE approval_decision = 'approved'
                  AND (name LIKE CONCAT('%', @q, '%') OR CONCAT(acronym, ' ', year) LIKE CONCAT('%', @q, '%') OR location LIKE CONCAT('%', @q, '%'))
                ORDER BY year DESC LIMIT 20
                """, p),
            papers = await db.Query("""
                SELECT pp.paper_id, pp.title, c.conf_id, c.acronym, c.year,
                       CASE WHEN pp.status = 'accepted' AND c.phase IN ('camera_ready', 'program', 'completed')
                            THEN pp.presentation_type END AS presentation_type,
                       (SELECT GROUP_CONCAT(k.keyword SEPARATOR ', ') FROM paper_keyword k WHERE k.paper_id = pp.paper_id) AS keywords,
                       (SELECT GROUP_CONCAT(CONCAT(u.first_name, ' ', u.last_name) ORDER BY w.author_order SEPARATOR ', ')
                          FROM writes w JOIN users u ON u.user_id = w.author_id WHERE w.paper_id = pp.paper_id) AS authors
                FROM paper pp JOIN conference c ON c.conf_id = pp.conf_id
                WHERE ((pp.status = 'accepted' AND c.phase IN ('camera_ready', 'program', 'completed'))
                       OR EXISTS (SELECT 1 FROM writes w WHERE w.paper_id = pp.paper_id AND w.author_id = @uid))
                  AND (pp.title LIKE CONCAT('%', @q, '%') OR pp.abstract LIKE CONCAT('%', @q, '%')
                       OR EXISTS (SELECT 1 FROM paper_keyword k WHERE k.paper_id = pp.paper_id AND k.keyword LIKE CONCAT('%', @q, '%'))
                       OR EXISTS (SELECT 1 FROM writes w JOIN users u ON u.user_id = w.author_id
                                   WHERE w.paper_id = pp.paper_id AND CONCAT(u.first_name, ' ', u.last_name) LIKE CONCAT('%', @q, '%')))
                ORDER BY c.year DESC, pp.title LIMIT 50
                """, p),
            people = await db.Query("""
                SELECT u.user_id, u.first_name, u.last_name, u.affiliation FROM users u JOIN researcher r ON r.user_id = u.user_id
                WHERE u.account_status = 'active'
                  AND (CONCAT(u.first_name, ' ', u.last_name) LIKE CONCAT('%', @q, '%') OR u.affiliation LIKE CONCAT('%', @q, '%'))
                ORDER BY u.last_name LIMIT 20
                """, p),
        };
    }
}
