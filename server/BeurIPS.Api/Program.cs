using System.Text.Json.Serialization;
using BeurIPS.Api.Endpoints;
using BeurIPS.Api.Infrastructure;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.IdentityModel.Tokens;

var builder = WebApplication.CreateBuilder(args);
var config = builder.Configuration;

var connectionString = config.GetConnectionString("Default")
    ?? throw new InvalidOperationException("Set ConnectionStrings:Default (or the ConnectionStrings__Default environment variable).");
var jwtKey = config["Jwt:Key"];
if (string.IsNullOrEmpty(jwtKey) || jwtKey.Length < 32)
    throw new InvalidOperationException("Set Jwt:Key to a secret of at least 32 characters.");
var storageRoot = Path.GetFullPath(config["Storage:Path"] ?? "storage", builder.Environment.ContentRootPath);

var tokens = new TokenService(jwtKey, TimeSpan.FromHours(12));
builder.Services.AddSingleton(new Db(connectionString));
builder.Services.AddSingleton<Access>();
builder.Services.AddSingleton(tokens);
builder.Services.AddSingleton(new Storage(storageRoot));

builder.Services.ConfigureHttpJsonOptions(o =>
{
    o.SerializerOptions.PropertyNamingPolicy = null;   // keep the SQL column names (snake_case)
    o.SerializerOptions.DefaultIgnoreCondition = JsonIgnoreCondition.Never;
});
builder.Services.Configure<Microsoft.AspNetCore.Http.Features.FormOptions>(o => o.MultipartBodyLengthLimit = Storage.MaxBytes + 1024 * 1024);

builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(o =>
{
    o.MapInboundClaims = false;
    o.TokenValidationParameters = new TokenValidationParameters
    {
        ValidateIssuer = false,
        ValidateAudience = false,
        ValidateIssuerSigningKey = true,
        IssuerSigningKey = tokens.SigningKey,
        ClockSkew = TimeSpan.FromMinutes(1),
    };
    o.Events = new JwtBearerEvents
    {
        // a suspended account loses access at once, not when its token expires
        OnTokenValidated = async ctx =>
        {
            var db = ctx.HttpContext.RequestServices.GetRequiredService<Db>();
            if (!int.TryParse(ctx.Principal?.FindFirst("uid")?.Value, out var uid)
                || !await db.Exists("SELECT 1 FROM users WHERE user_id = @uid AND account_status = 'active'", new { uid }))
                ctx.Fail("This account is not active.");
        },
        OnChallenge = async ctx =>
        {
            ctx.HandleResponse();
            ctx.Response.StatusCode = 401;
            await ctx.Response.WriteAsJsonAsync(new { error = "Please log in." });
        },
    };
});
builder.Services.AddAuthorization();

var app = builder.Build();

app.UseApiErrors();
app.UseDefaultFiles();
app.UseStaticFiles();
app.UseAuthentication();
app.UseAuthorization();

var api = app.MapGroup("/api");
api.MapGet("/health", async (Db db) => new { ok = true, database = await db.Scalar("SELECT DATABASE()") });
AccountEndpoints.MapPublic(api);
ProceedingsEndpoints.Map(api);

var secured = api.MapGroup("").RequireAuthorization();
AccountEndpoints.Map(secured);
AdminEndpoints.Map(secured);
ConferenceEndpoints.Map(secured);
PaperEndpoints.Map(secured);
ReviewEndpoints.Map(secured);
TrackRecordEndpoints.Map(secured);
ForumEndpoints.Map(secured);

// Unknown /api routes are 404s; every other path is a page of the React app.
api.MapFallback(() => Results.Json(new { error = "Unknown API route." }, statusCode: 404));
app.MapFallbackToFile("index.html");

await DbUpdate.AddMissing(app.Services.GetRequiredService<Db>(), app.Logger);

app.Run();
