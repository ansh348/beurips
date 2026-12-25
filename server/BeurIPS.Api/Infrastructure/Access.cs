namespace BeurIPS.Api.Infrastructure;

/// <summary>The life cycle of a conference (conference.phase), in order.</summary>
public static class Phases
{
    public static readonly string[] Order =
        ["setup", "submission", "bidding", "reviewing", "rebuttal", "discussion", "decision", "camera_ready", "program", "completed"];

    public static int Index(string phase) => Array.IndexOf(Order, phase);
    public static bool AtLeast(string phase, string min) => Index(phase) >= Index(min);
    public static bool Between(string phase, string from, string to) => Index(phase) >= Index(from) && Index(phase) <= Index(to);
    public static string? Next(string phase) => Index(phase) is var i && i >= 0 && i < Order.Length - 1 ? Order[i + 1] : null;

    /// <summary>Decisions are released to authors from the camera-ready phase on (query F1).</summary>
    public static bool DecisionsReleased(string phase) => AtLeast(phase, "camera_ready");
}

/// <summary>
/// "Every request checks the user's role in that conference" (Design Report, Section 5).
/// </summary>
public sealed class Access(Db db)
{
    public async Task<Row> Conference(int confId) =>
        await db.One("SELECT * FROM conference WHERE conf_id = @conf_id", new { conf_id = confId })
        ?? throw ApiError.NotFound("No such conference.");

    public Task<bool> IsChair(int uid, int confId) =>
        db.Exists("SELECT 1 FROM chairs WHERE chair_id = @uid AND conf_id = @conf_id", new { uid, conf_id = confId });

    public async Task RequireChair(int uid, int confId)
    {
        if (!await IsChair(uid, confId))
            throw ApiError.Forbidden("Only the program chairs of this conference can do this.");
    }

    public Task<bool> IsReviewerOf(int uid, int confId) =>
        db.Exists("SELECT 1 FROM reviews_for WHERE reviewer_id = @uid AND conf_id = @conf_id", new { uid, conf_id = confId });

    /// <summary>A paper with the conference fields that the checks need.</summary>
    public async Task<Row> Paper(int paperId) =>
        await db.One("""
            SELECT p.*, t.name AS track, c.acronym, c.year, c.phase, c.review_mode,
                   c.review_deadline, c.camera_ready_deadline, c.min_reviewers_per_paper,
                   COALESCE(t.submission_deadline, c.submission_deadline) AS deadline
            FROM paper p
            JOIN track t      ON t.conf_id = p.conf_id AND t.track_no = p.track_no
            JOIN conference c ON c.conf_id = p.conf_id
            WHERE p.paper_id = @paper_id
            """, new { paper_id = paperId })
        ?? throw ApiError.NotFound("No such paper.");

    public Task<bool> IsAuthor(int uid, int paperId) =>
        db.Exists("SELECT 1 FROM writes WHERE paper_id = @paper_id AND author_id = @uid", new { uid, paper_id = paperId });

    public Task<bool> IsAssigned(int uid, int paperId) =>
        db.Exists("SELECT 1 FROM assigns WHERE paper_id = @paper_id AND reviewer_id = @uid", new { uid, paper_id = paperId });

    public Task<bool> IsPaperAreaChair(int uid, int paperId) =>
        db.Exists("SELECT 1 FROM oversees WHERE paper_id = @paper_id AND area_chair_id = @uid", new { uid, paper_id = paperId });

    /// <summary>The paper, if the user chairs its conference and is not one of its authors: a chair
    /// never handles their own paper (scheduling an accepted one is the exception, ownAllowed).</summary>
    public async Task<Row> ChairPaper(int uid, int paperId, bool ownAllowed = false)
    {
        var paper = await Paper(paperId);
        await RequireChair(uid, paper.Int("conf_id"));
        if (!ownAllowed) await RequireNotAuthor(uid, paperId);
        return paper;
    }

    public async Task RequireNotAuthor(int uid, int paperId)
    {
        if (await IsAuthor(uid, paperId))
            throw ApiError.Forbidden("You are an author of this paper, so another program chair has to handle it.");
    }

    /// <summary>The paper, if the user chairs its conference or is its area chair.</summary>
    public async Task<(Row Paper, bool IsChair)> ChairOrAreaChairPaper(int uid, int paperId)
    {
        var paper = await Paper(paperId);
        await RequireNotAuthor(uid, paperId);
        if (await IsChair(uid, paper.Int("conf_id"))) return (paper, true);
        if (await IsPaperAreaChair(uid, paperId)) return (paper, false);
        throw ApiError.Forbidden("Only the program chairs and the paper's area chair can see this.");
    }
}
