using System.Globalization;
using System.Text.Json;

namespace BeurIPS.Api.Infrastructure;

/// <summary>Reads fields of a JSON request body, with 400 errors for missing or malformed values.</summary>
public static class Body
{
    private static JsonElement? Get(JsonElement body, string name)
    {
        if (body.ValueKind != JsonValueKind.Object) throw ApiError.BadRequest("Expected a JSON object.");
        return body.TryGetProperty(name, out var v) && v.ValueKind is not (JsonValueKind.Null or JsonValueKind.Undefined) ? v : null;
    }

    private static string Label(string name) => name.Replace('_', ' ');

    /// <summary>Optional string; blank becomes null.</summary>
    public static string? Str(this JsonElement body, string name)
    {
        var v = Get(body, name);
        if (v is null) return null;
        var s = v.Value.ValueKind == JsonValueKind.String ? v.Value.GetString() : v.Value.GetRawText();
        s = s?.Trim();
        return string.IsNullOrEmpty(s) ? null : s;
    }

    public static string ReqStr(this JsonElement body, string name) =>
        body.Str(name) ?? throw ApiError.BadRequest($"Please fill in the {Label(name)}.");

    public static int? Int(this JsonElement body, string name)
    {
        var v = Get(body, name);
        if (v is null) return null;
        if (v.Value.ValueKind == JsonValueKind.Number && v.Value.TryGetInt32(out var i)) return i;
        if (v.Value.ValueKind == JsonValueKind.String)
        {
            var s = v.Value.GetString();
            if (string.IsNullOrWhiteSpace(s)) return null;
            if (int.TryParse(s, NumberStyles.Integer, CultureInfo.InvariantCulture, out i)) return i;
        }
        throw ApiError.BadRequest($"The {Label(name)} must be a whole number.");
    }

    public static int ReqInt(this JsonElement body, string name) =>
        body.Int(name) ?? throw ApiError.BadRequest($"Please fill in the {Label(name)}.");

    public static decimal? Dec(this JsonElement body, string name)
    {
        var v = Get(body, name);
        if (v is null) return null;
        if (v.Value.ValueKind == JsonValueKind.Number) return v.Value.GetDecimal();
        if (v.Value.ValueKind == JsonValueKind.String)
        {
            var s = v.Value.GetString();
            if (string.IsNullOrWhiteSpace(s)) return null;
            if (decimal.TryParse(s, NumberStyles.Number, CultureInfo.InvariantCulture, out var d)) return d;
        }
        throw ApiError.BadRequest($"The {Label(name)} must be a number.");
    }

    public static bool Bool(this JsonElement body, string name)
    {
        var v = Get(body, name);
        return v is not null && v.Value.ValueKind switch
        {
            JsonValueKind.True => true,
            JsonValueKind.False => false,
            JsonValueKind.String => v.Value.GetString() is "true" or "1" or "on",
            JsonValueKind.Number => v.Value.GetInt32() != 0,
            _ => false,
        };
    }

    /// <summary>Optional date-time, given as an ISO string ("2027-03-01T23:59").</summary>
    public static DateTime? Date(this JsonElement body, string name)
    {
        var s = body.Str(name);
        if (s is null) return null;
        if (DateTime.TryParse(s, CultureInfo.InvariantCulture, DateTimeStyles.None, out var d)) return d;
        throw ApiError.BadRequest($"The {Label(name)} is not a valid date.");
    }

    public static DateTime ReqDate(this JsonElement body, string name) =>
        body.Date(name) ?? throw ApiError.BadRequest($"Please fill in the {Label(name)}.");

    public static List<JsonElement> Arr(this JsonElement body, string name)
    {
        var v = Get(body, name);
        if (v is null) return [];
        if (v.Value.ValueKind != JsonValueKind.Array) throw ApiError.BadRequest($"The {Label(name)} must be a list.");
        return v.Value.EnumerateArray().ToList();
    }

    public static List<int> IntList(this JsonElement body, string name) =>
        body.Arr(name).Select(e => e.ValueKind == JsonValueKind.Number ? e.GetInt32() : int.Parse(e.GetString()!)).ToList();

    public static string OneOf(this string? value, string label, params string[] allowed)
    {
        if (value is null || !allowed.Contains(value))
            throw ApiError.BadRequest($"The {label} must be one of: {string.Join(", ", allowed)}.");
        return value;
    }
}
