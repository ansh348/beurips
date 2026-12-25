using System.Security.Claims;
using System.Text.Json;
using BeurIPS.Api.Infrastructure;

namespace BeurIPS.Api.Endpoints;

/// <summary>The administrator panel: accounts (3.1.3), conference approval, publication
/// verification (3.3.1), users, the campus catalogue and the reports (functionality 3(b)).</summary>
public static class AdminEndpoints
{
    public static void Map(RouteGroupBuilder api)
    {
        var admin = api.MapGroup("/admin").AddEndpointFilter(async (ctx, next) =>
        {
            ctx.HttpContext.User.RequireAdmin();
            return await next(ctx);
        });

        admin.MapGet("/overview", (Db db) => db.One("""
            SELECT
              (SELECT COUNT(*) FROM conference WHERE phase = 'setup' AND approval_decision IS NULL) AS pending_conferences,
              (SELECT COUNT(*) FROM publication_record WHERE verified_at IS NULL) AS pending_publications,
              (SELECT COUNT(*) FROM users) AS users,
              (SELECT COUNT(*) FROM users WHERE account_status = 'suspended') AS suspended_users,
              (SELECT COUNT(*) FROM conference) AS conferences,
              (SELECT COUNT(*) FROM paper) AS papers,
              (SELECT COUNT(*) FROM review WHERE status = 'submitted') AS reviews
            """));

        // ADM-1  an administrator creates another administrator account
        admin.MapPost("/admins", async (JsonElement b, Db db) =>
        {
            var password = b.ReqStr("password");
            Passwords.CheckStrength(password);
            await using var s = await db.Begin();
            var id = await s.Insert("""
                INSERT INTO users (email, password_hash, first_name, last_name, affiliation, country)
                VALUES (@email, @password_hash, @first_name, @last_name, @affiliation, @country)
                """, new
            {
                email = b.ReqStr("email").ToLowerInvariant(),
                password_hash = Passwords.Hash(password),
                first_name = b.ReqStr("first_name"),
                last_name = b.ReqStr("last_name"),
                affiliation = b.Str("affiliation"),
                country = b.Str("country"),
            });
            await s.Exec("""
                INSERT INTO administrator (user_id, admin_since)
                VALUES (LAST_INSERT_ID(), CURRENT_DATE)
                """);
            await s.Commit();
            return new { user_id = id };
        });

        // Conferences waiting for approval (functionality 3(a)) and every other conference
        admin.MapGet("/conferences", (Db db) => db.Query("""
            SELECT c.conf_id, c.acronym, c.year, c.name, c.location, c.start_date, c.end_date, c.phase,
                   c.submission_deadline, c.review_mode, c.approval_decision, c.approval_decided_at,
                   CONCAT(au.first_name, ' ', au.last_name) AS approved_by_name,
                   (SELECT GROUP_CONCAT(CONCAT(u.first_name, ' ', u.last_name) SEPARATOR ', ')
                      FROM chairs ch JOIN users u ON u.user_id = ch.chair_id
                     WHERE ch.conf_id = c.conf_id) AS chairs,
                   (SELECT COUNT(*) FROM track t WHERE t.conf_id = c.conf_id) AS tracks,
                   (SELECT COUNT(*) FROM paper p WHERE p.conf_id = c.conf_id) AS papers
            FROM conference c
            LEFT JOIN users au ON au.user_id = c.approved_by
            ORDER BY (c.approval_decision IS NULL) DESC, c.year DESC, c.acronym
            """));

        admin.MapPost("/conferences/{confId:int}/approval", async (int confId, JsonElement b, ClaimsPrincipal user, Db db) =>
        {
            var decision = b.Str("decision").OneOf("decision", "approved", "rejected");
            var n = await db.Exec("""
                UPDATE conference
                SET approved_by = @uid, approval_decision = @decision, approval_decided_at = NOW()
                WHERE conf_id = @conf_id
                  AND phase = 'setup'
                """, new { uid = user.Uid(), decision, conf_id = confId });
            if (n == 0) throw ApiError.BadRequest("Only conferences that are still being set up can be approved or rejected.");
            return new { ok = true };
        });

        // X5  publications waiting for verification
        admin.MapGet("/publications", (Db db) => db.Query("""
            SELECT pr.researcher_id, u.first_name, u.last_name, u.affiliation,
                   pr.record_no, pr.title, pr.venue, pr.year, pr.doi
            FROM publication_record pr
            JOIN users u ON u.user_id = pr.researcher_id
            WHERE pr.verified_at IS NULL
            ORDER BY pr.researcher_id, pr.record_no
            """));

        // X6  verify a publication
        admin.MapPost("/publications/{researcherId:int}/{recordNo:int}/verify",
            async (int researcherId, int recordNo, ClaimsPrincipal user, Db db) =>
            {
                var n = await db.Exec("""
                    UPDATE publication_record
                    SET verified_by = @user_id, verified_at = NOW()
                    WHERE researcher_id = @researcher_id
                      AND record_no = @record_no
                      AND verified_at IS NULL
                    """, new { user_id = user.Uid(), researcher_id = researcherId, record_no = recordNo });
                if (n == 0) throw ApiError.NotFound("That publication is not waiting for verification.");
                return new { ok = true };
            });

        // X7  reject a publication (it is removed)
        admin.MapDelete("/publications/{researcherId:int}/{recordNo:int}", async (int researcherId, int recordNo, Db db) =>
        {
            var n = await db.Exec("""
                DELETE FROM publication_record
                WHERE researcher_id = @researcher_id
                  AND record_no = @record_no
                  AND verified_at IS NULL
                """, new { researcher_id = researcherId, record_no = recordNo });
            if (n == 0) throw ApiError.NotFound("That publication is not waiting for verification.");
            return new { ok = true };
        });

        admin.MapGet("/users", (string? q, Db db) => db.Query("""
            SELECT u.user_id, u.email, u.first_name, u.last_name, u.affiliation, u.country,
                   u.account_status, u.created_at,
                   CASE WHEN a.user_id IS NOT NULL THEN 'admin' ELSE 'researcher' END AS user_type,
                   CONCAT_WS(', ',
                     IF(EXISTS (SELECT 1 FROM program_chair x WHERE x.user_id = u.user_id), 'program chair', NULL),
                     IF(EXISTS (SELECT 1 FROM area_chair x WHERE x.user_id = u.user_id), 'area chair', NULL),
                     IF(EXISTS (SELECT 1 FROM reviewer x WHERE x.user_id = u.user_id), 'reviewer', NULL),
                     IF(EXISTS (SELECT 1 FROM author x WHERE x.user_id = u.user_id), 'author', NULL)) AS roles
            FROM users u
            LEFT JOIN administrator a ON a.user_id = u.user_id
            WHERE @q IS NULL
               OR u.email LIKE CONCAT('%', @q, '%')
               OR CONCAT(u.first_name, ' ', u.last_name) LIKE CONCAT('%', @q, '%')
               OR u.affiliation LIKE CONCAT('%', @q, '%')
            ORDER BY user_type, u.last_name, u.first_name
            """, new { q = string.IsNullOrWhiteSpace(q) ? null : q.Trim() }));

        admin.MapPost("/users/{userId:int}/status", async (int userId, JsonElement b, ClaimsPrincipal user, Db db) =>
        {
            var status = b.Str("account_status").OneOf("account status", "active", "suspended");
            if (userId == user.Uid()) throw ApiError.BadRequest("You cannot suspend your own account.");
            var n = await db.Exec("UPDATE users SET account_status = @status WHERE user_id = @user_id",
                new { status, user_id = userId });
            if (n == 0) throw ApiError.NotFound("No such user.");
            return new { ok = true };
        });

        // Campus and catalogue data (Section 2.2)
        admin.MapPost("/areas", async (JsonElement b, Db db) =>
        {
            await using var s = await db.Open();
            var id = await s.Insert("INSERT INTO research_area (name) VALUES (@name)", new { name = b.ReqStr("name") });
            return new { area_id = id };
        });

        admin.MapPut("/areas/{areaId:int}", async (int areaId, JsonElement b, Db db) =>
        {
            if (!await db.Exists("SELECT 1 FROM research_area WHERE area_id = @area_id", new { area_id = areaId }))
                throw ApiError.NotFound("No such research area.");
            await db.Exec("UPDATE research_area SET name = @name WHERE area_id = @area_id",
                new { area_id = areaId, name = b.ReqStr("name") });
            return new { ok = true };
        });

        // The foreign keys of covers, tagged_with and has_expertise protect areas that are in use.
        admin.MapDelete("/areas/{areaId:int}", async (int areaId, Db db) =>
        {
            var n = await db.Exec("DELETE FROM research_area WHERE area_id = @area_id", new { area_id = areaId });
            if (n == 0) throw ApiError.NotFound("No such research area.");
            return new { ok = true };
        });

        admin.MapPost("/departments", async (JsonElement b, Db db) =>
        {
            await db.Exec("INSERT INTO department (dept_code, name, faculty) VALUES (@dept_code, @name, @faculty)",
                new { dept_code = b.ReqStr("dept_code").ToUpperInvariant(), name = b.ReqStr("name"), faculty = b.ReqStr("faculty") });
            return new { ok = true };
        });

        admin.MapPost("/buildings", async (JsonElement b, Db db) =>
        {
            await db.Exec("INSERT INTO building (building_code, name) VALUES (@building_code, @name)",
                new { building_code = b.ReqStr("building_code").ToUpperInvariant(), name = b.ReqStr("name") });
            return new { ok = true };
        });

        admin.MapPost("/rooms", async (JsonElement b, Db db) =>
        {
            var capacity = b.ReqInt("capacity");
            if (capacity <= 0) throw ApiError.BadRequest("The capacity must be at least 1.");
            await db.Exec("""
                INSERT INTO room (building_code, room_no, capacity, room_type)
                VALUES (@building_code, @room_no, @capacity, @room_type)
                """, new
            {
                building_code = b.ReqStr("building_code"),
                room_no = b.ReqStr("room_no"),
                capacity,
                room_type = b.Str("room_type").OneOf("room type", "classroom", "lecture_hall", "seminar_room", "auditorium"),
            });
            return new { ok = true };
        });

        MapReports(admin);
    }

    // Reports (functionality 3(b)). Every filter is optional: NULL means "not used".
    private static void MapReports(RouteGroupBuilder admin)
    {
        // RPT-1  Submissions and acceptance rate per track
        admin.MapGet("/reports/tracks", (int? conf_id, int? year, string? sort, Db db) => db.Query("""
            SELECT c.conf_id, c.acronym, c.year, t.name AS track, d.name AS department,
                   ts.submissions, ts.withdrawn, ts.accepted, ts.rejected, ts.acceptance_rate,
                   ROUND(100 * ts.submissions / NULLIF(SUM(ts.submissions) OVER (PARTITION BY c.conf_id), 0), 1) AS share_of_conference
            FROM track_statistics ts
            JOIN track t      ON t.conf_id = ts.conf_id AND t.track_no = ts.track_no
            JOIN conference c ON c.conf_id = ts.conf_id
            JOIN department d ON d.dept_code = t.dept_code
            WHERE c.approval_decision = 'approved'
              AND (@conf_id IS NULL OR c.conf_id = @conf_id)
              AND (@year    IS NULL OR c.year = @year)
            ORDER BY CASE @sort WHEN 'rate' THEN ts.acceptance_rate WHEN 'submissions' THEN ts.submissions END DESC,
                     c.year DESC, c.acronym, t.track_no
            """, new { conf_id, year, sort = (sort ?? "submissions").OneOf("order", "submissions", "rate", "conference") }));

        // RPT-2  Reviewer workload and average review completion time
        admin.MapGet("/reports/reviewers", (int? conf_id, int? year, string? sort, Db db) => db.Query("""
            SELECT u.user_id, u.first_name, u.last_name, u.affiliation,
                   x.conferences, x.assigned, x.completed, x.late, x.avg_days
            FROM (SELECT rw.reviewer_id,
                         COUNT(*) AS conferences,
                         SUM(rw.assigned) AS assigned, SUM(rw.completed) AS completed, SUM(rw.late) AS late,
                         ROUND(SUM(rw.avg_days * rw.completed) / NULLIF(SUM(rw.completed), 0), 1) AS avg_days
                  FROM reviewer_workload rw
                  JOIN conference c ON c.conf_id = rw.conf_id
                  WHERE (@conf_id IS NULL OR c.conf_id = @conf_id)
                    AND (@year    IS NULL OR c.year = @year)
                  GROUP BY rw.reviewer_id) x
            JOIN users u ON u.user_id = x.reviewer_id
            ORDER BY CASE @sort WHEN 'time' THEN x.avg_days WHEN 'late' THEN x.late ELSE x.assigned END DESC,
                     x.assigned DESC, u.last_name
            """, new { conf_id, year, sort = (sort ?? "assigned").OneOf("order", "assigned", "time", "late") }));

        // RPT-3  Most active authors across conferences; authors with equal numbers share a rank
        admin.MapGet("/reports/authors", (int? year, int? min_papers, Db db) => db.Query("""
            SELECT RANK() OVER (ORDER BY COUNT(*) DESC, COUNT(DISTINCT p.conf_id) DESC) AS position,
                   u.user_id, u.first_name, u.last_name, u.affiliation,
                   COUNT(*) AS papers,
                   COUNT(DISTINCT p.conf_id) AS conferences,
                   COUNT(CASE WHEN p.decision = 'accept' THEN 1 END) AS accepted,
                   COUNT(CASE WHEN w.author_order = 1 THEN 1 END) AS first_author
            FROM writes w
            JOIN paper p      ON p.paper_id = w.paper_id
            JOIN conference c ON c.conf_id = p.conf_id
            JOIN users u      ON u.user_id = w.author_id
            WHERE p.status <> 'withdrawn'
              AND (@year IS NULL OR c.year = @year)
            GROUP BY u.user_id, u.first_name, u.last_name, u.affiliation
            HAVING COUNT(*) >= @min_papers
            ORDER BY position, accepted DESC, u.last_name
            LIMIT 50
            """, new { year, min_papers = min_papers ?? 1 }));
    }
}
