using Homon.Domain.Tempo;
using Homon.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace Homon.Infrastructure.Tempo;

/// <summary>
/// Decides <em>when</em> to fetch Tempo days; <see cref="TempoFetcher"/> does the fetching. With the
/// module on: the first tick of an instance fetches (the startup fetch, which refreshes the season
/// counts); otherwise a tick fetches when nothing is stored for today, or when Paris time is in
/// [10:30, 18:00) and tomorrow is not stored yet, and in both cases only once the last fetch attempt
/// is <see cref="PollInterval"/> old. With the module off, a tick does nothing at all.
/// </summary>
/// <remarks>
/// The window, the interval and the tick are constants, not settings (docs/ARCHITECTURE.md §3.33):
/// nobody needs to tune them, and each setting would be one more thing to test.
/// </remarks>
public sealed partial class TempoPoller(
    IServiceScopeFactory scopeFactory,
    TempoFetcher fetcher,
    IOptionsMonitor<TempoOptions> options,
    TimeProvider timeProvider,
    ILogger<TempoPoller> logger) : BackgroundService
{
    /// <summary>
    /// The poll window opens at 10:30 Paris, when the colour is usually announced, and closes at
    /// 18:00. Half-open, so the last scheduled poll starts before 18:00 and the window's end is the
    /// same boundary as the reader's 18:00 "Unknown" cutoff.
    /// </summary>
    internal static readonly TimeOnly WindowStart = new(10, 30);

    /// <inheritdoc cref="WindowStart"/>
    internal static readonly TimeOnly WindowEnd = new(18, 0);

    /// <summary>
    /// At most one scheduled fetch per 15 minutes, counted from the last attempt, success or not.
    /// It also throttles the "nothing stored for today" trigger, which would otherwise fire every
    /// tick while the provider is down, or between 00:00 and 06:00 on a fresh install (the
    /// provider's today is the calendar date, not the Tempo day in force), and a dead provider must
    /// not be hammered (§3.33). Switch-on, Fetch now and the startup fetch are not throttled.
    /// </summary>
    internal static readonly TimeSpan PollInterval = TimeSpan.FromMinutes(15);

    /// <summary>
    /// How often the loop looks. A minute is fine-grained enough that a 10:30 poll starts by 10:31,
    /// and each look is two indexed reads.
    /// </summary>
    internal static readonly TimeSpan TickInterval = TimeSpan.FromMinutes(1);

    private bool _started;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            if (options.CurrentValue.PollerEnabled)
            {
                try
                {
                    await TickAsync(stoppingToken);
                }
                catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
                {
                    // Shutting down: the loop's own check ends it.
                }
                catch (Exception ex)
                {
                    // BackgroundServiceExceptionBehavior defaults to StopHost: one failed tick (a
                    // database blip) would otherwise stop the whole API, not just Tempo.
                    LogTickFailed(logger, ex);
                }
            }

            await Task.Delay(TickInterval, timeProvider, stoppingToken);
        }
    }

    internal async Task TickAsync(CancellationToken cancellationToken)
    {
        var isStartup = !_started;
        _started = true;

        await using var scope = scopeFactory.CreateAsyncScope();
        var database = scope.ServiceProvider.GetRequiredService<HomonDbContext>();

        var settings = await database.TempoSettings
            .AsNoTracking()
            .FirstOrDefaultAsync(s => s.Id == TempoSettings.SingletonId, cancellationToken);

        // Off wins over everything, the startup fetch included: a household not on Tempo never
        // has Homon call a Tempo provider.
        if (settings is not { IsEnabled: true })
        {
            return;
        }

        if (isStartup)
        {
            await fetcher.FetchAsync(cancellationToken);
            return;
        }

        var now = timeProvider.GetUtcNow();
        if (settings.LastFetchAt is { } lastAttempt && now - lastAttempt < PollInterval)
        {
            return;
        }

        var today = TempoCalendar.DayInForce(now);
        var tomorrow = today.AddDays(1);
        var stored = await database.TempoDays
            .Where(d => d.Date == today || d.Date == tomorrow)
            .Select(d => d.Date)
            .ToListAsync(cancellationToken);

        if (!stored.Contains(today))
        {
            await fetcher.FetchAsync(cancellationToken);
            return;
        }

        var parisTime = TimeOnly.FromDateTime(TempoCalendar.ToParis(now).DateTime);
        if (parisTime >= WindowStart && parisTime < WindowEnd && !stored.Contains(tomorrow))
        {
            await fetcher.FetchAsync(cancellationToken);
        }
    }

    [LoggerMessage(EventId = 3301, Level = LogLevel.Error, Message = "The Tempo poller's tick failed.")]
    private static partial void LogTickFailed(ILogger logger, Exception exception);
}
