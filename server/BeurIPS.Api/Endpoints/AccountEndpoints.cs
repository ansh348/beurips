using System.Security.Claims;
using System.Text.Json;
using System.Text.RegularExpressions;
using BeurIPS.Api.Infrastructure;

namespace BeurIPS.Api.Endpoints;

/// <summary>Design Report 3.1: registration, login and the dashboard.</summary>
public static class AccountEndpoints
{
    public static void MapPublic(RouteGroupBuilder api)
    {
        // REG-1  Register page: research-area checklist
        api.MapGet("/areas", (Db db) => db.Query("""
            SELECT area_id, name
            FROM research_area
            ORDER BY name
            """));

        // REG-2  Register page: is this e-mail already taken? (0 = free)
        api.MapGet("/auth/email-taken", async (string email, Db db) => new
        {
            taken = Convert.ToInt64(await db.Scalar("""
                SELECT COUNT(*) AS taken
                FROM users
                WHERE email = @email
                """, new { email })) > 0,
        });

        api.MapPost("/auth/register", async (JsonElement b, Db db, TokenService tokens) =>
        {
            var email = b.ReqStr("email").ToLowerInvariant();
            var password = b.ReqStr("password");
            Passwords.CheckStrength(password);
            var first = b.ReqStr("first_name");
            var last = b.ReqStr("last_name");
            var orcid = b.Str("orcid");
            if (orcid is not null && !Regex.IsMatch(orcid, @"^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$"))
                throw ApiError.BadRequest("An ORCID iD looks like 0000-0002-1825-0097.");
            var areas = b.Arr("areas");

            await using var s = await db.Begin();
            if (Convert.ToInt64(await s.Scalar("SELECT COUNT(*) FROM users WHERE email = @email", new { email })) > 0)
                throw ApiError.Conflict("An account with this e-mail address already exists.");

            // REG-3  create the researcher account (one transaction with REG-4)
            var userId = (int)await s.Insert("""
                INSERT INTO users (email, password_hash, first_name, last_name, affiliation, country)
                VALUES (@email, @password_hash, @first_name, @last_name, @affiliation, @country)
                """, new
            {
                email,
                password_hash = Passwords.Hash(password),
                first_name = first,
                last_name = last,
                affiliation = b.Str("affiliation"),
                country = b.Str("country"),
            });
            await s.Exec("""
                INSERT INTO researcher (user_id, orcid, homepage_url)
                VALUES (LAST_INSERT_ID(), @orcid, @homepage_url)
                """, new { orcid, homepage_url = b.Str("homepage_url") });

            // REG-4  save each research area that was ticked
            foreach (var a in areas)
            {
                await s.Exec("""
                    INSERT INTO has_expertise (researcher_id, area_id, level)
                    VALUES (@user_id, @area_id, @level)
                    """, new
                {
                    user_id = userId,
                    area_id = a.ReqInt("area_id"),
                    level = (a.Str("level") ?? "familiar").OneOf("expertise level", "familiar", "experienced", "expert"),
                });
            }
            await s.Commit();

            return new
            {
                token = tokens.Issue(userId, "researcher", $"{first} {last}"),
                user = new { user_id = userId, email, first_name = first, last_name = last, user_type = "researcher" },
            };
        });

        api.MapPost("/auth/login", async (JsonElement b, Db db, TokenService tokens) =>
        {
            var email = b.ReqStr("email");
            var password = b.ReqStr("password");

            // LOG-1  find the account by e-mail; the password is checked with bcrypt here, not in SQL
            var u = await db.One("""
                SELECT u.user_id, u.email, u.password_hash, u.first_name, u.last_name, u.account_status,
                       CASE WHEN a.user_id IS NOT NULL THEN 'admin' ELSE 'researcher' END AS user_type
                FROM users u
                LEFT JOIN administrator a ON a.user_id = u.user_id
                WHERE u.email = @email
                """, new { email });

            if (u is null || !Passwords.Verify(password, u.Str("password_hash")))
                throw new ApiError(401, "Wrong e-mail address or password.");
            if (u.Str("account_status") != "active")
                throw ApiError.Forbidden("This account is suspended. Please contact an administrator.");

            var type = u.Str("user_type");
            return new
            {
                token = tokens.Issue(u.Int("user_id"), type, $"{u.Str("first_name")} {u.Str("last_name")}"),
                user = new
                {
                    user_id = u.Int("user_id"),
                    email = u.Str("email"),
                    first_name = u.Str("first_name"),
                    last_name = u.Str("last_name"),
                    user_type = type,
                },
            };
        });
    }

    public static void Map(RouteGroupBuilder api)
    {
        api.MapGet("/me", async (ClaimsPrincipal user, Db db) =>
        {
            var me = await db.One("""
                SELECT u.user_id, u.email, u.first_name, u.last_name, u.affiliation, u.country, u.account_status,
                       r.orcid, r.homepage_url,
                       CASE WHEN a.user_id IS NOT NULL THEN 'admin' ELSE 'researcher' END AS user_type
                FROM users u
                LEFT JOIN researcher r    ON r.user_id = u.user_id
                LEFT JOIN administrator a ON a.user_id = u.user_id
                WHERE u.user_id = @uid
                """, new { uid = user.Uid() }) ?? throw ApiError.NotFound("Account not found.");
            me.Remove("password_hash");
            return me;
        });

        api.MapPut("/me", async (JsonElement b, ClaimsPrincipal user, Db db) =>
        {
            var uid = user.Uid();
            var orcid = b.Str("orcid");
            if (orcid is not null && !Regex.IsMatch(orcid, @"^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$"))
                throw ApiError.BadRequest("An ORCID iD looks like 0000-0002-1825-0097.");
            await using var s = await db.Begin();
            await s.Exec("""
                UPDATE users
                SET first_name = @first_name, last_name = @last_name, affiliation = @affiliation, country = @country
                WHERE user_id = @uid
                """, new { uid, first_name = b.ReqStr("first_name"), last_name = b.ReqStr("last_name"),
                           affiliation = b.Str("affiliation"), country = b.Str("country") });
            await s.Exec("""
                UPDATE researcher SET orcid = @orcid, homepage_url = @homepage_url WHERE user_id = @uid
                """, new { uid, orcid, homepage_url = b.Str("homepage_url") });
            await s.Commit();
            return new { ok = true };
        });

        api.MapPost("/me/password", async (JsonElement b, ClaimsPrincipal user, Db db) =>
        {
            var uid = user.Uid();
            var hash = Convert.ToString(await db.Scalar("SELECT password_hash FROM users WHERE user_id = @uid", new { uid }))!;
            if (!Passwords.Verify(b.ReqStr("current_password"), hash))
                throw ApiError.BadRequest("The current password is wrong.");
            var next = b.ReqStr("new_password");
            Passwords.CheckStrength(next);
            await db.Exec("UPDATE users SET password_hash = @h WHERE user_id = @uid", new { uid, h = Passwords.Hash(next) });
            return new { ok = true };
        });

        api.MapGet("/me/expertise", (ClaimsPrincipal user, Db db) => db.Query("""
            SELECT he.area_id, ra.name, he.level
            FROM has_expertise he
            JOIN research_area ra ON ra.area_id = he.area_id
            WHERE he.researcher_id = @uid
            ORDER BY ra.name
            """, new { uid = user.Uid() }));

        api.MapPut("/me/expertise", async (JsonElement b, ClaimsPrincipal user, Db db) =>
        {
            user.RequireResearcher();
            var uid = user.Uid();
            await using var s = await db.Begin();
            await s.Exec("DELETE FROM has_expertise WHERE researcher_id = @uid", new { uid });
            foreach (var a in b.Arr("areas"))
            {
                await s.Exec("""
                    INSERT INTO has_expertise (researcher_id, area_id, level)
                    VALUES (@uid, @area_id, @level)
                    """, new
                {
                    uid,
                    area_id = a.ReqInt("area_id"),
                    level = (a.Str("level") ?? "familiar").OneOf("expertise level", "familiar", "experienced", "expert"),
                });
            }
            await s.Commit();
            return new { ok = true };
        });

        // LOG-2  Dashboard after login: the researcher's role in each conference
        // (extended with each conference's phase so the dashboard can offer the right actions)
        api.MapGet("/me/conferences", (ClaimsPrincipal user, Db db) => MyConferences(db, user.Uid()));

        api.MapGet("/dashboard", async (ClaimsPrincipal user, Db db) =>
        {
            var uid = user.Uid();
            var roles = await MyConferences(db, uid);
            var counts = await db.One("""
                SELECT
                  (SELECT COUNT(*) FROM invites WHERE researcher_id = @uid AND status = 'pending') AS pending_invitations,
                  (SELECT COUNT(*)
                     FROM assigns a
                     JOIN paper p ON p.paper_id = a.paper_id
                     JOIN conference c ON c.conf_id = p.conf_id
                     LEFT JOIN review r ON r.reviewer_id = a.reviewer_id AND r.paper_id = a.paper_id
                    WHERE a.reviewer_id = @uid AND c.phase = 'reviewing'
                      AND COALESCE(r.status, 'draft') = 'draft') AS reviews_to_do,
                  (SELECT COUNT(*) FROM writes WHERE author_id = @uid) AS my_papers,
                  (SELECT COUNT(*) FROM oversees WHERE area_chair_id = @uid) AS papers_overseen,
                  (SELECT COUNT(*) FROM publication_record WHERE researcher_id = @uid AND verified_at IS NULL) AS unverified_publications
                """, new { uid });
            return new { conferences = roles, counts };
        });
    }

    private static Task<List<Row>> MyConferences(Db db, int uid) => db.Query("""
        SELECT x.conf_id, x.acronym, x.year, x.role, c.name, c.phase, c.location, c.start_date, c.end_date
        FROM (
            SELECT c.conf_id, c.acronym, c.year, 'program chair' AS role
            FROM chairs ch JOIN conference c ON c.conf_id = ch.conf_id
            WHERE ch.chair_id = @uid
            UNION
            SELECT c.conf_id, c.acronym, c.year, 'area chair'
            FROM ac_for af JOIN conference c ON c.conf_id = af.conf_id
            WHERE af.area_chair_id = @uid
            UNION
            SELECT c.conf_id, c.acronym, c.year, 'reviewer'
            FROM reviews_for rf JOIN conference c ON c.conf_id = rf.conf_id
            WHERE rf.reviewer_id = @uid
            UNION
            SELECT c.conf_id, c.acronym, c.year, 'author'
            FROM writes w JOIN paper p ON p.paper_id = w.paper_id JOIN conference c ON c.conf_id = p.conf_id
            WHERE w.author_id = @uid
        ) x
        JOIN conference c ON c.conf_id = x.conf_id
        ORDER BY x.year DESC, x.acronym, FIELD(x.role, 'program chair', 'area chair', 'reviewer', 'author')
        """, new { uid });
}
