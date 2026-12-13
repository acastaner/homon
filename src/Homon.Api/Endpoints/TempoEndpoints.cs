using Homon.Api.Authentication;
using Homon.Domain.Tempo;
using Homon.Infrastructure.Persistence;
using Homon.Infrastructure.Tempo;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;

namespace Homon.Api.Endpoints;

/// <summary>
/// The Tempo module, under <c>/tempo</c>: today's and tomorrow's Tempo day for readers, and the
/// settings and Fetch now for the administrator. See <c>Homon.Domain/Tempo/README.md</c> for the
/// terms and docs/ARCHITECTURE.md §3.33 for the decisions.
/// </summary>
/// <remarks>
/// <c>GET /tempo</c> is <see cref="HomonPolicies.Reader"/>; everything else is
/// <see cref="HomonPolicies.Administrator"/>, session only, and takes <c>application/json</c>
/// (the CSRF guard). Every boundary a reader sees (the 06:00 Paris spans, the 18:00 cutoff, now)
/// is computed here, so the browser does no time-zone arithmetic.
/// </remarks>
internal static class TempoEndpoints
{
    /// <summary>
    /// Paris time at which an unannounced tomorrow stops being "not announced yet" and becomes
    /// "Unknown". The same boundary as the poller's window end (<c>TempoPoller.WindowEnd</c>).
    /// </summary>
    private static readonly TimeOnly UnknownCutoff = new(18, 0);

    internal static RouteGroupBuilder MapTempoEndpoints(this RouteGroupBuilder parent)
    {
        ArgumentNullException.ThrowIfNull(parent);

        var group = parent.MapGroup("/tempo");

        group.MapGet("/", GetTempoAsync)
            .RequireAuthorization(HomonPolicies.Reader)
            .WithName("GetTempo")
            .WithSummary("Today's and tomorrow's Tempo day, the season's counts and the server's now. 204 while the module is off; 503 when nothing is stored for today.")
            .ProducesProblem(StatusCodes.Status503ServiceUnavailable);

        group.MapGet("/settings", GetSettingsAsync)
            .RequireAuthorization(HomonPolicies.Administrator)
            .WithName("GetTempoSettings")
            .WithSummary("The Tempo settings and the last fetch. Always 200: a fresh database reports the defaults (off, Red and White).");

        group.MapPut("/settings", SaveSettingsAsync)
            .RequireAuthorization(HomonPolicies.Administrator)
            .WithName("SaveTempoSettings")
            .WithSummary("Replaces the Tempo settings. Switching the module on fetches before answering; a failed fetch does not fail the save.");

        // A problem result and a bare status code carry no metadata, so the 409s and the 415 are
        // declared here or the OpenAPI contract would omit them (as ProbeEndpoints' Poll now does).
        group.MapPost("/fetch", FetchNowAsync)
            .RequireAuthorization(HomonPolicies.Administrator)
            .WithName("FetchTempo")
            .WithSummary("Fetches the Tempo days now and returns the last fetch. Waits for the fetch, up to 30 seconds.")
            .WithDescription(
                "Runs the same fetch the poller runs. Takes no body but requires Content-Type: application/json. "
                + "409 when the module is off or a fetch is already running.")
            .ProducesProblem(StatusCodes.Status409Conflict)
            .Produces(StatusCodes.Status415UnsupportedMediaType);

        return group;
    }

    private static async Task<IResult> GetTempoAsync(
        HomonDbContext database,
        TempoFetcher fetcher,
        TimeProvider timeProvider,
        CancellationToken cancellationToken)
    {
        var settings = await ReadSettingsAsync(database, cancellationToken);
        if (!settings.IsEnabled)
        {
            // Off is not an error: the dashboard leaves Tempo out entirely (§3.33).
            return TypedResults.NoContent();
        }

        var now = timeProvider.GetUtcNow();
        var today = TempoCalendar.DayInForce(now);
        var tomorrow = today.AddDays(1);

        var rows = await database.TempoDays
            .AsNoTracking()
            .Where(d => d.Date == today || d.Date == tomorrow)
            .ToDictionaryAsync(d => d.Date, d => d.Colour, cancellationToken);

        // Nothing usable for the Tempo day in force: a provider outage, or between midnight and
        // 06:00 on a fresh install, where the provider's "today" is already the next date (OQ-4).
        if (!rows.TryGetValue(today, out var todayColour))
        {
            return TypedResults.Problem(
                statusCode: StatusCodes.Status503ServiceUnavailable,
                title: "Tempo is temporarily unavailable",
                detail: "Homon holds no colour for today yet. It will show once the provider answers.");
        }

        var (todayStart, todayEnd) = TempoCalendar.Span(today);
        var (tomorrowStart, tomorrowEnd) = TempoCalendar.Span(tomorrow);

        TomorrowState state;
        TempoColour? tomorrowColour = null;
        if (rows.TryGetValue(tomorrow, out var announced))
        {
            state = TomorrowState.Announced;
            tomorrowColour = announced;
        }
        else
        {
            state = now >= TempoCalendar.At(today, UnknownCutoff) ? TomorrowState.Unknown : TomorrowState.NotAnnounced;
        }

        var season = fetcher.Season;

        return TypedResults.Ok(new TempoResponse(
            new TempoTodayResponse(today, todayColour, todayStart, todayEnd),
            new TempoTomorrowResponse(tomorrow, state, tomorrowColour, tomorrowStart, tomorrowEnd),
            season is null
                ? null
                : new TempoSeasonResponse(season.Label, season.RedUsed, season.RedRemaining, season.WhiteUsed, season.WhiteRemaining),
            TempoCalendar.ToParis(now)));
    }

    private static async Task<IResult> GetSettingsAsync(HomonDbContext database, CancellationToken cancellationToken) =>
        TypedResults.Ok(ToSettingsResponse(await ReadSettingsAsync(database, cancellationToken)));

    private static async Task<IResult> SaveSettingsAsync(
        TempoSettingsRequest request,
        HomonDbContext database,
        TempoFetcher fetcher,
        IHostApplicationLifetime lifetime,
        TimeProvider timeProvider,
        CancellationToken cancellationToken)
    {
        var colours = ParseColours(request.AlertColours);
        if (colours is null)
        {
            return TypedResults.ValidationProblem(new Dictionary<string, string[]>
            {
                ["alertColours"] = ["Alert colours are any of red, white and blue, each at most once."],
            });
        }

        var settings = await database.TempoSettings.FindAsync([TempoSettings.SingletonId], cancellationToken);
        var now = timeProvider.GetUtcNow();

        if (settings is null)
        {
            settings = new TempoSettings { Id = TempoSettings.SingletonId, CreatedAt = now };
            database.TempoSettings.Add(settings);
        }

        var switchedOn = !settings.IsEnabled && request.IsEnabled;
        settings.IsEnabled = request.IsEnabled;
        settings.AlertColours = colours;
        settings.UpdatedAt = now;

        await database.SaveChangesAsync(cancellationToken);

        if (switchedOn)
        {
            // Readers get data straight away rather than at 10:30 the next day. Through the shared
            // path with ApplicationStopping, for the reason FetchNowAsync gives; already fetching or
            // a failed fetch still leaves the save standing (OQ-6). The fetcher saved through a
            // scope of its own, so this context's copy is reloaded to report it.
            await fetcher.FetchAsync(lifetime.ApplicationStopping);
            await database.Entry(settings).ReloadAsync(cancellationToken);
        }

        return TypedResults.Ok(ToSettingsResponse(settings));
    }

    private static async Task<Results<Ok<TempoLastFetchResponse>, ProblemHttpResult, StatusCodeHttpResult>> FetchNowAsync(
        HttpContext httpContext,
        HomonDbContext database,
        TempoFetcher fetcher,
        IHostApplicationLifetime lifetime,
        CancellationToken cancellationToken)
    {
        // No bound body, so nothing else demands the application/json content type that closes
        // the CSRF guard: same check as ProbeEndpoints.PollProbeAsync.
        if (httpContext.Request.ContentType?.StartsWith(
                "application/json", StringComparison.OrdinalIgnoreCase) is not true)
        {
            return TypedResults.StatusCode(StatusCodes.Status415UnsupportedMediaType);
        }

        // ApplicationStopping, not the request's token: a fetch once started runs to its end,
        // bounded by TempoFetcher's 30 seconds (under the proxy's 60). Closing the tab mid-fetch
        // must not record a timeout that never happened.
        var outcome = await fetcher.FetchAsync(lifetime.ApplicationStopping);

        switch (outcome)
        {
            case TempoFetchOutcome.ModuleOff:
                return TypedResults.Problem(
                    statusCode: StatusCodes.Status409Conflict,
                    title: "Tempo is off",
                    detail: "Switch Tempo on and save before fetching.");
            case TempoFetchOutcome.AlreadyFetching:
                return TypedResults.Problem(
                    statusCode: StatusCodes.Status409Conflict,
                    title: "A fetch is already running",
                    detail: "Homon is fetching the Tempo days right now. The result will show when it finishes.");
        }

        var settings = await ReadSettingsAsync(database, cancellationToken);

        // A fetch always records a last fetch, so this is never null after Fetched.
        return TypedResults.Ok(ToLastFetchResponse(settings)!);
    }

    /// <summary>The stored settings, or the defaults when no row exists yet (like Alerts').</summary>
    private static async Task<TempoSettings> ReadSettingsAsync(HomonDbContext database, CancellationToken cancellationToken) =>
        await database.TempoSettings
            .AsNoTracking()
            .FirstOrDefaultAsync(s => s.Id == TempoSettings.SingletonId, cancellationToken)
        ?? new TempoSettings();

    /// <summary>
    /// The requested colours in a fixed order (Red, White, Blue, as the page draws them), or null
    /// when one is unknown, missing or repeated. Strings, not a bound enum: an unknown enum name
    /// would fail binding with a problem that names no field, where this keys it to alertColours.
    /// </summary>
    private static List<TempoColour>? ParseColours(IReadOnlyList<string?>? values)
    {
        var parsed = new List<TempoColour>();

        foreach (var value in values ?? [])
        {
            if (!Enum.TryParse<TempoColour>(value, ignoreCase: true, out var colour)
                || !Enum.IsDefined(colour)
                || int.TryParse(value, out _)
                || parsed.Contains(colour))
            {
                return null;
            }

            parsed.Add(colour);
        }

        return [.. parsed.OrderByDescending(c => c)];
    }

    private static TempoSettingsResponse ToSettingsResponse(TempoSettings settings) =>
        new(settings.IsEnabled, settings.AlertColours, ToLastFetchResponse(settings));

    private static TempoLastFetchResponse? ToLastFetchResponse(TempoSettings settings) =>
        settings.LastFetchAt is { } at
            ? new TempoLastFetchResponse(at, settings.LastFetchSucceeded, settings.LastFetchDetail, settings.LastFetchToday, settings.LastFetchTomorrow)
            : null;

    /// <summary>Where tomorrow stands.</summary>
    public enum TomorrowState
    {
        /// <summary>Its colour is known.</summary>
        Announced,

        /// <summary>Not known yet, and it is before 18:00 Paris on today's date.</summary>
        NotAnnounced,

        /// <summary>Still not known at or after 18:00 Paris on today's date. Never read as Blue.</summary>
        Unknown,
    }

    /// <param name="IsEnabled">Whether the module is on. Switching it on fetches before the response.</param>
    /// <param name="AlertColours">Any of <c>"red"</c>, <c>"white"</c> and <c>"blue"</c>, each at most once; empty is allowed.</param>
    internal sealed record TempoSettingsRequest(bool IsEnabled, IReadOnlyList<string?>? AlertColours);

    /// <param name="IsEnabled">Whether the module is on.</param>
    /// <param name="AlertColours">The colours whose announcement sends an email, Red, White, Blue order.</param>
    /// <param name="LastFetch">The last fetch attempt; null before the first.</param>
    public sealed record TempoSettingsResponse(bool IsEnabled, IReadOnlyList<TempoColour> AlertColours, TempoLastFetchResponse? LastFetch);

    /// <param name="At">When the fetch ran.</param>
    /// <param name="Succeeded">Whether it got both the days and the season counts.</param>
    /// <param name="Detail">Why it failed, in a sentence; null on success.</param>
    /// <param name="Today">The colour it got for the provider's today; null when it got no days.</param>
    /// <param name="Tomorrow">The colour it got for tomorrow; null on a fetch that got the days means not announced yet.</param>
    public sealed record TempoLastFetchResponse(
        DateTimeOffset At, bool Succeeded, string? Detail, TempoColour? Today, TempoColour? Tomorrow);

    /// <param name="Today">The Tempo day in force now.</param>
    /// <param name="Tomorrow">The Tempo day after it.</param>
    /// <param name="Season">The season's counts; null until a fetch since the server started has returned them.</param>
    /// <param name="Now">The server's instant, with Paris's offset. Place the Now tick and countdowns from this, not the browser's clock.</param>
    public sealed record TempoResponse(
        TempoTodayResponse Today, TempoTomorrowResponse Tomorrow, TempoSeasonResponse? Season, DateTimeOffset Now);

    /// <param name="Date">The date the Tempo day starts on.</param>
    /// <param name="Colour">Its colour.</param>
    /// <param name="Start">06:00 Paris on <paramref name="Date"/>, with offset.</param>
    /// <param name="End">06:00 Paris the next date, with offset (23 or 25 hours later on the DST weekends).</param>
    public sealed record TempoTodayResponse(DateOnly Date, TempoColour Colour, DateTimeOffset Start, DateTimeOffset End);

    /// <param name="Date">The date the Tempo day starts on.</param>
    /// <param name="State"><c>announced</c>, <c>notAnnounced</c> or <c>unknown</c>.</param>
    /// <param name="Colour">Its colour when announced; null otherwise.</param>
    /// <param name="Start">06:00 Paris on <paramref name="Date"/>, with offset.</param>
    /// <param name="End">06:00 Paris the next date, with offset.</param>
    public sealed record TempoTomorrowResponse(
        DateOnly Date, TomorrowState State, TempoColour? Colour, DateTimeOffset Start, DateTimeOffset End);

    /// <param name="Label">The season, written "2026–2027".</param>
    /// <param name="RedUsed">Red days already past.</param>
    /// <param name="RedRemaining">Red days left.</param>
    /// <param name="WhiteUsed">White days already past.</param>
    /// <param name="WhiteRemaining">White days left.</param>
    public sealed record TempoSeasonResponse(string Label, int RedUsed, int RedRemaining, int WhiteUsed, int WhiteRemaining);
}
