using System.Security.Claims;
using System.Text.Json;
using BeurIPS.Api.Infrastructure;
using MySqlConnector;

namespace BeurIPS.Api.Endpoints;

/// <summary>Design Report 3.2.3 (bidding and conflicts), 3.2.4 (assign reviewers) and
/// 3.2.5 (write and submit reviews), plus the chairs' paper view, the reviewer discussion
/// and decisions.</summary>
public static class ReviewEndpoints
{
    public static void Map(RouteGroupBuilder api)
    {
        MapBidding(api);
        MapAssignment(api);
        MapReviews(api);
        MapDiscussionAndDecisions(api);
    }

    private static void MapBidding(RouteGroupBuilder api)
    {
        api.MapGet("/conferences/{confId:int}/bidding", async (int confId, ClaimsPrincipal user, Db db, Access access) =>
        {
            var uid = user.Uid();
            var conf = await access.Conference(confId);
            if (!await access.IsReviewerOf(uid, confId))
                throw ApiError.Forbidden("You are not on the program committee of this conference.");

            // C1  Bidding page: papers in my tracks except my own. No author names (double-blind).
            var papers = await db.Query("""
                SELECT p.paper_id, p.title, p.abstract, t.name AS track,
                       (SELECT GROUP_CONCAT(k.keyword SEPARATOR ', ')
                          FROM paper_keyword k WHERE k.paper_id = p.paper_id) AS keywords,
                       (SELECT b.bid_level FROM bids b
                         WHERE b.paper_id = p.paper_id AND b.reviewer_id = @user_id) AS my_bid,
                       (EXISTS (SELECT 1 FROM conflicts_with cw
                                 WHERE cw.paper_id = p.paper_id AND cw.reviewer_id = @user_id)
                        OR EXISTS (SELECT 1 FROM auto_conflict ac
                                    WHERE ac.paper_id = p.paper_id AND ac.reviewer_id = @user_id)
                       ) AS has_conflict,
                       (SELECT cw.reason FROM conflicts_with cw
                         WHERE cw.paper_id = p.paper_id AND cw.reviewer_id = @user_id AND cw.source = 'declared') AS declared_reason
                FROM reviews_for rf
                JOIN paper p ON p.conf_id = rf.conf_id AND p.track_no = rf.track_no
                JOIN track t ON t.conf_id = p.conf_id AND t.track_no = p.track_no
                WHERE rf.reviewer_id = @user_id
                  AND rf.conf_id = @conf_id
                  AND p.status = 'submitted'
                  AND p.paper_id NOT IN (SELECT w.paper_id FROM writes w WHERE w.author_id = @user_id)
                ORDER BY p.paper_id
                """, new { user_id = uid, conf_id = confId });

            // C6  Conflicts the system found for me (view auto_conflict)
            var detected = await db.Query("""
                SELECT ac.paper_id, p.title, ac.reason
                FROM auto_conflict ac
                JOIN paper p ON p.paper_id = ac.paper_id
                WHERE ac.reviewer_id = @user_id
                  AND p.conf_id = @conf_id
                """, new { user_id = uid, conf_id = confId });

            return new
            {
                conference = new { conf_id = confId, acronym = conf.Str("acronym"), year = conf.Int("year"), phase = conf.Str("phase") },
                can_bid = conf.Str("phase") == "bidding",
                papers,
                detected_conflicts = detected,
            };
        });

        // C2  Place or change a bid. Nothing is saved if the paper is not in my track or is my own paper.
        api.MapPut("/papers/{paperId:int}/bid", async (int paperId, JsonElement b, ClaimsPrincipal user, Db db, Access access) =>
        {
            var paper = await access.Paper(paperId);
            if (paper.Str("phase") != "bidding") throw ApiError.BadRequest("Bids can only be placed during the bidding phase.");
            var level = b.Str("bid_level").OneOf("bid", "eager", "willing", "in_a_pinch", "not_willing");
            var n = await db.Exec("""
                INSERT INTO bids (reviewer_id, paper_id, bid_level)
                SELECT rf.reviewer_id, p.paper_id, @bid_level
                FROM paper p
                JOIN reviews_for rf ON rf.conf_id = p.conf_id AND rf.track_no = p.track_no
                WHERE p.paper_id = @paper_id
                  AND rf.reviewer_id = @user_id
                  AND NOT EXISTS (SELECT 1 FROM writes w WHERE w.paper_id = p.paper_id AND w.author_id = @user_id)
                ON DUPLICATE KEY UPDATE bid_level = @bid_level, bid_at = NOW()
                """, new { bid_level = level, paper_id = paperId, user_id = user.Uid() });
            if (n == 0) throw ApiError.Forbidden("You can only bid on papers in your tracks that you did not write.");
            return new { ok = true };
        });

        // C3  Remove a bid
        api.MapDelete("/papers/{paperId:int}/bid", async (int paperId, ClaimsPrincipal user, Db db) =>
        {
            await db.Exec("DELETE FROM bids WHERE reviewer_id = @user_id AND paper_id = @paper_id",
                new { user_id = user.Uid(), paper_id = paperId });
            return new { ok = true };
        });

        // C4  Declare a conflict of interest
        api.MapPut("/papers/{paperId:int}/conflict", async (int paperId, JsonElement b, ClaimsPrincipal user, Db db, Access access) =>
        {
            var uid = user.Uid();
            var paper = await access.Paper(paperId);
            if (!await access.IsReviewerOf(uid, paper.Int("conf_id")))
                throw ApiError.Forbidden("You are not on the program committee of this conference.");
            if (await access.IsAssigned(uid, paperId))
                throw ApiError.BadRequest("You are already assigned to this paper. Tell the program chairs about the conflict instead.");
            await db.Exec("""
                INSERT INTO conflicts_with (reviewer_id, paper_id, reason, source)
                VALUES (@user_id, @paper_id, @reason, 'declared')
                ON DUPLICATE KEY UPDATE reason = @reason
                """, new { user_id = uid, paper_id = paperId, reason = b.ReqStr("reason") });
            return new { ok = true };
        });

        // C5  Take back a conflict I declared
        api.MapDelete("/papers/{paperId:int}/conflict", async (int paperId, ClaimsPrincipal user, Db db) =>
        {
            await db.Exec("""
                DELETE FROM conflicts_with
                WHERE reviewer_id = @user_id
                  AND paper_id = @paper_id
                  AND source = 'declared'
                """, new { user_id = user.Uid(), paper_id = paperId });
            return new { ok = true };
        });
    }

    private static void MapAssignment(RouteGroupBuilder api)
    {
        // D1  Assignment page: every paper with how many reviewers it has and how many it needs
        api.MapGet("/conferences/{confId:int}/assignments", async (int confId, ClaimsPrincipal user, Db db, Access access) =>
        {
            await access.RequireChair(user.Uid(), confId);
            return await db.Query("""
                SELECT p.paper_id, p.title, t.name AS track,
                       (SELECT COUNT(*) FROM assigns a WHERE a.paper_id = p.paper_id) AS assigned,
                       c.min_reviewers_per_paper AS required,
                       (SELECT CONCAT(u.first_name, ' ', u.last_name) FROM oversees o JOIN users u ON u.user_id = o.area_chair_id
                         WHERE o.paper_id = p.paper_id) AS area_chair
                FROM paper p
                JOIN conference c ON c.conf_id = p.conf_id
                JOIN track t      ON t.conf_id = p.conf_id AND t.track_no = p.track_no
                WHERE p.conf_id = @conf_id
                  AND p.status = 'submitted'
                  AND p.paper_id NOT IN (SELECT paper_id FROM writes WHERE author_id = @uid)   -- not the chair's own papers
                ORDER BY assigned, p.paper_id
                """, new { conf_id = confId, uid = user.Uid() });
        });

        // D2  Suggested reviewers for one paper
        api.MapGet("/papers/{paperId:int}/suggestions", async (int paperId, ClaimsPrincipal user, Db db, Access access) =>
        {
            await access.ChairPaper(user.Uid(), paperId);
            return await Suggestions(db, paperId);
        });

        // D3  Assign a reviewer. Trigger assigns_check rejects conflicted or overloaded reviewers.
        api.MapPost("/papers/{paperId:int}/reviewers", async (int paperId, JsonElement b, ClaimsPrincipal user, Db db, Access access) =>
        {
            var paper = await access.ChairPaper(user.Uid(), paperId);
            RequireAssignable(paper);
            var n = await Assign(db, user.Uid(), paperId, b.ReqInt("reviewer_id"));
            if (n == 0) throw ApiError.Forbidden("Only the program chairs of this conference can assign reviewers.");
            return new { ok = true };
        });

        // Fill every paper up to the required number of reviewers with the best D2 suggestions
        api.MapPost("/conferences/{confId:int}/auto-assign", async (int confId, ClaimsPrincipal user, Db db, Access access) =>
        {
            var uid = user.Uid();
            await access.RequireChair(uid, confId);
            var conf = await access.Conference(confId);
            if (!Phases.Between(conf.Str("phase"), "bidding", "reviewing"))
                throw ApiError.BadRequest("Reviewers are assigned during the bidding and reviewing phases.");
            var papers = await db.Query("""
                SELECT p.paper_id, (SELECT COUNT(*) FROM assigns a WHERE a.paper_id = p.paper_id) AS assigned
                FROM paper p WHERE p.conf_id = @conf_id AND p.status = 'submitted'
                  AND p.paper_id NOT IN (SELECT paper_id FROM writes WHERE author_id = @uid)
                ORDER BY assigned, p.paper_id
                """, new { conf_id = confId, uid });
            var required = conf.Int("min_reviewers_per_paper");
            int made = 0, stillShort = 0;
            foreach (var p in papers)
            {
                var missing = required - p.Int("assigned");
                while (missing > 0)
                {
                    var best = (await Suggestions(db, p.Int("paper_id"))).FirstOrDefault(s => s.StrOrNull("bid_level") != "not_willing");
                    if (best is null) break;
                    try
                    {
                        if (await Assign(db, uid, p.Int("paper_id"), best.Int("reviewer_id")) > 0) { made++; missing--; }
                        else break;
                    }
                    catch (MySqlException e) when (e.SqlState == "45000") { break; }
                }
                if (missing > 0) stillShort++;
            }
            return new { assignments_made = made, papers_still_short = stillShort };
        });

        // D4  Assign the paper's area chair (or change it)
        api.MapGet("/papers/{paperId:int}/area-chairs", async (int paperId, ClaimsPrincipal user, Db db, Access access) =>
        {
            await access.ChairPaper(user.Uid(), paperId);
            return new
            {
                options = await db.Query("""
                    SELECT af.area_chair_id, u.first_name, u.last_name, u.affiliation
                    FROM paper p
                    JOIN ac_for af ON af.conf_id = p.conf_id AND af.track_no = p.track_no
                    JOIN users u   ON u.user_id = af.area_chair_id
                    WHERE p.paper_id = @paper_id
                      AND af.area_chair_id NOT IN (SELECT author_id FROM writes WHERE paper_id = @paper_id)
                    ORDER BY u.last_name
                    """, new { paper_id = paperId }),
                current = await db.Scalar("SELECT area_chair_id FROM oversees WHERE paper_id = @paper_id", new { paper_id = paperId }),
            };
        });

        api.MapPut("/papers/{paperId:int}/area-chair", async (int paperId, JsonElement b, ClaimsPrincipal user, Db db, Access access) =>
        {
            await access.ChairPaper(user.Uid(), paperId);
            var acId = b.ReqInt("area_chair_id");
            if (await access.IsAuthor(acId, paperId)) throw ApiError.BadRequest("An author of the paper cannot be its area chair.");
            var n = await db.Exec("""
                INSERT INTO oversees (paper_id, area_chair_id)
                SELECT p.paper_id, af.area_chair_id
                FROM paper p
                JOIN ac_for af ON af.conf_id = p.conf_id AND af.track_no = p.track_no
                WHERE p.paper_id = @paper_id
                  AND af.area_chair_id = @area_chair_id
                ON DUPLICATE KEY UPDATE area_chair_id = VALUES(area_chair_id), assigned_at = NOW()
                """, new { paper_id = paperId, area_chair_id = acId });
            if (n == 0) throw ApiError.BadRequest("That researcher is not an area chair of the paper's track.");
            return new { ok = true };
        });

        // D5  Reviewers currently assigned to a paper
        api.MapGet("/papers/{paperId:int}/reviewers", async (int paperId, ClaimsPrincipal user, Db db, Access access) =>
        {
            await access.ChairOrAreaChairPaper(user.Uid(), paperId);
            return await db.Query("""
                SELECT a.reviewer_id, a.anon_label, u.first_name, u.last_name, a.due_date,
                       COALESCE(r.status, 'not started') AS review_status
                FROM assigns a
                JOIN users u       ON u.user_id = a.reviewer_id
                LEFT JOIN review r ON r.reviewer_id = a.reviewer_id AND r.paper_id = a.paper_id
                WHERE a.paper_id = @paper_id
                ORDER BY a.anon_label
                """, new { paper_id = paperId });
        });

        // D6  Remove a reviewer who has not submitted yet
        api.MapDelete("/papers/{paperId:int}/reviewers/{reviewerId:int}", async (int paperId, int reviewerId, ClaimsPrincipal user, Db db, Access access) =>
        {
            await access.ChairPaper(user.Uid(), paperId);
            var n = await db.Exec("""
                DELETE FROM assigns
                WHERE reviewer_id = @reviewer_id
                  AND paper_id = @paper_id
                  AND NOT EXISTS (SELECT 1 FROM review r
                                   WHERE r.reviewer_id = @reviewer_id
                                     AND r.paper_id = @paper_id
                                     AND r.status = 'submitted')
                """, new { reviewer_id = reviewerId, paper_id = paperId });
            if (n == 0) throw ApiError.BadRequest("This reviewer already submitted a review, so they cannot be removed.");
            return new { ok = true };
        });
    }

    private static void MapReviews(RouteGroupBuilder api)
    {
        // E1  My Reviews page: assigned papers and the state of each review
        api.MapGet("/reviews/mine", (ClaimsPrincipal user, Db db) => db.Query("""
            SELECT p.paper_id, p.title, c.conf_id, c.acronym, c.year, c.phase, a.anon_label, a.due_date,
                   COALESCE(r.status, 'not started') AS review_status, r.overall_rating
            FROM assigns a
            JOIN paper p       ON p.paper_id = a.paper_id
            JOIN conference c  ON c.conf_id = p.conf_id
            LEFT JOIN review r ON r.reviewer_id = a.reviewer_id AND r.paper_id = a.paper_id
            WHERE a.reviewer_id = @user_id
            ORDER BY a.due_date DESC, p.paper_id
            """, new { user_id = user.Uid() }));

        api.MapGet("/papers/{paperId:int}/review", async (int paperId, ClaimsPrincipal user, Db db, Access access) =>
        {
            var uid = user.Uid();
            // E2  Review form: the paper and its latest PDF (no author names)
            var paper = await db.One("""
                SELECT p.paper_id, p.title, p.abstract, v.version_no, v.file_path
                FROM paper p
                JOIN paper_version v ON v.paper_id = p.paper_id
                WHERE p.paper_id = @paper_id
                  AND v.version_no = (SELECT MAX(version_no) FROM paper_version WHERE paper_id = p.paper_id)
                  AND EXISTS (SELECT 1 FROM assigns a WHERE a.paper_id = p.paper_id AND a.reviewer_id = @user_id)
                """, new { user_id = uid, paper_id = paperId })
                ?? throw ApiError.Forbidden("You are not assigned to review this paper.");
            var info = await access.Paper(paperId);

            // E3  Review form: the conference's review criteria and my scores so far
            var criteria = await db.Query("""
                SELECT rc.criterion_no, rc.name, rc.description, rc.min_score, rc.max_score, s.score
                FROM paper p
                JOIN review_criterion rc ON rc.conf_id = p.conf_id
                LEFT JOIN review r       ON r.paper_id = p.paper_id AND r.reviewer_id = @user_id
                LEFT JOIN scores s       ON s.review_id = r.review_id
                                        AND s.conf_id = rc.conf_id
                                        AND s.criterion_no = rc.criterion_no
                WHERE p.paper_id = @paper_id
                ORDER BY rc.criterion_no
                """, new { user_id = uid, paper_id = paperId });

            var review = await db.One("""
                SELECT r.review_id, r.summary, r.strengths, r.weaknesses, r.questions, r.overall_rating, r.confidence,
                       r.confidential_comments, r.status, r.submitted_at, r.updated_at, a.anon_label, a.due_date
                FROM assigns a
                LEFT JOIN review r ON r.reviewer_id = a.reviewer_id AND r.paper_id = a.paper_id
                WHERE a.paper_id = @paper_id AND a.reviewer_id = @user_id
                """, new { user_id = uid, paper_id = paperId });

            var keywords = (await db.Query("SELECT keyword FROM paper_keyword WHERE paper_id = @paper_id ORDER BY keyword",
                new { paper_id = paperId })).Select(r => r.Str("keyword"));

            return new
            {
                paper = new Dictionary<string, object?>(paper)
                {
                    ["track"] = info["track"], ["acronym"] = info["acronym"], ["year"] = info["year"],
                    ["phase"] = info["phase"], ["review_deadline"] = info["review_deadline"],
                    ["review_mode"] = info["review_mode"], ["keywords"] = keywords,
                    ["authors"] = info.Str("review_mode") == "single_blind"
                        ? await db.Scalar("""
                            SELECT GROUP_CONCAT(CONCAT(u.first_name, ' ', u.last_name, ' (', COALESCE(u.affiliation, '-'), ')')
                                                ORDER BY w.author_order SEPARATOR ', ')
                            FROM writes w JOIN users u ON u.user_id = w.author_id WHERE w.paper_id = @paper_id
                            """, new { paper_id = paperId })
                        : null,
                },
                criteria,
                review,
                is_open = await ReviewIsOpen(db, uid, paperId),
                can_edit_submitted = Phases.Between(info.Str("phase"), "reviewing", "discussion"),
            };
        });

        // Save (E4-E7) and optionally submit (E8, E9) a review; returns E10.
        api.MapPut("/papers/{paperId:int}/review", async (int paperId, JsonElement b, ClaimsPrincipal user, Db db, Access access) =>
        {
            var uid = user.Uid();
            if (!await access.IsAssigned(uid, paperId)) throw ApiError.Forbidden("You are not assigned to review this paper.");
            var info = await access.Paper(paperId);
            var submit = b.Bool("submit");

            var fields = new
            {
                user_id = uid,
                paper_id = paperId,
                summary = b.Str("summary"),
                strengths = b.Str("strengths"),
                weaknesses = b.Str("weaknesses"),
                questions = b.Str("questions"),
                overall_rating = b.Int("overall_rating"),
                confidence = b.Int("confidence"),
                confidential_comments = b.Str("confidential_comments"),
            };

            await using var s = await db.Begin();
            var existing = await s.One("SELECT review_id, status FROM review WHERE reviewer_id = @uid AND paper_id = @paper_id",
                new { uid, paper_id = paperId });
            var alreadySubmitted = existing?.Str("status") == "submitted";

            // E4  CHECK: the review deadline has not passed (no row = closed). A reviewer added after the
            // reviewing phase has their own due date.
            // A submitted review may still be revised until the discussion ends (for example after the rebuttal).
            if (alreadySubmitted)
            {
                if (!Phases.Between(info.Str("phase"), "reviewing", "discussion"))
                    throw ApiError.BadRequest("Submitted reviews can be revised only until the discussion phase ends.");
            }
            else if (!await ReviewIsOpen(db, uid, paperId))
            {
                throw ApiError.BadRequest("Reviewing is closed: the due date of your review has passed, or the conference is not taking reviews.");
            }

            int reviewId;
            if (existing is null)
            {
                // E5  First save of the form: create the review as a draft
                reviewId = (int)await s.Insert("""
                    INSERT INTO review (reviewer_id, paper_id, summary, strengths, weaknesses, questions,
                                        overall_rating, confidence, confidential_comments)
                    VALUES (@user_id, @paper_id, @summary, @strengths, @weaknesses, @questions,
                            @overall_rating, @confidence, @confidential_comments)
                    """, fields);
            }
            else
            {
                reviewId = existing.Int("review_id");
                // E6  Later saves of the form
                await s.Exec("""
                    UPDATE review
                    SET summary = @summary, strengths = @strengths, weaknesses = @weaknesses,
                        questions = @questions, overall_rating = @overall_rating, confidence = @confidence,
                        confidential_comments = @confidential_comments, updated_at = NOW()
                    WHERE review_id = @review_id
                      AND reviewer_id = @user_id
                    """, new
                {
                    fields.summary, fields.strengths, fields.weaknesses, fields.questions, fields.overall_rating,
                    fields.confidence, fields.confidential_comments, review_id = reviewId, user_id = uid,
                });
            }

            // E7  Save the score for one criterion. Nothing is saved if the score is outside that criterion's range.
            foreach (var sc in b.Arr("scores"))
            {
                var no = sc.ReqInt("criterion_no");
                var score = sc.Int("score");
                if (score is null) continue;
                var n = await s.Exec("""
                    INSERT INTO scores (review_id, conf_id, criterion_no, score)
                    SELECT r.review_id, rc.conf_id, rc.criterion_no, @score
                    FROM review r
                    JOIN paper p             ON p.paper_id = r.paper_id
                    JOIN review_criterion rc ON rc.conf_id = p.conf_id
                    WHERE r.review_id = @review_id
                      AND rc.criterion_no = @criterion_no
                      AND @score BETWEEN rc.min_score AND rc.max_score
                    ON DUPLICATE KEY UPDATE score = @score
                    """, new { score, review_id = reviewId, criterion_no = no });
                if (n == 0)
                {
                    var rc = await s.One("SELECT name, min_score, max_score FROM review_criterion WHERE conf_id = @conf_id AND criterion_no = @no",
                        new { conf_id = info.Int("conf_id"), no });
                    throw ApiError.BadRequest(rc is null
                        ? "Unknown review criterion."
                        : $"The score for {rc.Str("name")} must be between {rc.Int("min_score")} and {rc.Int("max_score")}.");
                }
            }

            if (submit && !alreadySubmitted)
            {
                // E8  CHECK: every criterion has a score (must be 0)
                var missing = Convert.ToInt32(await s.Scalar("""
                    SELECT COUNT(*) AS missing_scores
                    FROM review r
                    JOIN paper p             ON p.paper_id = r.paper_id
                    JOIN review_criterion rc ON rc.conf_id = p.conf_id
                    LEFT JOIN scores s       ON s.review_id = r.review_id
                                            AND s.conf_id = rc.conf_id
                                            AND s.criterion_no = rc.criterion_no
                    WHERE r.review_id = @review_id
                      AND s.score IS NULL
                    """, new { review_id = reviewId }));
                if (missing > 0) throw ApiError.BadRequest($"Give a score for every criterion before submitting ({missing} missing).");

                // E9  Submit the review. Trigger review_update_avg then updates the paper's average score;
                // the CHECK review_complete_to_submit refuses an incomplete review.
                await s.Exec("""
                    UPDATE review
                    SET status = 'submitted', submitted_at = NOW(), updated_at = NOW()
                    WHERE review_id = @review_id
                      AND reviewer_id = @user_id
                      AND status = 'draft'
                    """, new { review_id = reviewId, user_id = uid });
            }
            await s.Commit();

            // E10  The paper's updated average score
            var avg = await db.One("SELECT paper_id, avg_score FROM paper WHERE paper_id = @paper_id", new { paper_id = paperId });
            var status = await db.Scalar("SELECT status FROM review WHERE review_id = @review_id", new { review_id = reviewId });
            return new { review_id = reviewId, status, avg_score = avg?["avg_score"] };
        });
    }

    private static void MapDiscussionAndDecisions(RouteGroupBuilder api)
    {
        // The chairs' and area chair's view of a paper: everything, including reviewer names
        // and the confidential comments that authors never see.
        api.MapGet("/papers/{paperId:int}/full", async (int paperId, ClaimsPrincipal user, Db db, Access access) =>
        {
            var (paper, isChair) = await access.ChairOrAreaChairPaper(user.Uid(), paperId);
            var authors = await db.Query("""
                SELECT w.author_id, w.author_order, u.first_name, u.last_name, u.affiliation, u.email, w.is_corresponding
                FROM writes w JOIN users u ON u.user_id = w.author_id
                WHERE w.paper_id = @paper_id ORDER BY w.author_order
                """, new { paper_id = paperId });
            var versions = await db.Query("""
                SELECT version_no, version_type, uploaded_at FROM paper_version WHERE paper_id = @paper_id ORDER BY version_no DESC
                """, new { paper_id = paperId });
            var keywords = (await db.Query("SELECT keyword FROM paper_keyword WHERE paper_id = @paper_id ORDER BY keyword",
                new { paper_id = paperId })).Select(r => r.Str("keyword"));
            var reviews = await db.Query("""
                SELECT r.review_id, a.anon_label, r.reviewer_id, CONCAT(u.first_name, ' ', u.last_name) AS reviewer,
                       r.summary, r.strengths, r.weaknesses, r.questions, r.overall_rating, r.confidence,
                       r.confidential_comments, r.status, r.submitted_at, a.due_date,
                       r.submitted_at <= a.due_date AS on_time, rt.rating AS quality_rating
                FROM review r
                JOIN assigns a ON a.reviewer_id = r.reviewer_id AND a.paper_id = r.paper_id
                JOIN users u   ON u.user_id = r.reviewer_id
                LEFT JOIN rates rt ON rt.review_id = r.review_id
                WHERE r.paper_id = @paper_id
                ORDER BY a.anon_label
                """, new { paper_id = paperId });
            var scores = await db.Query("""
                SELECT s.review_id, rc.criterion_no, rc.name AS criterion, s.score, rc.max_score
                FROM scores s JOIN review r ON r.review_id = s.review_id
                JOIN review_criterion rc ON rc.conf_id = s.conf_id AND rc.criterion_no = s.criterion_no
                WHERE r.paper_id = @paper_id ORDER BY rc.criterion_no
                """, new { paper_id = paperId });
            var rebuttals = await db.Query("""
                SELECT rb.review_id, rb.rebuttal_no, rb.content, rb.posted_at, CONCAT(u.first_name, ' ', u.last_name) AS author
                FROM rebuttal rb JOIN review r ON r.review_id = rb.review_id JOIN users u ON u.user_id = rb.author_id
                WHERE r.paper_id = @paper_id ORDER BY rb.review_id, rb.rebuttal_no
                """, new { paper_id = paperId });
            var meta = await db.One("""
                SELECT mr.recommendation, mr.justification, mr.submitted_at, CONCAT(u.first_name, ' ', u.last_name) AS area_chair
                FROM meta_review mr JOIN oversees o ON o.paper_id = mr.paper_id JOIN users u ON u.user_id = o.area_chair_id
                WHERE mr.paper_id = @paper_id
                """, new { paper_id = paperId });
            var areaChair = await db.One("""
                SELECT o.area_chair_id, CONCAT(u.first_name, ' ', u.last_name) AS name
                FROM oversees o JOIN users u ON u.user_id = o.area_chair_id WHERE o.paper_id = @paper_id
                """, new { paper_id = paperId });
            var conflicts = await db.Query("""
                SELECT cw.reviewer_id, CONCAT(u.first_name, ' ', u.last_name) AS reviewer, cw.reason, cw.source
                FROM conflicts_with cw JOIN users u ON u.user_id = cw.reviewer_id
                WHERE cw.paper_id = @paper_id ORDER BY u.last_name
                """, new { paper_id = paperId });

            return new
            {
                paper,
                is_chair = isChair,
                authors,
                versions,
                keywords,
                area_chair = areaChair,
                conflicts,
                reviews = reviews.Select(r => new Dictionary<string, object?>(r)
                {
                    ["scores"] = scores.Where(x => x.Int("review_id") == r.Int("review_id")).ToList(),
                    ["rebuttals"] = rebuttals.Where(x => x.Int("review_id") == r.Int("review_id")).ToList(),
                }),
                meta_review = meta,
            };
        });

        // Discussion (DiscussionPost, Posts, RepliesTo): chairs, the area chair and the assigned reviewers.
        api.MapGet("/papers/{paperId:int}/discussion", async (int paperId, ClaimsPrincipal user, Db db, Access access) =>
        {
            var uid = user.Uid();
            var (paper, role) = await DiscussionRole(access, uid, paperId);
            var posts = await db.Query("""
                SELECT d.post_no, d.parent_post_no, d.content, d.visibility, d.posted_at, d.posted_by,
                       CASE
                         WHEN EXISTS (SELECT 1 FROM chairs ch WHERE ch.chair_id = d.posted_by AND ch.conf_id = p.conf_id) THEN 'Program chair'
                         WHEN EXISTS (SELECT 1 FROM oversees o WHERE o.paper_id = d.paper_id AND o.area_chair_id = d.posted_by) THEN 'Area chair'
                         ELSE CONCAT('Reviewer ', (SELECT a.anon_label FROM assigns a WHERE a.paper_id = d.paper_id AND a.reviewer_id = d.posted_by))
                       END AS posted_as,
                       CASE WHEN @reviewer_view THEN NULL ELSE CONCAT(u.first_name, ' ', u.last_name) END AS author_name
                FROM discussion_post d
                JOIN paper p ON p.paper_id = d.paper_id
                JOIN users u ON u.user_id = d.posted_by
                WHERE d.paper_id = @paper_id
                  AND (d.visibility = 'reviewers' OR NOT @reviewer_view)
                ORDER BY d.post_no
                """, new { paper_id = paperId, reviewer_view = role == "reviewer" });

            // Reviewers who have submitted their own review can read the other submitted reviews (by label only).
            List<Row> otherReviews = [];
            if (role == "reviewer")
            {
                if (await db.Exists("SELECT 1 FROM review WHERE paper_id = @paper_id AND reviewer_id = @uid AND status = 'submitted'",
                        new { paper_id = paperId, uid }))
                    otherReviews = await db.Query("""
                        SELECT a.anon_label, r.summary, r.strengths, r.weaknesses, r.overall_rating, r.confidence
                        FROM review r JOIN assigns a ON a.reviewer_id = r.reviewer_id AND a.paper_id = r.paper_id
                        WHERE r.paper_id = @paper_id AND r.status = 'submitted' AND r.reviewer_id <> @uid
                        ORDER BY a.anon_label
                        """, new { paper_id = paperId, uid });
            }
            return new
            {
                paper = new { paper_id = paperId, title = paper.Str("title"), phase = paper.Str("phase"), acronym = paper.Str("acronym"), year = paper.Int("year") },
                role,
                can_post = Phases.Between(paper.Str("phase"), "reviewing", "decision"),
                posts,
                other_reviews = otherReviews,
            };
        });

        api.MapPost("/papers/{paperId:int}/discussion", async (int paperId, JsonElement b, ClaimsPrincipal user, Db db, Access access) =>
        {
            var uid = user.Uid();
            var (paper, role) = await DiscussionRole(access, uid, paperId);
            if (!Phases.Between(paper.Str("phase"), "reviewing", "decision"))
                throw ApiError.BadRequest("The discussion is open from the reviewing phase until decisions are made.");
            var visibility = (b.Str("visibility") ?? "reviewers").OneOf("visibility", "reviewers", "chairs_only");
            if (visibility == "chairs_only" && role == "reviewer")
                throw ApiError.Forbidden("Only chairs can post chairs-only messages.");
            await db.Exec("""
                INSERT INTO discussion_post (paper_id, post_no, posted_by, parent_post_no, content, visibility)
                SELECT @paper_id, COALESCE(MAX(post_no), 0) + 1, @uid, @parent, @content, @visibility
                FROM discussion_post
                WHERE paper_id = @paper_id
                """, new { paper_id = paperId, uid, parent = b.Int("parent_post_no"), content = b.ReqStr("content"), visibility });
            return new { ok = true };
        });

        // Decides: a program chair accepts or rejects a paper during the decision phase.
        api.MapPost("/papers/{paperId:int}/decision", async (int paperId, JsonElement b, ClaimsPrincipal user, Db db, Access access) =>
        {
            var uid = user.Uid();
            var paper = await access.ChairPaper(uid, paperId);
            if (paper.Str("phase") != "decision") throw ApiError.BadRequest("Decisions are made during the decision phase.");
            // Trigger paper_decision_check refuses the decision while reviews are missing.
            if (paper.Str("status") is not ("submitted" or "accepted" or "rejected"))
                throw ApiError.BadRequest($"A {paper.Str("status")} paper cannot get a decision.");
            var decision = b.Str("decision").OneOf("decision", "accept", "reject");
            var type = decision == "accept"
                ? b.Str("presentation_type").OneOf("presentation type", "oral", "spotlight", "poster")
                : null;
            await db.Exec("""
                UPDATE paper
                SET decision = @decision, presentation_type = @type,
                    status = IF(@decision = 'accept', 'accepted', 'rejected'),
                    decided_by = @uid, decided_at = NOW(), session_id = NULL, slot_order = NULL
                WHERE paper_id = @paper_id
                """, new { decision, type, uid, paper_id = paperId });
            return new { ok = true };
        });

        // A chair removes a paper that breaks the rules (desk rejection), before any decision.
        api.MapPost("/papers/{paperId:int}/remove", async (int paperId, ClaimsPrincipal user, Db db, Access access) =>
        {
            await access.ChairPaper(user.Uid(), paperId);
            var n = await db.Exec("""
                UPDATE paper SET status = 'removed' WHERE paper_id = @paper_id AND status = 'submitted' AND decision IS NULL
                """, new { paper_id = paperId });
            if (n == 0) throw ApiError.BadRequest("Only submitted papers without a decision can be removed.");
            return new { ok = true };
        });
    }

    private static async Task<(Row Paper, string Role)> DiscussionRole(Access access, int uid, int paperId)
    {
        var paper = await access.Paper(paperId);
        if (await access.IsAuthor(uid, paperId)) throw ApiError.Forbidden("Authors cannot see the discussion of their paper.");
        if (await access.IsChair(uid, paper.Int("conf_id"))) return (paper, "chair");
        if (await access.IsPaperAreaChair(uid, paperId)) return (paper, "area_chair");
        if (await access.IsAssigned(uid, paperId)) return (paper, "reviewer");
        throw ApiError.Forbidden("Only the chairs, the area chair and the reviewers of this paper can see its discussion.");
    }

    private static void RequireAssignable(Row paper)
    {
        if (!Phases.Between(paper.Str("phase"), "bidding", "decision"))
            throw ApiError.BadRequest("Reviewers are assigned from the bidding phase until the decisions are made.");
        if (paper.Str("status") != "submitted")
            throw ApiError.BadRequest($"This paper is {paper.Str("status")}; reviewers are only assigned to submitted papers.");
    }

    /// <summary>A review can be written until the review deadline or, for a reviewer who was added later,
    /// until the due date of that assignment.</summary>
    public static Task<bool> ReviewIsOpen(Db db, int uid, int paperId) => db.Exists("""
        SELECT 1 AS is_open
        FROM assigns a
        JOIN paper p      ON p.paper_id = a.paper_id
        JOIN conference c ON c.conf_id = p.conf_id
        WHERE a.paper_id = @paper_id
          AND a.reviewer_id = @uid
          AND p.status = 'submitted'
          AND (   (c.phase = 'reviewing' AND NOW() <= c.review_deadline)
               OR (c.phase IN ('reviewing', 'rebuttal', 'discussion', 'decision') AND NOW() <= a.due_date))
        """, new { uid, paper_id = paperId });

    // D2  Suggested reviewers for one paper. Authors, conflicted reviewers, reviewers already
    // assigned and reviewers at their limit are left out. Order: eager/willing bidders first,
    // then shared research areas, then lighter load.
    private static Task<List<Row>> Suggestions(Db db, int paperId) => db.Query("""
        SELECT rf.reviewer_id, u.first_name, u.last_name, u.affiliation, b.bid_level,
               (SELECT COUNT(*)
                  FROM tagged_with tw
                  JOIN has_expertise he ON he.area_id = tw.area_id
                 WHERE tw.paper_id = p.paper_id AND he.researcher_id = rf.reviewer_id) AS shared_areas,
               rl.assigned, rl.capacity
        FROM paper p
        JOIN reviews_for rf   ON rf.conf_id = p.conf_id AND rf.track_no = p.track_no
        JOIN users u          ON u.user_id = rf.reviewer_id
        JOIN reviewer_load rl ON rl.reviewer_id = rf.reviewer_id AND rl.conf_id = p.conf_id
        LEFT JOIN bids b      ON b.reviewer_id = rf.reviewer_id AND b.paper_id = p.paper_id
        WHERE p.paper_id = @paper_id
          AND rl.assigned < rl.capacity
          AND rf.reviewer_id NOT IN (SELECT author_id   FROM writes         WHERE paper_id = @paper_id)
          AND rf.reviewer_id NOT IN (SELECT reviewer_id FROM conflicts_with WHERE paper_id = @paper_id)
          AND rf.reviewer_id NOT IN (SELECT reviewer_id FROM auto_conflict  WHERE paper_id = @paper_id)
          AND rf.reviewer_id NOT IN (SELECT reviewer_id FROM assigns        WHERE paper_id = @paper_id)
        ORDER BY CASE b.bid_level
                     WHEN 'eager'       THEN 1
                     WHEN 'willing'     THEN 2
                     WHEN 'in_a_pinch'  THEN 3
                     WHEN 'not_willing' THEN 5
                     ELSE 4
                 END,
                 shared_areas DESC,
                 rl.assigned
        """, new { paper_id = paperId });

    // D3  Assign a reviewer. The next free letter becomes the anonymous label (A, B, C, ...)
    // and the due date is the review deadline. An additional reviewer who is added after the reviewing
    // phase gets until the decision date, and at least a week. Trigger assigns_check rejects conflicted or overloaded reviewers.
    private static Task<int> Assign(Db db, int uid, int paperId, int reviewerId) => db.Exec("""
        INSERT INTO assigns (reviewer_id, paper_id, assigned_by, due_date, anon_label)
        SELECT @reviewer_id, p.paper_id, @user_id,
               CASE WHEN c.phase IN ('bidding', 'reviewing') AND NOW() < c.review_deadline THEN c.review_deadline
                    ELSE GREATEST(c.decision_date, NOW() + INTERVAL 7 DAY) END,
               CHAR(COALESCE((SELECT MAX(ASCII(a.anon_label)) FROM assigns a WHERE a.paper_id = p.paper_id), 64) + 1
                    USING ascii)
        FROM paper p
        JOIN conference c ON c.conf_id = p.conf_id
        JOIN chairs ch    ON ch.conf_id = p.conf_id AND ch.chair_id = @user_id
        WHERE p.paper_id = @paper_id
        """, new { reviewer_id = reviewerId, user_id = uid, paper_id = paperId });
}
