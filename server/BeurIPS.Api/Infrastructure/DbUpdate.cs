using System.Text.RegularExpressions;

namespace BeurIPS.Api.Infrastructure;

/// <summary>
/// Creates the views and triggers of db/02_views.sql and db/03_triggers.sql that the database does not have
/// yet, when the API starts. It only adds: nothing is dropped or replaced, and no data is touched. A view or
/// trigger whose definition changed is replaced by scripts/db-upgrade.ps1 instead.
/// </summary>
public static class DbUpdate
{
    private const RegexOptions Lines = RegexOptions.Multiline | RegexOptions.Singleline;

    public static async Task AddMissing(Db db, ILogger log)
    {
        try
        {
            var existing = (await db.Query("""
                SELECT table_name AS name FROM information_schema.views WHERE table_schema = DATABASE()
                UNION ALL
                SELECT trigger_name FROM information_schema.triggers WHERE trigger_schema = DATABASE()
                """)).Select(r => r.Str("name")).ToHashSet(StringComparer.OrdinalIgnoreCase);

            var statements = Regex.Matches(Script("02_views.sql"), @"^CREATE VIEW (\w+).*?;[ \t]*\r?$", Lines)
                .Concat(Regex.Matches(Script("03_triggers.sql"), @"^CREATE TRIGGER (\w+).*?^END(?= //)", Lines));
            foreach (var s in statements)
            {
                var name = s.Groups[1].Value;
                if (existing.Contains(name)) continue;
                await db.Exec(s.Value);
                log.LogInformation("Added {Name} to the database", name);
            }
        }
        catch (Exception e)
        {
            log.LogError(e, "Could not add the missing views and triggers. Run scripts/db-upgrade.ps1.");
        }
    }

    private static string Script(string file)
    {
        using var reader = new StreamReader(typeof(DbUpdate).Assembly.GetManifestResourceStream(file)
            ?? throw new InvalidOperationException($"{file} is not in the build."));
        return reader.ReadToEnd();
    }
}
