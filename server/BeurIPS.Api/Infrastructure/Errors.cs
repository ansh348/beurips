using System.Text.RegularExpressions;
using MySqlConnector;

namespace BeurIPS.Api.Infrastructure;

/// <summary>An error the page shows to the user, with an HTTP status.</summary>
public sealed class ApiError(int status, string message) : Exception(message)
{
    public int Status { get; } = status;

    public static ApiError BadRequest(string m) => new(400, m);
    public static ApiError Forbidden(string m = "You are not allowed to do this.") => new(403, m);
    public static ApiError NotFound(string m = "Not found.") => new(404, m);
    public static ApiError Conflict(string m) => new(409, m);
}

/// <summary>
/// Turns exceptions into JSON { error } responses. Trigger errors (SQLSTATE 45000) carry
/// their own message; violated CHECK constraints are named in db/01_schema.sql and get a
/// readable message here.
/// </summary>
public static class ErrorHandling
{
    private static readonly Dictionary<string, string> CheckMessages = new(StringComparer.OrdinalIgnoreCase)
    {
        ["users_email_valid"] = "Please enter a valid e-mail address.",
        ["users_status_valid"] = "Unknown account status.",
        ["deadlines_in_order"] = "The deadlines must come in this order: submission < reviews ≤ rebuttal start < rebuttal end ≤ decisions < camera-ready, and the camera-ready deadline must be on or before the first day of the conference.",
        ["conf_dates_in_order"] = "The conference cannot end before it starts.",
        ["approval_before_opening"] = "The conference cannot open before an administrator approves it.",
        ["conf_eligibility_valid"] = "Eligibility rules must not be negative, and the minimum review quality must be between 0 and 3.",
        ["conf_limits_valid"] = "The limits (submissions per author, papers per reviewer, reviewers per paper) must be at least 1.",
        ["conf_review_mode_valid"] = "Review mode must be single-blind or double-blind.",
        ["review_complete_to_submit"] = "A review needs a summary, an overall rating and a confidence before it can be submitted.",
        ["overall_rating_range"] = "The overall rating must be between 1 and 6.",
        ["confidence_range"] = "Confidence must be between 1 and 5.",
        ["only_accepted_get_type"] = "Only accepted papers get a presentation type.",
        ["only_accepted_in_program"] = "Only accepted papers can be placed in the program.",
        ["verification_recorded_fully"] = "A verification must record both the administrator and the time.",
        ["publication_year_valid"] = "The publication year must be between 1950 and 2100.",
        ["valid_score_range"] = "A criterion's minimum score must be lower than its maximum score.",
        ["review_quality_scale"] = "A quality rating is 1 (poor), 2 (good) or 3 (excellent).",
        ["version_is_pdf"] = "Only PDF files can be uploaded.",
        ["session_times_in_order"] = "A session must end after it starts.",
        ["session_type_valid"] = "Unknown session type.",
        ["bid_level_valid"] = "Unknown bid level.",
        ["reviews_for_load_positive"] = "The maximum load must be at least 1.",
        ["invite_load_positive"] = "The maximum load must be at least 1.",
        ["invite_role_valid"] = "An invitation is for a reviewer or an area chair.",
        ["expertise_level_valid"] = "Expertise is familiar, experienced or expert.",
        ["recommendation_valid"] = "Unknown recommendation.",
        ["room_type_valid"] = "Unknown room type.",
        ["post_visibility_valid"] = "Unknown visibility.",
    };

    private static readonly Dictionary<string, string> DuplicateMessages = new(StringComparer.OrdinalIgnoreCase)
    {
        ["users.email"] = "An account with this e-mail address already exists.",
        ["researcher.orcid"] = "Another researcher already uses this ORCID iD.",
        ["conference.acronym"] = "A conference with this acronym and year already exists.",
        ["track.conf_id"] = "This conference already has a track with that name.",
        ["review_criterion.conf_id"] = "This conference already has a criterion with that name.",
        ["writes.PRIMARY"] = "This researcher is already an author of the paper.",
        ["paper.session_id"] = "That slot in the session is already taken.",
        ["publication_record.researcher_id"] = "You already listed a publication with this DOI.",
        ["invites.PRIMARY"] = "This researcher has already been invited to that track.",
        ["chairs.PRIMARY"] = "This researcher is already a chair of the conference.",
        ["reviews_for.PRIMARY"] = "This researcher is already on the track's committee.",
        ["ac_for.PRIMARY"] = "This researcher is already an area chair of the track.",
        ["assigns.PRIMARY"] = "This reviewer is already assigned to the paper.",
        ["research_area.name"] = "That research area already exists.",
        ["department.PRIMARY"] = "That department code already exists.",
        ["department.name"] = "A department with that name already exists.",
        ["building.PRIMARY"] = "That building code already exists.",
        ["room.PRIMARY"] = "That room already exists.",
    };

    public static void UseApiErrors(this WebApplication app)
    {
        app.Use(async (ctx, next) =>
        {
            try
            {
                await next();
            }
            catch (ApiError e)
            {
                await Write(ctx, e.Status, e.Message);
            }
            catch (MySqlException e)
            {
                var (status, message) = Translate(e);
                if (status >= 500) app.Logger.LogError(e, "Database error");
                await Write(ctx, status, message);
            }
            catch (BadHttpRequestException e)
            {
                await Write(ctx, 400, e.Message);
            }
            catch (System.Text.Json.JsonException)
            {
                await Write(ctx, 400, "The request body is not valid JSON.");
            }
        });
    }

    public static (int, string) Translate(MySqlException e)
    {
        if (e.SqlState == "45000") return (400, e.Message);
        switch (e.Number)
        {
            case 3819: // check constraint violated
            {
                var m = Regex.Match(e.Message, "Check constraint '([^']+)'");
                var name = m.Success ? m.Groups[1].Value : "";
                return (400, CheckMessages.TryGetValue(name, out var msg) ? msg : $"A rule of the database was broken ({name}).");
            }
            case 1062: // duplicate key
            {
                var m = Regex.Match(e.Message, "for key '([^']+)'");
                var key = m.Success ? m.Groups[1].Value : "";
                return (409, DuplicateMessages.TryGetValue(key, out var msg) ? msg : "This record already exists.");
            }
            case 1451: return (409, "It is still in use, so it cannot be deleted.");
            case 1452: return (400, "A record it refers to does not exist.");
            case 1048:
            {
                var m = Regex.Match(e.Message, "Column '([^']+)'");
                return (400, $"Missing a required value{(m.Success ? $": {m.Groups[1].Value.Replace('_', ' ')}" : "")}.");
            }
            case 1406:
            {
                var m = Regex.Match(e.Message, "column '([^']+)'");
                return (400, $"A value is too long{(m.Success ? $": {m.Groups[1].Value.Replace('_', ' ')}" : "")}.");
            }
            case 1292:
            case 1366:
                return (400, "A value has the wrong format.");
            default:
                return (500, "The database could not complete the request.");
        }
    }

    private static async Task Write(HttpContext ctx, int status, string message)
    {
        if (ctx.Response.HasStarted) return;
        ctx.Response.Clear();
        ctx.Response.StatusCode = status;
        await ctx.Response.WriteAsJsonAsync(new { error = message });
    }
}
