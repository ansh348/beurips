using System.Security.Claims;
using System.Text.Json;
using BeurIPS.Api.Infrastructure;

namespace BeurIPS.Api.Endpoints;

/// <summary>Design Report 3.2.2 (submit and manage papers) and 3.2.6 (paper status and
/// anonymous reviews), plus rebuttals and camera-ready versions.</summary>
public static class PaperEndpoints
{
    public static void Map(RouteGroupBuilder api)
    {
        // B1  Submission form: add a co-author by e-mail (only registered researchers are found)
        api.MapGet("/researchers/lookup", async (string email, Db db) =>
            await db.One("""
                SELECT u.user_id, u.first_name, u.last_name, u.affiliation
                FROM users u
                JOIN researcher r ON r.user_id = u.user_id
                WHERE u.email = @email
                  AND u.account_status = 'active'
                """, new { email = email.Trim() })
            ?? throw ApiError.NotFound("No registered researcher has this e-mail address. Every author must have a BeurIPS account."));

        // Submit a paper: checks B2-B4, then B5-B9 in one transaction.
        api.MapPost("/conferences/{confId:int}/papers", async (int confId, HttpRequest req, ClaimsPrincipal user, Db db, Storage storage) =>
        {
            user.RequireResearcher();
            var uid = user.Uid();
            var form = await req.ReadFormAsync();
            var file = form.Files["file"] ?? throw ApiError.BadRequest("Please attach the paper as a PDF.");
            var title = (form["title"].ToString()).Trim();
            var abstractText = (form["abstract"].ToString()).Trim();
            if (title.Length == 0) throw ApiError.BadRequest("Please fill in the title.");
            if (abstractText.Length == 0) throw ApiError.BadRequest("Please fill in the abstract.");
            if (!int.TryParse(form["track_no"], out var trackNo)) throw ApiError.BadRequest("Please choose a track.");
            var authorIds = JsonSerializer.Deserialize<List<int>>(form["author_ids"].ToString() is { Length: > 0 } a ? a : "[]")!;
            var keywords = JsonSerializer.Deserialize<List<string>>(form["keywords"].ToString() is { Length: > 0 } k ? k : "[]")!
                .Select(x => x.Trim().ToLowerInvariant()).Where(x => x.Length > 0).Distinct().ToList();
            var areaIds = JsonSerializer.Deserialize<List<int>>(form["area_ids"].ToString() is { Length: > 0 } ar ? ar : "[]")!.Distinct().ToList();
            var correspondingId = int.TryParse(form["corresponding_id"], out var c) ? c : uid;

            if (!authorIds.Contains(uid)) authorIds.Insert(0, uid);
            if (authorIds.Distinct().Count() != authorIds.Count) throw ApiError.BadRequest("An author is listed twice.");
            if (!authorIds.Contains(correspondingId)) throw ApiError.BadRequest("The corresponding author must be one of the authors.");
            if (areaIds.Count == 0) throw ApiError.BadRequest("Choose at least one research area.");
            if (keywords.Count == 0) throw ApiError.BadRequest("Add at least one keyword.");
            if (keywords.Any(x => x.Length > 60)) throw ApiError.BadRequest("A keyword can be at most 60 characters long.");

            // B2  CHECK 1: the track's submission deadline has not passed (no row = closed)
            if (!await db.Exists("""
                    SELECT 1 AS is_open
                    FROM track t
                    JOIN conference c ON c.conf_id = t.conf_id
                    WHERE t.conf_id = @conf_id
                      AND t.track_no = @track_no
                      AND c.phase = 'submission'
                      AND COALESCE(t.submission_deadline, c.submission_deadline) > NOW()
                    """, new { conf_id = confId, track_no = trackNo }))
                throw ApiError.BadRequest("Submissions to this track are closed.");

            // B3  CHECK 2: every listed author is a registered researcher
            var registered = Convert.ToInt32(await db.Scalar("""
                SELECT COUNT(*) AS registered_authors
                FROM researcher r
                JOIN users u ON u.user_id = r.user_id
                WHERE r.user_id IN (@author_ids)
                  AND u.account_status = 'active'
                """, new { author_ids = authorIds }));
            if (registered != authorIds.Count)
                throw ApiError.BadRequest("Every author must be a registered researcher with an active account.");

            // B4  CHECK 3: authors who already reached the conference's submission limit (must return no rows)
            var overLimit = await db.Query("""
                SELECT u.user_id, u.first_name, u.last_name,
                       COUNT(*) AS submissions, c.max_submissions_per_author
                FROM users u
                JOIN writes w     ON w.author_id = u.user_id
                JOIN paper p      ON p.paper_id = w.paper_id AND p.status <> 'withdrawn'
                JOIN conference c ON c.conf_id = p.conf_id
                WHERE c.conf_id = @conf_id
                  AND u.user_id IN (@author_ids)
                GROUP BY u.user_id, c.max_submissions_per_author
                HAVING COUNT(*) >= c.max_submissions_per_author
                """, new { conf_id = confId, author_ids = authorIds });
            if (overLimit.Count > 0)
                throw ApiError.BadRequest(
                    $"Submission limit reached ({overLimit[0].Int("max_submissions_per_author")} per author) for: " +
                    string.Join(", ", overLimit.Select(r => $"{r.Str("first_name")} {r.Str("last_name")}")) + ".");

            // Saving the submission: B5 to B9 run in ONE transaction after the checks pass.
            await using var s = await db.Begin();
            // B5  the paper
            var paperId = (int)await s.Insert("""
                INSERT INTO paper (conf_id, track_no, title, abstract)
                VALUES (@conf_id, @track_no, @title, @abstract)
                """, new { conf_id = confId, track_no = trackNo, title, @abstract = abstractText });
            // B6  each author in order (gives them the Author role the first time)
            for (var i = 0; i < authorIds.Count; i++)
            {
                await s.Exec("INSERT INTO author (user_id) VALUES (@author_id) ON DUPLICATE KEY UPDATE user_id = user_id",
                    new { author_id = authorIds[i] });
                await s.Exec("""
                    INSERT INTO writes (author_id, paper_id, author_order, is_corresponding)
                    VALUES (@author_id, @paper_id, @author_order, @is_corresponding)
                    """, new { author_id = authorIds[i], paper_id = paperId, author_order = i + 1,
                               is_corresponding = authorIds[i] == correspondingId });
            }
            // B7  each keyword
            foreach (var keyword in keywords)
                await s.Exec("INSERT INTO paper_keyword (paper_id, keyword) VALUES (@paper_id, @keyword)", new { paper_id = paperId, keyword });
            // B8  each research area (the first one is the primary area)
            for (var i = 0; i < areaIds.Count; i++)
                await s.Exec("INSERT INTO tagged_with (paper_id, area_id, is_primary) VALUES (@paper_id, @area_id, @is_primary)",
                    new { paper_id = paperId, area_id = areaIds[i], is_primary = i == 0 });
            // B9  the PDF as version 1
            var path = await storage.SavePdf(paperId, 1, file);
            try
            {
                await s.Exec("""
                    INSERT INTO paper_version (paper_id, version_no, file_path, version_type)
                    VALUES (@paper_id, 1, @file_path, 'submission')
                    """, new { paper_id = paperId, file_path = path });
                await s.Commit();
            }
            catch
            {
                storage.Delete(path);
                throw;
            }
            return new { paper_id = paperId };
        });

        // B10  My Papers page (the status hides decisions that are not released yet, as in F1)
        api.MapGet("/papers/mine", (ClaimsPrincipal user, Db db) => db.Query("""
            SELECT p.paper_id, p.title, c.conf_id, c.acronym, c.year, t.name AS track, c.phase,
                   CASE WHEN p.status IN ('accepted', 'rejected')
                         AND c.phase NOT IN ('camera_ready', 'program', 'completed')
                        THEN 'under review'
                        ELSE p.status
                   END AS status,
                   COALESCE(t.submission_deadline, c.submission_deadline) AS deadline,
                   (SELECT MAX(v.version_no) FROM paper_version v WHERE v.paper_id = p.paper_id) AS latest_version,
                   (SELECT COUNT(*) FROM author_visible_review v WHERE v.paper_id = p.paper_id) AS reviews_available
            FROM writes w
            JOIN paper p      ON p.paper_id = w.paper_id
            JOIN track t      ON t.conf_id = p.conf_id AND t.track_no = p.track_no
            JOIN conference c ON c.conf_id = p.conf_id
            WHERE w.author_id = @user_id
            ORDER BY p.submitted_at DESC
            """, new { user_id = user.Uid() }));

        // The author's paper page: F1, B11, versions, B12 and the anonymous reviews (F2, F3)
        api.MapGet("/papers/{paperId:int}", async (int paperId, ClaimsPrincipal user, Db db, Access access) =>
        {
            var uid = user.Uid();
            // F1  Paper status. The decision stays hidden until the chairs release it (camera-ready phase).
            var status = await db.One("""
                SELECT p.paper_id, p.title, p.abstract, c.conf_id, c.acronym, c.year, c.name AS conference, c.phase,
                       t.track_no, t.name AS track, p.submitted_at,
                       CASE WHEN p.status IN ('accepted', 'rejected')
                             AND c.phase NOT IN ('camera_ready', 'program', 'completed')
                            THEN 'under review'
                            ELSE p.status
                       END AS status,
                       (SELECT COUNT(*) FROM author_visible_review v WHERE v.paper_id = p.paper_id) AS reviews_available,
                       COALESCE(t.submission_deadline, c.submission_deadline) AS deadline,
                       c.rebuttal_start, c.rebuttal_end, c.camera_ready_deadline
                FROM paper p
                JOIN track t      ON t.conf_id = p.conf_id AND t.track_no = p.track_no
                JOIN conference c ON c.conf_id = p.conf_id
                JOIN writes w     ON w.paper_id = p.paper_id AND w.author_id = @user_id
                WHERE p.paper_id = @paper_id
                """, new { user_id = uid, paper_id = paperId })
                ?? throw ApiError.Forbidden("Only the authors of a paper can open its page.");

            var phase = status.Str("phase");
            var released = Phases.DecisionsReleased(phase);
            object? decision = null;
            if (released)
            {
                decision = await db.One("""
                    SELECT p.decision, p.presentation_type, p.decided_at, s.title AS session_title, s.session_date,
                           s.start_time, s.end_time, s.building_code, s.room_no, p.slot_order
                    FROM paper p LEFT JOIN session s ON s.session_id = p.session_id
                    WHERE p.paper_id = @paper_id
                    """, new { paper_id = paperId });
            }

            // B11  Paper page: authors in order and all uploaded versions
            var authors = await db.Query("""
                SELECT w.author_id, w.author_order, u.first_name, u.last_name, u.affiliation, u.email, w.is_corresponding
                FROM writes w
                JOIN users u ON u.user_id = w.author_id
                WHERE w.paper_id = @paper_id
                ORDER BY w.author_order
                """, new { paper_id = paperId });
            var versions = await db.Query("""
                SELECT version_no, version_type, file_path, uploaded_at
                FROM paper_version
                WHERE paper_id = @paper_id
                ORDER BY version_no DESC
                """, new { paper_id = paperId });
            var keywords = (await db.Query("SELECT keyword FROM paper_keyword WHERE paper_id = @paper_id ORDER BY keyword",
                new { paper_id = paperId })).Select(r => r.Str("keyword"));
            var areas = await db.Query("""
                SELECT tw.area_id, ra.name, tw.is_primary
                FROM tagged_with tw JOIN research_area ra ON ra.area_id = tw.area_id
                WHERE tw.paper_id = @paper_id ORDER BY tw.is_primary DESC, ra.name
                """, new { paper_id = paperId });

            // F2  The reviews, without reviewer names or confidential comments (view author_visible_review)
            var reviews = await db.Query("""
                SELECT v.review_id, CONCAT('Reviewer ', v.anon_label) AS reviewer,
                       v.summary, v.strengths, v.weaknesses, v.questions,
                       v.overall_rating, v.confidence, v.submitted_at
                FROM author_visible_review v
                WHERE v.paper_id = @paper_id
                  AND EXISTS (SELECT 1 FROM writes w WHERE w.paper_id = v.paper_id AND w.author_id = @user_id)
                ORDER BY v.anon_label
                """, new { user_id = uid, paper_id = paperId });
            // F3  Each reviewer's score for each criterion
            var scores = await db.Query("""
                SELECT v.review_id, CONCAT('Reviewer ', v.anon_label) AS reviewer, rc.name AS criterion, s.score, rc.max_score
                FROM author_visible_review v
                JOIN scores s            ON s.review_id = v.review_id
                JOIN review_criterion rc ON rc.conf_id = s.conf_id AND rc.criterion_no = s.criterion_no
                WHERE v.paper_id = @paper_id
                  AND EXISTS (SELECT 1 FROM writes w WHERE w.paper_id = v.paper_id AND w.author_id = @user_id)
                ORDER BY v.anon_label, rc.criterion_no
                """, new { user_id = uid, paper_id = paperId });
            var rebuttals = await db.Query("""
                SELECT rb.review_id, rb.rebuttal_no, rb.content, rb.posted_at, CONCAT(u.first_name, ' ', u.last_name) AS author
                FROM rebuttal rb
                JOIN author_visible_review v ON v.review_id = rb.review_id
                JOIN users u ON u.user_id = rb.author_id
                WHERE v.paper_id = @paper_id
                ORDER BY rb.review_id, rb.rebuttal_no
                """, new { paper_id = paperId });

            var reviewList = reviews.Select(r => new Dictionary<string, object?>(r)
            {
                ["scores"] = scores.Where(x => x.Int("review_id") == r.Int("review_id")).ToList(),
                ["rebuttals"] = rebuttals.Where(x => x.Int("review_id") == r.Int("review_id")).ToList(),
            }).ToList();

            var rawStatus = Convert.ToString(await db.Scalar("SELECT status FROM paper WHERE paper_id = @paper_id", new { paper_id = paperId }));
            return new
            {
                paper = status,
                decision,
                authors,
                versions,
                keywords,
                areas,
                reviews = reviewList,
                can_edit = await CanEdit(db, uid, paperId),
                can_withdraw = rawStatus == "submitted" && !Phases.AtLeast(phase, "decision"),
                can_rebut = phase == "rebuttal",
                can_upload_camera_ready = released && rawStatus == "accepted" && phase == "camera_ready"
                    && DateTime.Now <= Convert.ToDateTime(status["camera_ready_deadline"]),
            };
        });

        // B14  Edit the title and abstract (after B12), and the keywords
        api.MapPut("/papers/{paperId:int}", async (int paperId, JsonElement b, ClaimsPrincipal user, Db db) =>
        {
            await RequireEditable(db, user.Uid(), paperId);
            await using var s = await db.Begin();
            await s.Exec("""
                UPDATE paper
                SET title = @title, abstract = @abstract
                WHERE paper_id = @paper_id
                """, new { paper_id = paperId, title = b.ReqStr("title"), @abstract = b.ReqStr("abstract") });
            var keywords = b.Arr("keywords").Select(k => (k.GetString() ?? "").Trim().ToLowerInvariant()).Where(k => k.Length > 0).Distinct().ToList();
            if (keywords.Count > 0)
            {
                await s.Exec("DELETE FROM paper_keyword WHERE paper_id = @paper_id", new { paper_id = paperId });
                foreach (var keyword in keywords)
                    await s.Exec("INSERT INTO paper_keyword (paper_id, keyword) VALUES (@paper_id, @keyword)", new { paper_id = paperId, keyword });
            }
            await s.Commit();
            return new { ok = true };
        });

        // B13  Upload a new version (after B12), or the camera-ready version of an accepted paper
        api.MapPost("/papers/{paperId:int}/versions", async (int paperId, HttpRequest req, ClaimsPrincipal user, Db db, Access access, Storage storage) =>
        {
            var uid = user.Uid();
            var form = await req.ReadFormAsync();
            var file = form.Files["file"] ?? throw ApiError.BadRequest("Please attach a PDF.");
            var paper = await access.Paper(paperId);
            if (!await access.IsAuthor(uid, paperId)) throw ApiError.Forbidden("Only the paper's authors can upload versions.");

            string type;
            if (await CanEdit(db, uid, paperId)) type = "submission";
            else if (paper.Str("status") == "accepted" && paper.Str("phase") == "camera_ready"
                     && DateTime.Now <= Convert.ToDateTime(paper["camera_ready_deadline"])) type = "camera_ready";
            else throw ApiError.BadRequest("New versions can only be uploaded before the submission deadline, or as the camera-ready version of an accepted paper.");

            await using var s = await db.Begin();
            var next = Convert.ToInt32(await s.Scalar("SELECT COALESCE(MAX(version_no), 0) + 1 FROM paper_version WHERE paper_id = @paper_id",
                new { paper_id = paperId }));
            var path = await storage.SavePdf(paperId, next, file);
            try
            {
                await s.Exec("""
                    INSERT INTO paper_version (paper_id, version_no, file_path, version_type)
                    SELECT @paper_id, MAX(version_no) + 1, @file_path, @version_type
                    FROM paper_version
                    WHERE paper_id = @paper_id
                    """, new { paper_id = paperId, file_path = path, version_type = type });
                await s.Commit();
            }
            catch
            {
                storage.Delete(path);
                throw;
            }
            return new { version_no = next, version_type = type };
        });

        // Add a co-author after submission (B1 lookup, B4 limit, B6 save), while the paper can still change
        api.MapPost("/papers/{paperId:int}/authors", async (int paperId, JsonElement b, ClaimsPrincipal user, Db db, Access access) =>
        {
            await RequireEditable(db, user.Uid(), paperId);
            var paper = await access.Paper(paperId);
            var r = await db.One("""
                SELECT u.user_id, u.first_name, u.last_name
                FROM users u JOIN researcher r ON r.user_id = u.user_id
                WHERE u.email = @email AND u.account_status = 'active'
                """, new { email = b.ReqStr("email") })
                ?? throw ApiError.NotFound("No registered researcher has this e-mail address.");
            var count = Convert.ToInt32(await db.Scalar("""
                SELECT COUNT(*) FROM writes w JOIN paper p ON p.paper_id = w.paper_id AND p.status <> 'withdrawn'
                WHERE w.author_id = @id AND p.conf_id = @conf_id
                """, new { id = r.Int("user_id"), conf_id = paper.Int("conf_id") }));
            var limit = Convert.ToInt32(await db.Scalar("SELECT max_submissions_per_author FROM conference WHERE conf_id = @conf_id",
                new { conf_id = paper.Int("conf_id") }));
            if (count >= limit)
                throw ApiError.BadRequest($"{r.Str("first_name")} {r.Str("last_name")} already has {limit} submissions to this conference.");
            await using var s = await db.Begin();
            await s.Exec("INSERT INTO author (user_id) VALUES (@id) ON DUPLICATE KEY UPDATE user_id = user_id", new { id = r.Int("user_id") });
            await s.Exec("""
                INSERT INTO writes (author_id, paper_id, author_order, is_corresponding)
                SELECT @id, @paper_id, MAX(author_order) + 1, FALSE FROM writes WHERE paper_id = @paper_id
                """, new { id = r.Int("user_id"), paper_id = paperId });
            await s.Commit();
            return new { ok = true };
        });

        // B15  Remove a co-author (after B12)
        api.MapDelete("/papers/{paperId:int}/authors/{coauthorId:int}", async (int paperId, int coauthorId, ClaimsPrincipal user, Db db) =>
        {
            await RequireEditable(db, user.Uid(), paperId);
            var n = await db.Exec("""
                DELETE FROM writes
                WHERE paper_id = @paper_id
                  AND author_id = @coauthor_id
                  AND is_corresponding = FALSE
                """, new { paper_id = paperId, coauthor_id = coauthorId });
            if (n == 0) throw ApiError.BadRequest("The corresponding author cannot be removed.");
            return new { ok = true };
        });

        // B16  Withdraw the paper (any time before a decision is made)
        api.MapPost("/papers/{paperId:int}/withdraw", async (int paperId, ClaimsPrincipal user, Db db) =>
        {
            var n = await db.Exec("""
                UPDATE paper
                SET status = 'withdrawn'
                WHERE paper_id = @paper_id
                  AND status = 'submitted'
                  AND decision IS NULL
                  AND EXISTS (SELECT 1 FROM writes w WHERE w.paper_id = @paper_id AND w.author_id = @user_id)
                """, new { paper_id = paperId, user_id = user.Uid() });
            if (n == 0) throw ApiError.BadRequest("This paper can no longer be withdrawn.");
            return new { ok = true };
        });

        // An author answers a review during the rebuttal phase (Rebuttal, PostsRebuttal)
        api.MapPost("/reviews/{reviewId:int}/rebuttals", async (int reviewId, JsonElement b, ClaimsPrincipal user, Db db) =>
        {
            var uid = user.Uid();
            var row = await db.One("""
                SELECT v.paper_id, c.phase
                FROM author_visible_review v
                JOIN paper p      ON p.paper_id = v.paper_id
                JOIN conference c ON c.conf_id = p.conf_id
                JOIN writes w     ON w.paper_id = v.paper_id AND w.author_id = @uid
                WHERE v.review_id = @review_id
                """, new { uid, review_id = reviewId }) ?? throw ApiError.Forbidden("You can only answer reviews of your own papers.");
            if (row.Str("phase") != "rebuttal") throw ApiError.BadRequest("Rebuttals can only be posted during the rebuttal phase.");
            await db.Exec("""
                INSERT INTO rebuttal (review_id, rebuttal_no, author_id, content)
                SELECT @review_id, COALESCE(MAX(rebuttal_no), 0) + 1, @uid, @content
                FROM rebuttal
                WHERE review_id = @review_id
                """, new { review_id = reviewId, uid, content = b.ReqStr("content") });
            return new { ok = true };
        });

        // Download a version: authors, the chairs, the paper's area chair and its reviewers, reviewers of its
        // track while they bid, and everyone once it is accepted and the decisions are released.
        // The file name never carries the authors' names, so double-blind reviewers get an anonymous file.
        api.MapGet("/papers/{paperId:int}/versions/{versionNo:int}/file",
            async (int paperId, int versionNo, ClaimsPrincipal user, Db db, Access access, Storage storage) =>
            {
                var uid = user.Uid();
                var paper = await access.Paper(paperId);
                if (!await ForumEndpoints.CanReadFile(db, access, uid, paper)) throw ApiError.Forbidden("You cannot open this paper.");
                var v = await db.One("SELECT file_path, version_type FROM paper_version WHERE paper_id = @paper_id AND version_no = @v",
                    new { paper_id = paperId, v = versionNo }) ?? throw ApiError.NotFound("No such version.");
                var fileName = $"paper-{paperId}-v{versionNo}.pdf";
                var full = storage.Existing(v.Str("file_path"));
                if (full is not null) return Results.File(full, "application/pdf", fileName);
                var pdf = PlaceholderPdf.Create([
                    paper.Str("title"),
                    $"{paper.Str("acronym")} {paper.Int("year")} - {paper.Str("track")} track - paper #{paperId}",
                    $"Version {versionNo} ({v.Str("version_type").Replace('_', '-')})",
                    "",
                    "This is a placeholder for a PDF in the demonstration data.",
                ]);
                return Results.File(pdf, "application/pdf", fileName);
            });
    }

    // B12  CHECK: I am an author of this paper and it can still be changed (no row = locked)
    private static Task<bool> CanEdit(Db db, int uid, int paperId) => db.Exists("""
        SELECT 1 AS can_edit
        FROM paper p
        JOIN track t      ON t.conf_id = p.conf_id AND t.track_no = p.track_no
        JOIN conference c ON c.conf_id = p.conf_id
        JOIN writes w     ON w.paper_id = p.paper_id AND w.author_id = @user_id
        WHERE p.paper_id = @paper_id
          AND p.status = 'submitted'
          AND c.phase = 'submission'
          AND COALESCE(t.submission_deadline, c.submission_deadline) > NOW()
        """, new { user_id = uid, paper_id = paperId });

    private static async Task RequireEditable(Db db, int uid, int paperId)
    {
        if (!await CanEdit(db, uid, paperId))
            throw ApiError.BadRequest("This paper can no longer be changed: the submission deadline has passed, or it was withdrawn.");
    }
}
