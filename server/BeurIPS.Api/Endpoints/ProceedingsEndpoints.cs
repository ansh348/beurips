using BeurIPS.Api.Infrastructure;

namespace BeurIPS.Api.Endpoints;

/// <summary>What guests may read without logging in (FR3 of the proposal): the programs and the accepted
/// papers of conferences whose program is published. No reviews, scores or e-mail addresses.</summary>
public static class ProceedingsEndpoints
{
    public static void Map(RouteGroupBuilder api)
    {
        api.MapGet("/public/venues", (Db db) => db.Query("""
            SELECT c.conf_id, c.acronym, c.year, c.name, c.location, c.start_date, c.end_date, c.phase,
                   (SELECT COUNT(*) FROM paper p WHERE p.conf_id = c.conf_id AND p.status = 'accepted') AS papers
            FROM conference c
            WHERE c.phase IN ('program', 'completed')
            ORDER BY c.year DESC, c.acronym
            """));

        api.MapGet("/public/venues/{confId:int}/program", async (int confId, Db db) =>
        {
            if (!await db.Exists("SELECT 1 FROM conference WHERE conf_id = @conf_id AND phase IN ('program', 'completed')", new { conf_id = confId }))
                throw ApiError.NotFound("The program of this conference has not been published yet.");
            return await ConferenceEndpoints.Sessions(db, confId);
        });

        // Accepted papers by title, author, keyword, track or year; every filter is optional
        api.MapGet("/public/papers", (string? q, int? conf_id, int? year, Db db) => db.Query("""
            SELECT p.paper_id, p.title, p.abstract, p.presentation_type, t.name AS track, c.conf_id, c.acronym, c.year,
                   (SELECT GROUP_CONCAT(CONCAT(u.first_name, ' ', u.last_name) ORDER BY w.author_order SEPARATOR ', ')
                      FROM writes w JOIN users u ON u.user_id = w.author_id WHERE w.paper_id = p.paper_id) AS authors,
                   (SELECT GROUP_CONCAT(k.keyword ORDER BY k.keyword SEPARATOR ', ')
                      FROM paper_keyword k WHERE k.paper_id = p.paper_id) AS keywords
            FROM paper p
            JOIN conference c ON c.conf_id = p.conf_id
            JOIN track t      ON t.conf_id = p.conf_id AND t.track_no = p.track_no
            WHERE p.status = 'accepted'
              AND c.phase IN ('program', 'completed')
              AND (@conf_id IS NULL OR c.conf_id = @conf_id)
              AND (@year IS NULL OR c.year = @year)
              AND (@q IS NULL
                   OR p.title LIKE CONCAT('%', @q, '%')
                   OR t.name  LIKE CONCAT('%', @q, '%')
                   OR EXISTS (SELECT 1 FROM paper_keyword k WHERE k.paper_id = p.paper_id AND k.keyword LIKE CONCAT('%', @q, '%'))
                   OR EXISTS (SELECT 1 FROM writes w JOIN users u ON u.user_id = w.author_id
                               WHERE w.paper_id = p.paper_id AND CONCAT(u.first_name, ' ', u.last_name) LIKE CONCAT('%', @q, '%')))
            ORDER BY c.year DESC, c.acronym, p.title
            LIMIT 200
            """, new { q = string.IsNullOrWhiteSpace(q) ? null : q.Trim(), conf_id, year }));
    }
}
