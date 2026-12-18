using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using Microsoft.IdentityModel.Tokens;

namespace BeurIPS.Api.Infrastructure;

public sealed class TokenService(string key, TimeSpan lifetime)
{
    public SymmetricSecurityKey SigningKey { get; } = new(Encoding.UTF8.GetBytes(key));

    public string Issue(int userId, string userType, string name)
    {
        var token = new JwtSecurityToken(
            claims:
            [
                new Claim("uid", userId.ToString()),
                new Claim("type", userType),
                new Claim("name", name),
            ],
            expires: DateTime.UtcNow.Add(lifetime),
            signingCredentials: new SigningCredentials(SigningKey, SecurityAlgorithms.HmacSha256));
        return new JwtSecurityTokenHandler().WriteToken(token);
    }
}

public static class UserExtensions
{
    /// <summary>The logged-in user's id (:user_id in the Design Report's queries).</summary>
    public static int Uid(this ClaimsPrincipal user) =>
        int.TryParse(user.FindFirstValue("uid"), out var id) ? id : throw ApiError.Forbidden("Please log in.");

    public static bool IsAdmin(this ClaimsPrincipal user) => user.FindFirstValue("type") == "admin";

    public static void RequireAdmin(this ClaimsPrincipal user)
    {
        if (!user.IsAdmin()) throw ApiError.Forbidden("Only administrators can do this.");
    }

    public static void RequireResearcher(this ClaimsPrincipal user)
    {
        if (user.IsAdmin()) throw ApiError.Forbidden("Administrator accounts cannot do this; log in as a researcher.");
    }
}

public static class Passwords
{
    public static string Hash(string password) => BCrypt.Net.BCrypt.HashPassword(password, workFactor: 10);

    public static bool Verify(string password, string hash)
    {
        try { return BCrypt.Net.BCrypt.Verify(password, hash); }
        catch (BCrypt.Net.SaltParseException) { return false; }
    }

    public static void CheckStrength(string password)
    {
        if (password.Length < 8) throw ApiError.BadRequest("The password must be at least 8 characters long.");
    }
}
