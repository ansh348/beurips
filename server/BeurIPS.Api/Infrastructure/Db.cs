using System.Collections;
using System.Reflection;
using System.Text.RegularExpressions;
using MySqlConnector;

namespace BeurIPS.Api.Infrastructure;

/// <summary>One result row: column name to value, with DBNull turned into null.</summary>
public sealed class Row : Dictionary<string, object?>
{
    public Row() : base(StringComparer.OrdinalIgnoreCase) { }

    public int Int(string key) => Convert.ToInt32(this[key]);
    public int? IntOrNull(string key) => this[key] is null ? null : Convert.ToInt32(this[key]);
    public long Long(string key) => Convert.ToInt64(this[key]);
    public string Str(string key) => Convert.ToString(this[key]) ?? "";
    public string? StrOrNull(string key) => this[key] is null ? null : Convert.ToString(this[key]);
    public bool Bool(string key) => this[key] switch
    {
        null => false,
        bool b => b,
        _ => Convert.ToInt64(this[key]) != 0,
    };
}

/// <summary>
/// Runs raw, parameterised SQL (Design Report, Section 5: no ORM). Parameters are written
/// as @name in the SQL and passed as an anonymous object, e.g. new { user_id = 3 }.
/// A parameter whose value is a list is expanded for IN (@ids).
/// </summary>
public sealed class Db(string connectionString)
{
    public async Task<Sql> Open(bool transaction = false)
    {
        var conn = new MySqlConnection(connectionString);
        await conn.OpenAsync();
        var tx = transaction ? await conn.BeginTransactionAsync() : null;
        return new Sql(conn, tx);
    }

    public Task<Sql> Begin() => Open(transaction: true);

    public async Task<List<Row>> Query(string sql, object? args = null)
    {
        await using var s = await Open();
        return await s.Query(sql, args);
    }

    public async Task<Row?> One(string sql, object? args = null)
    {
        await using var s = await Open();
        return await s.One(sql, args);
    }

    public async Task<object?> Scalar(string sql, object? args = null)
    {
        await using var s = await Open();
        return await s.Scalar(sql, args);
    }

    public async Task<bool> Exists(string sql, object? args = null) => await Scalar(sql, args) is not null;

    public async Task<int> Exec(string sql, object? args = null)
    {
        await using var s = await Open();
        return await s.Exec(sql, args);
    }
}

public sealed class Sql(MySqlConnection conn, MySqlTransaction? tx) : IAsyncDisposable
{
    private bool _committed;

    public async Task<List<Row>> Query(string sql, object? args = null)
    {
        await using var cmd = Command(sql, args);
        await using var reader = await cmd.ExecuteReaderAsync();
        var rows = new List<Row>();
        while (await reader.ReadAsync())
        {
            var row = new Row();
            for (var i = 0; i < reader.FieldCount; i++)
                row[reader.GetName(i)] = reader.IsDBNull(i) ? null : reader.GetValue(i);
            rows.Add(row);
        }
        return rows;
    }

    public async Task<Row?> One(string sql, object? args = null) => (await Query(sql, args)).FirstOrDefault();

    public async Task<object?> Scalar(string sql, object? args = null)
    {
        await using var cmd = Command(sql, args);
        var value = await cmd.ExecuteScalarAsync();
        return value is DBNull ? null : value;
    }

    public async Task<bool> Exists(string sql, object? args = null) => await Scalar(sql, args) is not null;

    /// <summary>Runs a statement and returns the number of affected rows.</summary>
    public async Task<int> Exec(string sql, object? args = null)
    {
        await using var cmd = Command(sql, args);
        return await cmd.ExecuteNonQueryAsync();
    }

    /// <summary>Runs an INSERT and returns LAST_INSERT_ID().</summary>
    public async Task<long> Insert(string sql, object? args = null)
    {
        await using var cmd = Command(sql, args);
        await cmd.ExecuteNonQueryAsync();
        return cmd.LastInsertedId;
    }

    public async Task Commit()
    {
        if (tx is null) return;
        await tx.CommitAsync();
        _committed = true;
    }

    public async ValueTask DisposeAsync()
    {
        if (tx is not null)
        {
            if (!_committed)
            {
                try { await tx.RollbackAsync(); } catch { /* the connection may already be broken */ }
            }
            await tx.DisposeAsync();
        }
        await conn.DisposeAsync();
    }

    private MySqlCommand Command(string sql, object? args)
    {
        var cmd = new MySqlCommand { Connection = conn, Transaction = tx };
        foreach (var (name, value) in Parameters(args))
        {
            if (value is IEnumerable list and not string and not byte[])
            {
                var items = list.Cast<object?>().ToList();
                if (items.Count == 0)
                {
                    sql = Regex.Replace(sql, $@"@{name}\b", "NULL");
                    continue;
                }
                var names = items.Select((_, i) => $"@{name}__{i}").ToList();
                sql = Regex.Replace(sql, $@"@{name}\b", string.Join(", ", names));
                for (var i = 0; i < items.Count; i++)
                    cmd.Parameters.AddWithValue(names[i], items[i] ?? DBNull.Value);
            }
            else
            {
                cmd.Parameters.AddWithValue("@" + name, value ?? DBNull.Value);
            }
        }
        cmd.CommandText = sql;
        return cmd;
    }

    private static IEnumerable<(string, object?)> Parameters(object? args)
    {
        switch (args)
        {
            case null:
                yield break;
            case IDictionary<string, object?> dict:
                foreach (var (k, v) in dict) yield return (k, v);
                yield break;
            default:
                foreach (var p in args.GetType().GetProperties(BindingFlags.Public | BindingFlags.Instance))
                    yield return (p.Name, p.GetValue(args));
                yield break;
        }
    }
}
