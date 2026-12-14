using Homon.Domain.Alerts;
using Homon.Domain.Tempo;
using Homon.Infrastructure.Persistence;
using Homon.Infrastructure.Persistence.Configurations;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Npgsql;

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

        // Joins the one save below, so the day row and its email are stored together or not at all.
        QueueAlert(database, settings, days.Today, fetchedAt);
        QueueAlert(database, settings, days.Tomorrow, fetchedAt);

        Record(settings, failure is null, failure, days.Today.Colour, days.Tomorrow.Colour);
        await SaveAsync(database, cancellationToken);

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

    /// <summary>
    /// The fetch's one save. A unique violation on the Tempo alert index means the day's email is
    /// already queued, by an earlier fetch or an overlapping one: the normal outcome of every fetch
    /// after an Announcement (#31, OQ-2), so it is neither logged nor recorded as a failed fetch.
    /// The failed save rolled everything back, so the Tempo alerts are detached and the rest (the
    /// day rows and the last fetch) saved once more.
    /// </summary>
    /// <remarks>
    /// Every Tempo alert entry is detached, not only the one that collided. A fetch can only hold
    /// two when the provider's today and tomorrow have both not started and are both announced,
    /// which cannot happen: tomorrow is announced late in the morning, after today began at 06:00.
    /// <para>
    /// Matched by constraint name, so a violation of anything else (the TempoDays key, say) still
    /// fails the fetch as before, and the retry cannot loop: it saves once, with no Tempo alert left.
    /// </para>
    /// </remarks>
    private static async Task SaveAsync(HomonDbContext database, CancellationToken cancellationToken)
    {
        try
        {
            await database.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException
        {
            SqlState: PostgresErrorCodes.UniqueViolation,
            ConstraintName: AlertNotificationConfiguration.TempoDayIndexName,
        })
        {
            foreach (var entry in database.ChangeTracker.Entries<AlertNotification>()
                         .Where(e => e is { State: EntityState.Added, Entity.Kind: AlertKind.Tempo })
                         .ToList())
            {
                entry.State = EntityState.Detached;
            }

            await database.SaveChangesAsync(cancellationToken);
        }
    }

    /// <summary>
    /// Adds the Tempo alert for an announced day when its colour is among the Alert colours and the
    /// day has not started yet at <paramref name="fetchedAt"/> (docs/ARCHITECTURE.md §3.33). Every
    /// reported day is tested, not only the provider's tomorrow: before 06:00 Paris the provider's
    /// today has not started either, so a Homon that was down all evening still warns in time
    /// (#31, OQ-1).
    /// </summary>
    /// <remarks>
    /// Added on every qualifying fetch, with no check for an existing row (#31, OQ-2): the unique
    /// index is the one guard, and a check-then-add would leave two overlapping fetches free to both
    /// add. A repeat is caught at the save.
    /// </remarks>
    private static void QueueAlert(
        HomonDbContext database, TempoSettings settings, TempoDayReport report, DateTimeOffset fetchedAt)
    {
        if (report.Colour is not { } colour
            || !settings.AlertColours.Contains(colour)
            || fetchedAt >= TempoCalendar.Span(report.Date).Start)
        {
            return;
        }

        database.AlertNotifications.Add(AlertNotification.ForTempo(report.Date, colour, fetchedAt));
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
