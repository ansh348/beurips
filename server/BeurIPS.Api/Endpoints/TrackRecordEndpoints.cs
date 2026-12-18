using System.Security.Claims;
using System.Text.Json;
using BeurIPS.Api.Infrastructure;

namespace BeurIPS.Api.Endpoints;

/// <summary>Design Report 3.3, the additional functionality: publication records, committee
/// invitations, review quality ratings, profiles and Top Reviewers; plus the area chair's
/// meta-reviews.</summary>
public static class TrackRecordEndpoints
{
    public static void Map(RouteGroupBuilder api)
    {
        MapPublications(api);
        MapInvitations(api);
        MapAreaChair(api);
        MapProfiles(api);
    }

    private static void MapPublications(RouteGroupBuilder api)
    {
        // X1  My Publications page
        api.MapGet("/publications", (ClaimsPrincipal user, Db db) => db.Query("""
            SELECT record_no, title, venue, year, doi,
                   CASE WHEN verified_at IS NULL THEN 'waiting for admin' ELSE 'verified' END AS verification
            FROM publication_record
            WHERE researcher_id = @user_id
            ORDER BY year DESC
            """, new { user_id = user.Uid() }));

        // X2  Add a publication
        api.MapPost("/publications", async (JsonElement b, ClaimsPrincipal user, Db db) =>
        {
            user.RequireResearcher();
            await db.Exec("""
                INSERT INTO publication_record (researcher_id, record_no, title, venue, year, doi)
                SELECT @user_id, COALESCE(MAX(record_no), 0) + 1, @title, @venue, @year, @doi
                FROM publication_record
                WHERE researcher_id = @user_id
                """, Fields(b, user.Uid()));
            return new { ok = true };
        });

        // X3  Edit a publication (only while it is not verified yet)
        api.MapPut("/publications/{recordNo:int}", async (int recordNo, JsonElement b, ClaimsPrincipal user, Db db) =>
        {
            var f = Fields(b, user.Uid());
            f["record_no"] = recordNo;
            var n = await db.Exec("""
                UPDATE publication_record
                SET title = @title, venue = @venue, year = @year, doi = @doi
                WHERE researcher_id = @user_id
                  AND record_no = @record_no
                  AND verified_at IS NULL
                """, f);
            if (n == 0) throw ApiError.BadRequest("Verified publications cannot be changed.");
            return new { ok = true };
        });

        // X4  Delete a publication (only while it is not verified yet)
        api.MapDelete("/publications/{recordNo:int}", async (int recordNo, ClaimsPrincipal user, Db db) =>
        {
            var n = await db.Exec("""
                DELETE FROM publication_record
                WHERE researcher_id = @user_id
                  AND record_no = @record_no
                  AND verified_at IS NULL
                """, new { user_id = user.Uid(), record_no = recordNo });
            if (n == 0) throw ApiError.BadRequest("Verified publications cannot be deleted.");
            return new { ok = true };
        });
    }

    private static Dictionary<string, object?> Fields(JsonElement b, int uid) => new()
    {
        ["user_id"] = uid,
        ["title"] = b.ReqStr("title"),
        ["venue"] = b.ReqStr("venue"),
        ["year"] = b.ReqInt("year"),
        ["doi"] = b.Str("doi"),
    };

    private static void MapInvitations(RouteGroupBuilder api)
    {
        // X8  Chair's invitation page: candidates with their track record and whether they meet
        // this conference's rules for the chosen role
        api.MapGet("/conferences/{confId:int}/candidates", async (int confId, string role, int track_no, ClaimsPrincipal user, Db db, Access access) =>
        {
            await access.RequireChair(user.Uid(), confId);
            role.OneOf("role", "reviewer", "area_chair");
            return await db.Query("""
                SELECT tr.researcher_id, tr.first_name, tr.last_name, tr.affiliation,
                       tr.verified_pubs, tr.accepted_papers, tr.reviews_written,
                       tr.on_time_rate, tr.avg_review_quality,
                       CASE WHEN @role = 'reviewer'
                            THEN tr.verified_pubs >= c.min_pubs_reviewer
                            ELSE tr.reviews_written >= c.min_reviews_ac
                                 AND COALESCE(tr.avg_review_quality, 0) >= c.min_quality_ac
                       END AS eligible,
                       (SELECT GROUP_CONCAT(ra.name ORDER BY ra.name SEPARATOR ', ')
                          FROM has_expertise he JOIN research_area ra ON ra.area_id = he.area_id
                         WHERE he.researcher_id = tr.researcher_id) AS expertise
                FROM researcher_track_record tr
                JOIN users u      ON u.user_id = tr.researcher_id
                JOIN conference c ON c.conf_id = @conf_id
                WHERE u.account_status = 'active'
                  AND tr.researcher_id NOT IN (SELECT researcher_id FROM invites
                                                WHERE conf_id = @conf_id AND track_no = @track_no)
                  AND tr.researcher_id NOT IN (SELECT chair_id FROM chairs WHERE conf_id = @conf_id)
                ORDER BY eligible DESC, tr.avg_review_quality DESC, tr.verified_pubs DESC
                """, new { role, conf_id = confId, track_no });
        });

        // X9  Send an invitation. Trigger invites_check_eligibility rejects it if the researcher
        // does not meet the conference's rules.
        api.MapPost("/conferences/{confId:int}/invites", async (int confId, JsonElement b, ClaimsPrincipal user, Db db, Access access) =>
        {
            var uid = user.Uid();
            await access.RequireChair(uid, confId);
            var conf = await access.Conference(confId);
            if (Phases.AtLeast(conf.Str("phase"), "reviewing"))
                throw ApiError.BadRequest("The committee is formed before reviewing starts.");
            await db.Exec("""
                INSERT INTO invites (researcher_id, conf_id, track_no, invited_by, role, max_load)
                VALUES (@researcher_id, @conf_id, @track_no, @user_id, @role, @max_load)
                """, new
            {
                researcher_id = b.ReqInt("researcher_id"),
                conf_id = confId,
                track_no = b.ReqInt("track_no"),
                user_id = uid,
                role = b.Str("role").OneOf("role", "reviewer", "area_chair"),
                max_load = b.Int("max_load") ?? 6,
            });
            return new { ok = true };
        });

        // X10  Chair: invitations sent for a conference
        api.MapGet("/conferences/{confId:int}/invites", async (int confId, ClaimsPrincipal user, Db db, Access access) =>
        {
            await access.RequireChair(user.Uid(), confId);
            return await db.Query("""
                SELECT i.researcher_id, u.first_name, u.last_name, i.track_no, t.name AS track, i.role, i.max_load,
                       i.status, i.sent_at, i.responded_at
                FROM invites i
                JOIN users u ON u.user_id = i.researcher_id
                JOIN track t ON t.conf_id = i.conf_id AND t.track_no = i.track_no
                WHERE i.conf_id = @conf_id
                ORDER BY i.sent_at DESC
                """, new { conf_id = confId });
        });

        // The committee of each track, with each reviewer's load (view reviewer_load)
        api.MapGet("/conferences/{confId:int}/committee", async (int confId, ClaimsPrincipal user, Db db, Access access) =>
        {
            await access.RequireChair(user.Uid(), confId);
            return new
            {
                reviewers = await db.Query("""
                    SELECT rf.reviewer_id AS user_id, u.first_name, u.last_name, u.affiliation, rf.track_no, t.name AS track,
                           rf.max_load, rl.capacity, rl.assigned
                    FROM reviews_for rf
                    JOIN users u ON u.user_id = rf.reviewer_id
                    JOIN track t ON t.conf_id = rf.conf_id AND t.track_no = rf.track_no
                    JOIN reviewer_load rl ON rl.reviewer_id = rf.reviewer_id AND rl.conf_id = rf.conf_id
                    WHERE rf.conf_id = @conf_id
                    ORDER BY rf.track_no, u.last_name
                    """, new { conf_id = confId }),
                area_chairs = await db.Query("""
                    SELECT af.area_chair_id AS user_id, u.first_name, u.last_name, u.affiliation, af.track_no, t.name AS track,
                           (SELECT COUNT(*) FROM oversees o JOIN paper p ON p.paper_id = o.paper_id
                             WHERE o.area_chair_id = af.area_chair_id AND p.conf_id = af.conf_id) AS papers
                    FROM ac_for af
                    JOIN users u ON u.user_id = af.area_chair_id
                    JOIN track t ON t.conf_id = af.conf_id AND t.track_no = af.track_no
                    WHERE af.conf_id = @conf_id
                    ORDER BY af.track_no, u.last_name
                    """, new { conf_id = confId }),
            };
        });

        // X11  Researcher: my invitations
        api.MapGet("/invites/mine", (ClaimsPrincipal user, Db db) => db.Query("""
            SELECT i.conf_id, i.track_no, c.acronym, c.year, c.name AS conference, t.name AS track, i.role, i.max_load,
                   i.status, i.sent_at, i.responded_at, CONCAT(u.first_name, ' ', u.last_name) AS invited_by
            FROM invites i
            JOIN conference c ON c.conf_id = i.conf_id
            JOIN track t      ON t.conf_id = i.conf_id AND t.track_no = i.track_no
            JOIN users u      ON u.user_id = i.invited_by
            WHERE i.researcher_id = @user_id
            ORDER BY i.status = 'pending' DESC, i.sent_at DESC
            """, new { user_id = user.Uid() }));

        // X12  Accept or decline. On accept, trigger invites_join_committee adds me to the committee.
        api.MapPost("/invites/respond", async (JsonElement b, ClaimsPrincipal user, Db db) =>
        {
            var n = await db.Exec("""
                UPDATE invites
                SET status = @response, responded_at = NOW()
                WHERE researcher_id = @user_id
                  AND conf_id = @conf_id
                  AND track_no = @track_no
                  AND status = 'pending'
                """, new
            {
                response = b.Str("response").OneOf("response", "accepted", "declined"),
                user_id = user.Uid(),
                conf_id = b.ReqInt("conf_id"),
                track_no = b.ReqInt("track_no"),
            });
            if (n == 0) throw ApiError.BadRequest("This invitation was already answered.");
            return new { ok = true };
        });
    }

    private static void MapAreaChair(RouteGroupBuilder api)
    {
        // The papers I oversee as an area chair
        api.MapGet("/ac/papers", (ClaimsPrincipal user, Db db) => db.Query("""
            SELECT p.paper_id, p.title, c.conf_id, c.acronym, c.year, c.phase, t.name AS track, p.avg_score, p.status,
                   (SELECT COUNT(*) FROM assigns a WHERE a.paper_id = p.paper_id) AS assigned,
                   (SELECT COUNT(*) FROM review r WHERE r.paper_id = p.paper_id AND r.status = 'submitted') AS reviews_submitted,
                   (SELECT COUNT(*) FROM review r JOIN rates rt ON rt.review_id = r.review_id WHERE r.paper_id = p.paper_id) AS reviews_rated,
                   mr.recommendation
            FROM oversees o
            JOIN paper p      ON p.paper_id = o.paper_id
            JOIN conference c ON c.conf_id = p.conf_id
            JOIN track t      ON t.conf_id = p.conf_id AND t.track_no = p.track_no
            LEFT JOIN meta_review mr ON mr.paper_id = p.paper_id
            WHERE o.area_chair_id = @user_id
            ORDER BY c.year DESC, p.paper_id
            """, new { user_id = user.Uid() }));

        // X13  Area chair: submitted reviews of the papers I oversee, with my rating so far
        api.MapGet("/ac/reviews", (ClaimsPrincipal user, Db db) => db.Query("""
            SELECT p.paper_id, p.title, a.anon_label, CONCAT(u.first_name, ' ', u.last_name) AS reviewer,
                   r.review_id, r.overall_rating, r.submitted_at, a.due_date,
                   r.submitted_at <= a.due_date AS on_time,
                   rt.rating AS my_rating, rt.comment AS my_comment,
                   r.summary, r.strengths, r.weaknesses
            FROM oversees o
            JOIN paper p     ON p.paper_id = o.paper_id
            JOIN review r    ON r.paper_id = p.paper_id AND r.status = 'submitted'
            JOIN assigns a   ON a.reviewer_id = r.reviewer_id AND a.paper_id = r.paper_id
            JOIN users u     ON u.user_id = r.reviewer_id
            LEFT JOIN rates rt ON rt.review_id = r.review_id
            WHERE o.area_chair_id = @user_id
            ORDER BY p.paper_id, a.anon_label
            """, new { user_id = user.Uid() }));

        // X14  Area chair: rate a review's quality. Nothing is saved unless I am the area chair of that paper.
        api.MapPut("/reviews/{reviewId:int}/rating", async (int reviewId, JsonElement b, ClaimsPrincipal user, Db db) =>
        {
            var n = await db.Exec("""
                INSERT INTO rates (review_id, area_chair_id, rating, comment)
                SELECT r.review_id, o.area_chair_id, @rating, @comment
                FROM review r
                JOIN oversees o ON o.paper_id = r.paper_id
                WHERE r.review_id = @review_id
                  AND o.area_chair_id = @user_id
                  AND r.status = 'submitted'
                ON DUPLICATE KEY UPDATE rating = @rating, comment = @comment, rated_at = NOW()
                """, new { review_id = reviewId, user_id = user.Uid(), rating = b.ReqInt("rating"), comment = b.Str("comment") });
            if (n == 0) throw ApiError.Forbidden("You can only rate submitted reviews of papers you oversee.");
            return new { ok = true };
        });

        // Meta-review (Concludes): the area chair's recommendation to the program chairs
        api.MapPut("/papers/{paperId:int}/meta-review", async (int paperId, JsonElement b, ClaimsPrincipal user, Db db, Access access) =>
        {
            var uid = user.Uid();
            if (!await access.IsPaperAreaChair(uid, paperId)) throw ApiError.Forbidden("Only the paper's area chair writes its meta-review.");
            var paper = await access.Paper(paperId);
            if (!Phases.Between(paper.Str("phase"), "reviewing", "decision"))
                throw ApiError.BadRequest("Meta-reviews are written between the reviewing and the decision phases.");
            await db.Exec("""
                INSERT INTO meta_review (paper_id, recommendation, justification)
                VALUES (@paper_id, @recommendation, @justification)
                ON DUPLICATE KEY UPDATE recommendation = VALUES(recommendation), justification = VALUES(justification),
                                        submitted_at = NOW()
                """, new
            {
                paper_id = paperId,
                recommendation = b.Str("recommendation").OneOf("recommendation", "accept_oral", "accept_spotlight", "accept_poster", "reject"),
                justification = b.ReqStr("justification"),
            });
            return new { ok = true };
        });
    }

    private static void MapProfiles(RouteGroupBuilder api)
    {
        // X15  Profile page: a researcher's track record
        api.MapGet("/researchers/{researcherId:int}", async (int researcherId, Db db) =>
        {
            var record = await db.One("""
                SELECT *
                FROM researcher_track_record
                WHERE researcher_id = @researcher_id
                """, new { researcher_id = researcherId }) ?? throw ApiError.NotFound("No such researcher.");
            var info = await db.One("""
                SELECT u.country, r.orcid, r.homepage_url, u.created_at FROM users u JOIN researcher r ON r.user_id = u.user_id
                WHERE u.user_id = @id
                """, new { id = researcherId });
            return new
            {
                record,
                info,
                expertise = await db.Query("""
                    SELECT ra.name, he.level FROM has_expertise he JOIN research_area ra ON ra.area_id = he.area_id
                    WHERE he.researcher_id = @id ORDER BY FIELD(he.level, 'expert', 'experienced', 'familiar'), ra.name
                    """, new { id = researcherId }),
                publications = await db.Query("""
                    SELECT title, venue, year, doi FROM publication_record
                    WHERE researcher_id = @id AND verified_at IS NOT NULL ORDER BY year DESC
                    """, new { id = researcherId }),
                accepted = await db.Query("""
                    SELECT p.paper_id, p.title, c.acronym, c.year, p.presentation_type
                    FROM writes w JOIN paper p ON p.paper_id = w.paper_id JOIN conference c ON c.conf_id = p.conf_id
                    WHERE w.author_id = @id AND p.status = 'accepted'
                      AND c.phase IN ('camera_ready', 'program', 'completed')
                    ORDER BY c.year DESC
                    """, new { id = researcherId }),
                is_top_reviewer = (await TopReviewers(db)).Any(r => r.Int("researcher_id") == researcherId),
            };
        });

        api.MapGet("/researchers", (string? q, Db db) => db.Query("""
            SELECT tr.researcher_id, tr.first_name, tr.last_name, tr.affiliation, tr.verified_pubs, tr.reviews_written,
                   tr.avg_review_quality
            FROM researcher_track_record tr
            JOIN users u ON u.user_id = tr.researcher_id
            WHERE u.account_status = 'active'
              AND (@q IS NULL OR CONCAT(tr.first_name, ' ', tr.last_name) LIKE CONCAT('%', @q, '%')
                   OR tr.affiliation LIKE CONCAT('%', @q, '%'))
            ORDER BY tr.last_name, tr.first_name
            """, new { q = string.IsNullOrWhiteSpace(q) ? null : q.Trim() }));

        // X16  Top Reviewers
        api.MapGet("/top-reviewers", (Db db) => TopReviewers(db));
    }

    // X16  Top Reviewers: the top 10% by average quality rating among rated reviewers,
    // who also submitted every review on time
    private static Task<List<Row>> TopReviewers(Db db) => db.Query("""
        SELECT researcher_id, first_name, last_name, affiliation, avg_review_quality, reviews_written
        FROM (SELECT tr.*,
                     PERCENT_RANK() OVER (ORDER BY tr.avg_review_quality DESC) AS pct
                FROM researcher_track_record tr
               WHERE tr.avg_review_quality IS NOT NULL) ranked
        WHERE pct <= 0.10
          AND on_time_rate = 1
        ORDER BY avg_review_quality DESC
        """);
}
