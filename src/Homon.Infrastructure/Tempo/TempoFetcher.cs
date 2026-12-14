using Homon.Domain.Tempo;
using Homon.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace Homon.Infrastructure.Tempo;

/// <summary>What became of one <see cref="TempoFetcher.FetchAsync"/> call.</summary>
public enum TempoFetchOutcome
{
    /// <summary>The provider was asked and the result recorded as the last fetch, success or failure.</summary>
    Fetched,

    /// <summary>A fetch was already running; this call did nothing and did not wait.</summary>
    AlreadyFetching,

    /// <summary>The module is off; a fetch with the module off never reaches the provider.</summary>
    ModuleOff,
}

/// <summary>
/// The one fetch path. <see cref="TempoPoller"/> (scheduled and startup fetches), the settings PUT
/// (switch-on) and Fetch now all call <see cref="FetchAsync"/>, so the single-flight guard here is
/// what keeps two fetches from ever racing, exactly as <c>ProbePoller</c> is shared by the probe
/// scheduler and Poll now (docs/ARCHITECTURE.md §3.32).
/// </summary>
/// <remarks>
/// A singleton because the guard and <see cref="Season"/> must be one across every caller.
/// <para>
/// Rejected: leaving the fetch inside the hosted poller and having the API call into it. That
/// mixes deciding <em>when</em> to fetch with <em>how</em>, and the API only wants the second
/// (the same reasoning §3.32 records for Poll now).
/// </para>
/// </remarks>
public sealed partial class TempoFetcher(
    IServiceScopeFactory scopeFactory,
    ITempoProvider provider,
    TimeProvider timeProvider,
    ILogger<TempoFetcher> logger)
{
    /// <summary>
    /// The bound on one whole fetch (three provider calls of up to 10 s each, then a save). The same
    /// 30 s as a probe poll, and under the production proxy's 60 s <c>proxy_read_timeout</c>, so a
    /// Fetch now that waits for it still answers the browser.
    /// </summary>
    internal static readonly TimeSpan FetchTimeout = TimeSpan.FromSeconds(30);

    private int _inFlight;

    /// <summary>
    /// The season counts from the last fetch that got them since startup, or null. Kept in memory
    /// and refreshed by every fetch (docs/ARCHITECTURE.md §3.33, Storage).
    /// </summary>
    public TempoSeason? Season { get; private set; }

    /// <summary>
    /// Fetches now, unless a fetch is already running, in which case this returns
    /// <see cref="TempoFetchOutcome.AlreadyFetching"/> at once and never waits.
    /// </summary>
    public async Task<TempoFetchOutcome> FetchAsync(CancellationToken cancellationToken)
    {
        if (Interlocked.CompareExchange(ref _inFlight, 1, 0) != 0)
        {
            return TempoFetchOutcome.AlreadyFetching;
        }

        try
        {
            return await FetchAndPersistAsync(cancellationToken);
        }
        finally
        {
            Volatile.Write(ref _inFlight, 0);
        }
    }

    private async Task<TempoFetchOutcome> FetchAndPersistAsync(CancellationToken cancellationToken)
    {
        await using var scope = scopeFactory.CreateAsyncScope();
        var database = scope.ServiceProvider.GetRequiredService<HomonDbContext>();

        var settings = await database.TempoSettings.FindAsync([TempoSettings.SingletonId], cancellationToken);
        if (settings is not { IsEnabled: true })
        {
            return TempoFetchOutcome.ModuleOff;
        }

        using var timeoutSource = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        timeoutSource.CancelAfter(FetchTimeout);

        // Days first, then the season (OQ-7). A failed days call writes nothing but the failed last
        // fetch. Days that arrive are kept even if the season call then fails, because "tomorrow is
        // known" (the poller's stop rule) reads the rows, and the counts already held stay as they are.
        TempoDayPair days;
        try
        {
            days = await provider.GetDaysAsync(timeoutSource.Token);
        }
        catch (Exception ex) when (ex is not OperationCanceledException || !cancellationToken.IsCancellationRequested)
        {
            LogFetchFailed(logger, ex);
            Record(settings, succeeded: false, Reason(ex), today: null, tomorrow: null);
            await database.SaveChangesAsync(cancellationToken);
            return TempoFetchOutcome.Fetched;
        }

        var fetchedAt = timeProvider.GetUtcNow();
        await UpsertAsync(database, days.Today, fetchedAt, cancellationToken);
        await UpsertAsync(database, days.Tomorrow, fetchedAt, cancellationToken);

        string? failure = null;
        try
        {
            Season = await provider.GetSeasonAsync(timeoutSource.Token);
        }
        catch (Exception ex) when (ex is not OperationCanceledException || !cancellationToken.IsCancellationRequested)
        {
            LogFetchFailed(logger, ex);
            failure = $"Season counts: {Reason(ex)}";
        }

        Record(settings, failure is null, failure, days.Today.Colour, days.Tomorrow.Colour);
        await database.SaveChangesAsync(cancellationToken);

        return TempoFetchOutcome.Fetched;
    }

    /// <summary>
    /// Adds or updates the row for an announced day. A day the provider reports as not announced
    /// writes nothing: a row exists only for an announced colour.
    /// </summary>
    private static async Task UpsertAsync(
        HomonDbContext database, TempoDayReport report, DateTimeOffset fetchedAt, CancellationToken cancellationToken)
    {
        if (report.Colour is not { } colour)
        {
            return;
        }

        var row = await database.TempoDays.FindAsync([report.Date], cancellationToken);
        if (row is null)
        {
            database.TempoDays.Add(new TempoDay { Date = report.Date, Colour = colour, FetchedAt = fetchedAt });
            return;
        }

        row.Colour = colour;
        row.FetchedAt = fetchedAt;
    }

    private void Record(TempoSettings settings, bool succeeded, string? detail, TempoColour? today, TempoColour? tomorrow)
    {
        var now = timeProvider.GetUtcNow();
        settings.LastFetchAt = now;
        settings.LastFetchSucceeded = succeeded;
        settings.LastFetchDetail = detail is null ? null : Truncate(detail);
        settings.LastFetchToday = today;
        settings.LastFetchTomorrow = tomorrow;
        settings.UpdatedAt = now;
    }

    /// <summary>
    /// A short, plain reason for the admin page. The provider's own exceptions carry readable
    /// messages; our own timeout is named as such; anything else is reduced to its message.
    /// </summary>
    private static string Reason(Exception exception) => exception switch
    {
        OperationCanceledException => "The provider did not answer in time.",
        _ when string.IsNullOrWhiteSpace(exception.Message) => exception.GetType().Name,
        _ => exception.Message,
    };

    private static string Truncate(string value) =>
        value.Length <= TempoSettings.DetailMaxLength ? value : value[..(TempoSettings.DetailMaxLength - 1)] + "…";

    [LoggerMessage(EventId = 3300, Level = LogLevel.Warning, Message = "A Tempo fetch failed.")]
    private static partial void LogFetchFailed(ILogger logger, Exception exception);
}
