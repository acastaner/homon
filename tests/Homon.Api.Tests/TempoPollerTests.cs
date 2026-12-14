using Homon.Domain.Alerts;
using Homon.Domain.Tempo;
using Homon.Infrastructure.Persistence;
using Homon.Infrastructure.Tempo;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;

namespace Homon.Api.Tests;

/// <summary>
/// <see cref="TempoPoller.TickAsync"/> and <see cref="TempoFetcher.FetchAsync"/> called directly,
/// with a <see cref="FixedTimeProvider"/> and a <see cref="StubTempoProvider"/>, never through the
/// hosted loop (disabled for every test host, AC-33). Every time below is written in UTC with its
/// Paris reading beside it: winter is UTC+1, summer UTC+2.
/// </summary>
public class TempoPollerTests(ApiDatabaseFactory factory) : IClassFixture<ApiDatabaseFactory>
{
    private static readonly DateOnly Dec13 = new(2026, 12, 13);

    private static readonly DateOnly Dec14 = new(2026, 12, 14);

    // ---- Fetch effects --------------------------------------------------------------------

    // AC-21
    [DatabaseFact]
    public async Task AC21_a_fetch_stores_a_row_per_announced_day_and_a_second_fetch_updates_rather_than_adds()
    {
        await SeedAsync(isEnabled: true);
        var stub = new StubTempoProvider { Days = () => StubTempoProvider.Pair(Dec14, TempoColour.Blue, TempoColour.Red) };
        var clock = new FixedTimeProvider(Utc(2026, 12, 14, 9, 45)); // 10:45 Paris
        var (_, fetcher) = Build(stub, clock);

        Assert.Equal(TempoFetchOutcome.Fetched, await fetcher.FetchAsync(CancellationToken.None));

        var rows = await RowsAsync();
        Assert.Equal(2, rows.Count);
        Assert.Equal((Dec14, TempoColour.Blue, clock.GetUtcNow()), (rows[0].Date, rows[0].Colour, rows[0].FetchedAt));
        Assert.Equal((Dec14.AddDays(1), TempoColour.Red, clock.GetUtcNow()), (rows[1].Date, rows[1].Colour, rows[1].FetchedAt));

        stub.Days = () => StubTempoProvider.Pair(Dec14, TempoColour.Blue, TempoColour.White);
        clock.Advance(TimeSpan.FromMinutes(15));
        await fetcher.FetchAsync(CancellationToken.None);

        rows = await RowsAsync();
        Assert.Equal(2, rows.Count);
        Assert.Equal((Dec14.AddDays(1), TempoColour.White, clock.GetUtcNow()), (rows[1].Date, rows[1].Colour, rows[1].FetchedAt));
    }

    // AC-22
    [DatabaseFact]
    public async Task AC22_a_fetch_whose_tomorrow_is_not_announced_stores_no_row_for_tomorrow()
    {
        await SeedAsync(isEnabled: true);
        var stub = new StubTempoProvider { Days = () => StubTempoProvider.Pair(Dec14, TempoColour.White, null) };
        var (_, fetcher) = Build(stub, new FixedTimeProvider(Utc(2026, 12, 14, 9, 45)));

        await fetcher.FetchAsync(CancellationToken.None);

        var rows = await RowsAsync();
        Assert.Equal([Dec14], rows.Select(r => r.Date));
    }

    // AC-23, the success half.
    [DatabaseFact]
    public async Task AC23_a_successful_fetch_records_its_time_and_success_on_the_settings()
    {
        await SeedAsync(isEnabled: true);
        var stub = new StubTempoProvider { Days = () => StubTempoProvider.Pair(Dec14, TempoColour.Blue, TempoColour.Red) };
        var clock = new FixedTimeProvider(Utc(2026, 12, 14, 9, 45));
        var (_, fetcher) = Build(stub, clock);

        await fetcher.FetchAsync(CancellationToken.None);

        var settings = await SettingsAsync();
        Assert.Equal(clock.GetUtcNow(), settings.LastFetchAt);
        Assert.True(settings.LastFetchSucceeded);
        Assert.Null(settings.LastFetchDetail);
        Assert.Equal(TempoColour.Blue, settings.LastFetchToday);
        Assert.Equal(TempoColour.Red, settings.LastFetchTomorrow);
        Assert.Equal(new TempoSeason("2026–2027", 4, 18, 14, 29), fetcher.Season);
    }

    // AC-23, the failure half.
    [DatabaseFact]
    public async Task AC23_a_fetch_whose_provider_throws_records_its_time_failure_and_reason_and_leaves_rows_untouched()
    {
        var before = Utc(2026, 12, 13, 12, 0);
        await SeedAsync(isEnabled: true, rows: [new TempoDay { Date = Dec14, Colour = TempoColour.Red, FetchedAt = before }]);
        var stub = new StubTempoProvider { Days = () => throw new InvalidOperationException("The Tempo provider answered HTTP 500.") };
        var clock = new FixedTimeProvider(Utc(2026, 12, 14, 9, 45));
        var (_, fetcher) = Build(stub, clock);

        Assert.Equal(TempoFetchOutcome.Fetched, await fetcher.FetchAsync(CancellationToken.None));

        var settings = await SettingsAsync();
        Assert.Equal(clock.GetUtcNow(), settings.LastFetchAt);
        Assert.False(settings.LastFetchSucceeded);
        Assert.Equal("The Tempo provider answered HTTP 500.", settings.LastFetchDetail);

        var row = Assert.Single(await RowsAsync());
        Assert.Equal((Dec14, TempoColour.Red, before), (row.Date, row.Colour, row.FetchedAt));
    }

    // AC-23 with OQ-7: the days arrive, the season counts do not.
    [DatabaseFact]
    public async Task A_fetch_whose_season_call_fails_keeps_the_days_and_records_a_failure_naming_the_counts()
    {
        await SeedAsync(isEnabled: true);
        var stub = new StubTempoProvider
        {
            Days = () => StubTempoProvider.Pair(Dec14, TempoColour.Blue, TempoColour.Red),
            Season = () => throw new TimeoutException("The Tempo provider did not answer within 10 seconds."),
        };
        var (_, fetcher) = Build(stub, new FixedTimeProvider(Utc(2026, 12, 14, 9, 45)));

        await fetcher.FetchAsync(CancellationToken.None);

        Assert.Equal(2, (await RowsAsync()).Count);
        var settings = await SettingsAsync();
        Assert.False(settings.LastFetchSucceeded);
        Assert.StartsWith("Season counts:", settings.LastFetchDetail, StringComparison.Ordinal);
        Assert.Null(fetcher.Season);
    }

    // AC-18's poller half: a fetch with the module off is refused before the provider.
    [DatabaseFact]
    public async Task A_fetch_with_the_module_off_is_refused_and_never_reaches_the_provider()
    {
        await SeedAsync(isEnabled: false);
        var stub = new StubTempoProvider();
        var (_, fetcher) = Build(stub, new FixedTimeProvider(Utc(2026, 12, 14, 9, 45)));

        Assert.Equal(TempoFetchOutcome.ModuleOff, await fetcher.FetchAsync(CancellationToken.None));
        Assert.Equal(0, stub.DaysCalls);
    }

    // ---- The Tempo alert outbox (#31) ------------------------------------------------------

    // AC-1, AC-2
    [DatabaseFact]
    public async Task AC1_AC2_a_Tempo_outbox_row_stores_its_kind_as_Tempo_and_carries_the_day_and_colour()
    {
        await SeedAsync(isEnabled: true);
        var at = Utc(2026, 12, 13, 9, 45);

        var row = AlertNotification.ForTempo(Dec14, TempoColour.Red, at);
        Assert.Equal(AlertKind.Tempo, row.Kind);
        Assert.Equal(Dec14, row.TempoDay);
        Assert.Equal("Red", row.Detail);
        Assert.Equal("Tempo", row.ProbeName);
        Assert.Null(row.ProbeId);
        Assert.Null(row.DownSince);
        Assert.Equal(AlertDeliveryState.Pending, row.State);
        Assert.Equal(at, row.OccurredAt);
        Assert.Equal(at, row.NextAttemptAt);

        using var scope = factory.Services.CreateScope();
        var database = scope.ServiceProvider.GetRequiredService<HomonDbContext>();
        database.AlertNotifications.Add(row);
        await database.SaveChangesAsync();

        var kind = await database.Database
            .SqlQuery<string>($"SELECT \"Kind\" AS \"Value\" FROM \"AlertNotifications\" WHERE \"Id\" = {row.Id}")
            .SingleAsync();
        Assert.Equal("Tempo", kind);
    }

    // AC-3
    [DatabaseFact]
    public async Task AC3_the_database_refuses_a_second_Tempo_row_for_one_day_but_not_rows_without_a_day_or_for_other_days()
    {
        await SeedAsync(isEnabled: true);
        var at = Utc(2026, 12, 13, 9, 45);

        using (var scope = factory.Services.CreateScope())
        {
            var database = scope.ServiceProvider.GetRequiredService<HomonDbContext>();
            database.AlertNotifications.AddRange(
                AlertNotification.ForTempo(Dec14, TempoColour.Red, at),
                AlertNotification.ForTempo(Dec14.AddDays(1), TempoColour.Red, at),
                TestRow(at),
                TestRow(at),
                TestRow(at));
            await database.SaveChangesAsync();
        }

        using (var scope = factory.Services.CreateScope())
        {
            var database = scope.ServiceProvider.GetRequiredService<HomonDbContext>();
            database.AlertNotifications.Add(AlertNotification.ForTempo(Dec14, TempoColour.White, at));

            var ex = await Assert.ThrowsAsync<DbUpdateException>(() => database.SaveChangesAsync());
            var postgres = Assert.IsType<PostgresException>(ex.InnerException);
            Assert.Equal(PostgresErrorCodes.UniqueViolation, postgres.SqlState);
        }

        Assert.Equal(2, (await TempoAlertsAsync()).Count);
    }

    // AC-5: 10:45 Paris on Sunday 13 December, tomorrow (Monday 14) announced Red.
    [DatabaseFact]
    public async Task AC5_a_fetch_announcing_tomorrow_in_a_chosen_colour_adds_one_Tempo_row_beside_the_day()
    {
        await SeedAsync(isEnabled: true, alertColours: [TempoColour.Red]);
        var stub = new StubTempoProvider { Days = () => StubTempoProvider.Pair(Dec13, TempoColour.Blue, TempoColour.Red) };
        var clock = new FixedTimeProvider(Utc(2026, 12, 13, 9, 45)); // 10:45 Paris
        var (_, fetcher) = Build(stub, clock);

        Assert.Equal(TempoFetchOutcome.Fetched, await fetcher.FetchAsync(CancellationToken.None));

        var alert = Assert.Single(await TempoAlertsAsync());
        Assert.Equal((Dec14, "Red", clock.GetUtcNow()), (alert.TempoDay, alert.Detail, alert.OccurredAt));
        Assert.Contains(await RowsAsync(), d => d.Date == Dec14 && d.Colour == TempoColour.Red);
    }

    // AC-6
    [DatabaseFact]
    public async Task AC6_an_announced_colour_that_is_not_chosen_adds_no_Tempo_row()
    {
        await SeedAsync(isEnabled: true, alertColours: [TempoColour.Red, TempoColour.White]);
        var stub = new StubTempoProvider { Days = () => StubTempoProvider.Pair(Dec13, TempoColour.Blue, TempoColour.Blue) };
        var (_, fetcher) = Build(stub, new FixedTimeProvider(Utc(2026, 12, 13, 9, 45)));

        await fetcher.FetchAsync(CancellationToken.None);

        Assert.Empty(await TempoAlertsAsync());
        Assert.Contains(await RowsAsync(), d => d.Date == Dec14);
    }

    // AC-7
    [DatabaseFact]
    public async Task AC7_with_Blue_ticked_an_announced_Blue_tomorrow_adds_one_Tempo_row()
    {
        await SeedAsync(isEnabled: true, alertColours: [TempoColour.Blue]);
        var stub = new StubTempoProvider { Days = () => StubTempoProvider.Pair(Dec13, TempoColour.Blue, TempoColour.Blue) };
        var (_, fetcher) = Build(stub, new FixedTimeProvider(Utc(2026, 12, 13, 9, 45)));

        await fetcher.FetchAsync(CancellationToken.None);

        var alert = Assert.Single(await TempoAlertsAsync());
        Assert.Equal((Dec14, "Blue"), (alert.TempoDay, alert.Detail));
    }

    // AC-8
    [DatabaseFact]
    public async Task AC8_with_the_module_off_no_tick_adds_a_Tempo_row()
    {
        await SeedAsync(isEnabled: false);
        var stub = new StubTempoProvider { Days = () => StubTempoProvider.Pair(Dec13, TempoColour.Red, TempoColour.Red) };
        var clock = new FixedTimeProvider(Utc(2026, 12, 13, 0, 0));
        var (poller, _) = Build(stub, clock);

        for (var minutes = 0; minutes < 24 * 60; minutes += 15)
        {
            await poller.TickAsync(CancellationToken.None);
            clock.Advance(TimeSpan.FromMinutes(15));
        }

        Assert.Empty(await TempoAlertsAsync());
    }

    // AC-9: 07:00 Paris on the 14th; the 14th's Tempo day began at 06:00.
    [DatabaseFact]
    public async Task AC9_a_fetch_after_06_00_Paris_on_a_days_own_date_adds_no_row_for_that_day()
    {
        await SeedAsync(isEnabled: true);
        var stub = new StubTempoProvider { Days = () => StubTempoProvider.Pair(Dec14, TempoColour.Red, null) };
        var (_, fetcher) = Build(stub, new FixedTimeProvider(Utc(2026, 12, 14, 6, 0))); // 07:00 Paris

        await fetcher.FetchAsync(CancellationToken.None);

        Assert.Empty(await TempoAlertsAsync());
        Assert.Contains(await RowsAsync(), d => d.Date == Dec14);
    }

    // AC-9's boundary: exactly 06:00 Paris is the start, so it is too late.
    [DatabaseFact]
    public async Task AC9_a_fetch_at_exactly_06_00_Paris_adds_no_row_for_that_day()
    {
        await SeedAsync(isEnabled: true);
        var stub = new StubTempoProvider { Days = () => StubTempoProvider.Pair(Dec14, TempoColour.Red, null) };
        var (_, fetcher) = Build(stub, new FixedTimeProvider(Utc(2026, 12, 14, 5, 0))); // 06:00 Paris

        await fetcher.FetchAsync(CancellationToken.None);

        Assert.Empty(await TempoAlertsAsync());
    }

    // AC-10 (OQ-1): at 03:00 Paris on the 14th, the provider's today (the 14th) has not started.
    [DatabaseFact]
    public async Task AC10_a_fetch_before_06_00_Paris_that_reports_that_date_in_a_chosen_colour_adds_one_row()
    {
        await SeedAsync(isEnabled: true);
        var stub = new StubTempoProvider { Days = () => StubTempoProvider.Pair(Dec14, TempoColour.Red, null) };
        var (_, fetcher) = Build(stub, new FixedTimeProvider(Utc(2026, 12, 14, 2, 0))); // 03:00 Paris

        await fetcher.FetchAsync(CancellationToken.None);

        var alert = Assert.Single(await TempoAlertsAsync());
        Assert.Equal(Dec14, alert.TempoDay);
    }

    // AC-11: tomorrow is never announced all afternoon (today, already under way, is White).
    [DatabaseFact]
    public async Task AC11_ticks_from_10_30_to_after_18_00_Paris_with_tomorrow_not_announced_add_no_row()
    {
        var stub = new StubTempoProvider { Days = () => StubTempoProvider.Pair(Dec13, TempoColour.White, null) };
        var clock = new FixedTimeProvider(Utc(2026, 12, 13, 9, 30)); // 10:30 Paris
        var poller = await StartedPollerAsync(stub, clock);
        await SeedAsync(isEnabled: true, lastFetchAt: Utc(2026, 12, 13, 8, 0), rows: [Day(Dec13)]);

        while (clock.GetUtcNow() <= Utc(2026, 12, 13, 18, 0)) // 19:00 Paris
        {
            await poller.TickAsync(CancellationToken.None);
            clock.Advance(TimeSpan.FromMinutes(15));
        }

        Assert.True(stub.DaysCalls > 20);
        Assert.Empty(await TempoAlertsAsync());
    }

    // AC-12
    [DatabaseFact]
    public async Task AC12_a_season_failure_on_the_same_fetch_still_keeps_the_day_and_adds_the_row()
    {
        await SeedAsync(isEnabled: true);
        var stub = new StubTempoProvider
        {
            Days = () => StubTempoProvider.Pair(Dec13, TempoColour.Blue, TempoColour.Red),
            Season = () => throw new TimeoutException("The Tempo provider did not answer within 10 seconds."),
        };
        var (_, fetcher) = Build(stub, new FixedTimeProvider(Utc(2026, 12, 13, 9, 45)));

        await fetcher.FetchAsync(CancellationToken.None);

        Assert.Equal(Dec14, Assert.Single(await TempoAlertsAsync()).TempoDay);
        Assert.Contains(await RowsAsync(), d => d.Date == Dec14);
        Assert.False((await SettingsAsync()).LastFetchSucceeded);
    }

    // AC-13, AC-17: the poller ticks again 15 minutes after the Announcement.
    [DatabaseFact]
    public async Task AC13_AC17_a_second_fetch_of_the_same_Announcement_keeps_one_row_and_records_a_successful_fetch()
    {
        await SeedAsync(isEnabled: true);
        var stub = new StubTempoProvider { Days = () => StubTempoProvider.Pair(Dec13, TempoColour.Blue, TempoColour.Red) };
        var clock = new FixedTimeProvider(Utc(2026, 12, 13, 9, 45));
        var (_, fetcher) = Build(stub, clock);
        await fetcher.FetchAsync(CancellationToken.None);

        clock.Advance(TimeSpan.FromMinutes(15));
        Assert.Equal(TempoFetchOutcome.Fetched, await fetcher.FetchAsync(CancellationToken.None));

        Assert.Equal(Dec14, Assert.Single(await TempoAlertsAsync()).TempoDay);
        await AssertSuccessfulFetchAtAsync(clock.GetUtcNow());
        Assert.Equal(clock.GetUtcNow(), (await RowsAsync()).Single(d => d.Date == Dec14).FetchedAt);
    }

    // AC-14, AC-17: Homon restarts after the Announcement; the new poller's startup tick fetches.
    [DatabaseFact]
    public async Task AC14_AC17_a_restart_whose_startup_tick_fetches_the_same_Announcement_keeps_one_row()
    {
        await SeedAsync(isEnabled: true);
        var stub = new StubTempoProvider { Days = () => StubTempoProvider.Pair(Dec13, TempoColour.Blue, TempoColour.Red) };
        var clock = new FixedTimeProvider(Utc(2026, 12, 13, 9, 45));
        var (_, before) = Build(stub, clock);
        await before.FetchAsync(CancellationToken.None);

        clock.Advance(TimeSpan.FromHours(3));
        var (poller, _) = Build(stub, clock);
        await poller.TickAsync(CancellationToken.None);

        Assert.Equal(2, stub.DaysCalls);
        Assert.Single(await TempoAlertsAsync());
        await AssertSuccessfulFetchAtAsync(clock.GetUtcNow());
    }

    // AC-15, AC-17: Fetch now is the shared fetch called directly.
    [DatabaseFact]
    public async Task AC15_AC17_a_Fetch_now_after_the_row_exists_keeps_one_row_and_records_a_successful_fetch()
    {
        await SeedAsync(isEnabled: true);
        var stub = new StubTempoProvider { Days = () => StubTempoProvider.Pair(Dec13, TempoColour.Blue, TempoColour.Red) };
        var clock = new FixedTimeProvider(Utc(2026, 12, 13, 9, 45));
        var (poller, fetcher) = Build(stub, clock);
        await poller.TickAsync(CancellationToken.None); // the startup fetch queues the row

        clock.Advance(TimeSpan.FromMinutes(2));
        Assert.Equal(TempoFetchOutcome.Fetched, await fetcher.FetchAsync(CancellationToken.None));

        Assert.Single(await TempoAlertsAsync());
        await AssertSuccessfulFetchAtAsync(clock.GetUtcNow());
    }

    // AC-16, AC-17: two fetchers (each with its own single-flight guard, as two processes would
    // have) are both held inside the provider, then released together. The day rows are already
    // stored, as after an earlier fetch: two fetchers both *inserting* the same new day collide on
    // the TempoDays primary key, which one process can never reach (single flight) and #31 leaves
    // as it was.
    [DatabaseFact]
    public async Task AC16_AC17_two_overlapping_fetches_end_with_one_row_and_neither_throws()
    {
        await SeedAsync(isEnabled: true, rows: [Day(Dec13), Day(Dec14)]);
        var stub = new StubTempoProvider { Days = () => StubTempoProvider.Pair(Dec13, TempoColour.Blue, TempoColour.Red) };
        stub.Hold();
        var clock = new FixedTimeProvider(Utc(2026, 12, 13, 9, 45));
        var (_, first) = Build(stub, clock);
        var (_, second) = Build(stub, clock);

        var a = first.FetchAsync(CancellationToken.None);
        var b = second.FetchAsync(CancellationToken.None);
        var deadline = DateTime.UtcNow.AddSeconds(10);
        while (stub.DaysCalls < 2 && DateTime.UtcNow < deadline)
        {
            await Task.Delay(10);
        }

        Assert.Equal(2, stub.DaysCalls);
        stub.Release();
        var outcomes = await Task.WhenAll(a, b).WaitAsync(TimeSpan.FromSeconds(20));

        Assert.Equal([TempoFetchOutcome.Fetched, TempoFetchOutcome.Fetched], outcomes);
        Assert.Equal(Dec14, Assert.Single(await TempoAlertsAsync()).TempoDay);
        Assert.Contains(await RowsAsync(), d => d.Date == Dec14 && d.Colour == TempoColour.Red);
        await AssertSuccessfulFetchAtAsync(clock.GetUtcNow());
    }

    // ---- When the poller fetches ----------------------------------------------------------

    // AC-24
    [DatabaseFact]
    public async Task AC24_with_the_module_off_a_tick_never_calls_the_provider_at_any_time_of_day()
    {
        await SeedAsync(isEnabled: false);
        var stub = new StubTempoProvider();
        var clock = new FixedTimeProvider(Utc(2026, 12, 14, 0, 0));
        var (poller, _) = Build(stub, clock);

        for (var minutes = 0; minutes < 24 * 60; minutes += 15)
        {
            await poller.TickAsync(CancellationToken.None);
            clock.Advance(TimeSpan.FromMinutes(15));
        }

        Assert.Equal(0, stub.DaysCalls);
    }

    // AC-25: 04:00 Paris, outside the window, nothing stored for the Tempo day in force (the 13th).
    [DatabaseFact]
    public async Task AC25_with_no_row_for_today_a_tick_fetches_even_outside_the_poll_window()
    {
        var stub = new StubTempoProvider();
        var clock = new FixedTimeProvider(Utc(2026, 12, 14, 3, 0));
        var poller = await StartedPollerAsync(stub, clock);
        await SeedAsync(isEnabled: true);

        await poller.TickAsync(CancellationToken.None);

        Assert.Equal(1, stub.DaysCalls);
    }

    // OQ-3: the "nothing for today" trigger is throttled, so a dead provider is not hammered.
    [DatabaseFact]
    public async Task With_no_row_for_today_a_failing_provider_is_asked_at_most_once_per_15_minutes()
    {
        var stub = new StubTempoProvider { Days = () => throw new HttpRequestException("down") };
        var clock = new FixedTimeProvider(Utc(2026, 12, 14, 3, 0));
        var poller = await StartedPollerAsync(stub, clock);
        await SeedAsync(isEnabled: true);

        for (var minute = 0; minute < 30; minute++)
        {
            await poller.TickAsync(CancellationToken.None);
            clock.Advance(TimeSpan.FromMinutes(1));
        }

        Assert.Equal(2, stub.DaysCalls); // at 03:00 and 03:15
    }

    // AC-26: winter, 14 December 2026, UTC+1.
    [DatabaseFact]
    public async Task AC26_in_winter_the_window_opens_at_10_30_Paris_polls_every_15_minutes_and_closes_at_18_00()
    {
        var stub = new StubTempoProvider { Days = () => StubTempoProvider.Pair(Dec14, TempoColour.Blue, null) };
        var clock = new FixedTimeProvider(Utc(2026, 12, 14, 9, 29)); // 10:29 Paris
        var poller = await StartedPollerAsync(stub, clock);
        await SeedAsync(isEnabled: true, lastFetchAt: Utc(2026, 12, 14, 8, 0), rows: [Day(Dec14)]);

        await poller.TickAsync(CancellationToken.None);
        Assert.Equal(0, stub.DaysCalls);

        clock.Set(Utc(2026, 12, 14, 9, 30)); // 10:30 Paris
        await poller.TickAsync(CancellationToken.None);
        Assert.Equal(1, stub.DaysCalls);

        clock.Set(Utc(2026, 12, 14, 9, 44)); // 10:44 Paris
        await poller.TickAsync(CancellationToken.None);
        Assert.Equal(1, stub.DaysCalls);

        clock.Set(Utc(2026, 12, 14, 9, 45)); // 10:45 Paris
        await poller.TickAsync(CancellationToken.None);
        Assert.Equal(2, stub.DaysCalls);

        clock.Set(Utc(2026, 12, 14, 17, 0)); // 18:00 Paris
        await poller.TickAsync(CancellationToken.None);
        clock.Set(Utc(2026, 12, 14, 20, 0)); // 21:00 Paris
        await poller.TickAsync(CancellationToken.None);
        Assert.Equal(2, stub.DaysCalls);
    }

    // AC-27 (summer, UTC+2) and AC-28 (both DST change days).
    [DatabaseTheory]
    [InlineData("2027-06-14", "2027-06-14T08:29:00Z", false)] // 10:29 Paris, summer
    [InlineData("2027-06-14", "2027-06-14T08:30:00Z", true)] //  10:30 Paris
    [InlineData("2027-06-14", "2027-06-14T15:59:00Z", true)] //  17:59 Paris
    [InlineData("2027-06-14", "2027-06-14T16:00:00Z", false)] // 18:00 Paris
    [InlineData("2026-10-25", "2026-10-25T09:29:00Z", false)] // 10:29 Paris, the October change day (UTC+1 by then)
    [InlineData("2026-10-25", "2026-10-25T09:30:00Z", true)] //  10:30 Paris
    [InlineData("2026-10-25", "2026-10-25T16:59:00Z", true)] //  17:59 Paris
    [InlineData("2026-10-25", "2026-10-25T17:00:00Z", false)] // 18:00 Paris
    [InlineData("2027-03-28", "2027-03-28T08:29:00Z", false)] // 10:29 Paris, the March change day (UTC+2 by then)
    [InlineData("2027-03-28", "2027-03-28T08:30:00Z", true)] //  10:30 Paris
    [InlineData("2027-03-28", "2027-03-28T15:59:00Z", true)] //  17:59 Paris
    [InlineData("2027-03-28", "2027-03-28T16:00:00Z", false)] // 18:00 Paris
    public async Task AC27_AC28_the_window_is_10_30_to_18_00_Paris_in_summer_and_on_both_DST_change_days(
        string day, string instant, bool fetches)
    {
        var today = DateOnly.Parse(day, System.Globalization.CultureInfo.InvariantCulture);
        var now = DateTimeOffset.Parse(instant, System.Globalization.CultureInfo.InvariantCulture);
        var stub = new StubTempoProvider { Days = () => StubTempoProvider.Pair(today, TempoColour.Blue, null) };
        var clock = new FixedTimeProvider(now);
        var poller = await StartedPollerAsync(stub, clock);
        await SeedAsync(isEnabled: true, lastFetchAt: now.AddHours(-1), rows: [Day(today)]);

        await poller.TickAsync(CancellationToken.None);

        Assert.Equal(fetches ? 1 : 0, stub.DaysCalls);
    }

    // AC-29
    [DatabaseFact]
    public async Task AC29_once_tomorrow_is_stored_no_tick_fetches_again_before_the_next_10_30_Paris()
    {
        var stub = new StubTempoProvider();
        var clock = new FixedTimeProvider(Utc(2026, 12, 14, 9, 30));
        var poller = await StartedPollerAsync(stub, clock);
        await SeedAsync(isEnabled: true, lastFetchAt: Utc(2026, 12, 14, 8, 0), rows: [Day(Dec14), Day(Dec14.AddDays(1))]);

        // Every 15 minutes from 10:30 Paris on the 14th to 10:15 Paris on the 15th. Today stays
        // stored throughout: the 14th until 06:00, then the 15th, which was stored as tomorrow.
        while (clock.GetUtcNow() < Utc(2026, 12, 15, 9, 30))
        {
            await poller.TickAsync(CancellationToken.None);
            clock.Advance(TimeSpan.FromMinutes(15));
        }

        Assert.Equal(0, stub.DaysCalls);

        // 10:30 Paris on the 15th: the 16th is not stored, so polling starts again.
        await poller.TickAsync(CancellationToken.None);
        Assert.Equal(1, stub.DaysCalls);
    }

    // AC-30
    [DatabaseFact]
    public async Task AC30_at_03_00_Paris_on_the_15th_a_row_for_the_14th_counts_as_today()
    {
        var stub = new StubTempoProvider();
        var clock = new FixedTimeProvider(Utc(2026, 12, 15, 2, 0)); // 03:00 Paris
        var poller = await StartedPollerAsync(stub, clock);
        await SeedAsync(isEnabled: true, lastFetchAt: Utc(2026, 12, 14, 12, 0), rows: [Day(Dec14)]);

        await poller.TickAsync(CancellationToken.None);

        Assert.Equal(0, stub.DaysCalls);
    }

    // AC-31: the startup fetch ignores the window, the stored rows and the throttle.
    [DatabaseFact]
    public async Task AC31_the_first_tick_of_a_new_poller_fetches_when_the_module_is_on_whatever_the_time()
    {
        var now = Utc(2026, 12, 14, 22, 0); // 23:00 Paris
        await SeedAsync(isEnabled: true, lastFetchAt: now.AddMinutes(-1), rows: [Day(Dec14), Day(Dec14.AddDays(1))]);
        var stub = new StubTempoProvider();
        var (poller, _) = Build(stub, new FixedTimeProvider(now));

        await poller.TickAsync(CancellationToken.None);

        Assert.Equal(1, stub.DaysCalls);
    }

    // AC-31
    [DatabaseFact]
    public async Task AC31_the_first_tick_of_a_new_poller_does_not_fetch_when_the_module_is_off()
    {
        await SeedAsync(isEnabled: false);
        var stub = new StubTempoProvider();
        var (poller, _) = Build(stub, new FixedTimeProvider(Utc(2026, 12, 14, 9, 30)));

        await poller.TickAsync(CancellationToken.None);

        Assert.Equal(0, stub.DaysCalls);
    }

    // AC-32
    [DatabaseFact]
    public async Task AC32_while_a_fetch_is_in_flight_a_tick_or_a_Fetch_now_neither_waits_nor_calls_the_provider_again()
    {
        await SeedAsync(isEnabled: true);
        var stub = new StubTempoProvider();
        stub.Hold();
        var (poller, fetcher) = Build(stub, new FixedTimeProvider(Utc(2026, 12, 14, 9, 30)));

        // The startup fetch blocks inside the provider.
        var startup = poller.TickAsync(CancellationToken.None);
        await stub.Entered.WaitAsync(TimeSpan.FromSeconds(10));

        // Neither call may wait for the blocked fetch: a hang here fails the WaitAsync.
        await poller.TickAsync(CancellationToken.None).WaitAsync(TimeSpan.FromSeconds(10));
        var outcome = await fetcher.FetchAsync(CancellationToken.None).WaitAsync(TimeSpan.FromSeconds(10));

        Assert.Equal(TempoFetchOutcome.AlreadyFetching, outcome);
        Assert.Equal(1, stub.DaysCalls);

        stub.Release();
        await startup;
    }

    // ---- Helpers --------------------------------------------------------------------------

    private static DateTimeOffset Utc(int year, int month, int day, int hour, int minute) =>
        new(year, month, day, hour, minute, 0, TimeSpan.Zero);

    private static TempoDay Day(DateOnly date) =>
        new() { Date = date, Colour = TempoColour.Blue, FetchedAt = Utc(2026, 1, 1, 0, 0) };

    private (TempoPoller Poller, TempoFetcher Fetcher) Build(StubTempoProvider stub, TimeProvider clock)
    {
        var scopeFactory = factory.Services.GetRequiredService<IServiceScopeFactory>();
        var fetcher = new TempoFetcher(scopeFactory, stub, clock, NullLogger<TempoFetcher>.Instance);
        var poller = new TempoPoller(
            scopeFactory,
            fetcher,
            new StaticOptionsMonitor<TempoOptions>(new TempoOptions()),
            clock,
            NullLogger<TempoPoller>.Instance);

        return (poller, fetcher);
    }

    /// <summary>
    /// A poller whose first tick (the startup fetch, AC-31) has already happened, with the module
    /// off so it fetched nothing. The test then seeds the state it wants and ticks from there.
    /// </summary>
    private async Task<TempoPoller> StartedPollerAsync(StubTempoProvider stub, TimeProvider clock)
    {
        await SeedAsync(isEnabled: false);
        var (poller, _) = Build(stub, clock);
        await poller.TickAsync(CancellationToken.None);

        return poller;
    }

    private static AlertNotification TestRow(DateTimeOffset at) => new()
    {
        Kind = AlertKind.Test,
        ProbeName = "Test alert",
        OccurredAt = at,
        State = AlertDeliveryState.Pending,
        NextAttemptAt = at,
    };

    /// <summary>
    /// Replaces every Tempo row and every outbox row: this class's database clone is shared by all
    /// its tests. <paramref name="alertColours"/> null keeps the defaults, Red and White.
    /// </summary>
    private async Task SeedAsync(
        bool isEnabled, DateTimeOffset? lastFetchAt = null, TempoDay[]? rows = null, TempoColour[]? alertColours = null)
    {
        using var scope = factory.Services.CreateScope();
        var database = scope.ServiceProvider.GetRequiredService<HomonDbContext>();

        await database.TempoDays.ExecuteDeleteAsync();
        await database.TempoSettings.ExecuteDeleteAsync();
        await database.AlertNotifications.ExecuteDeleteAsync();

        var settings = new TempoSettings
        {
            IsEnabled = isEnabled,
            LastFetchAt = lastFetchAt,
            LastFetchSucceeded = lastFetchAt is not null,
            CreatedAt = Utc(2026, 1, 1, 0, 0),
            UpdatedAt = Utc(2026, 1, 1, 0, 0),
        };
        if (alertColours is not null)
        {
            settings.AlertColours = [.. alertColours];
        }

        database.TempoSettings.Add(settings);
        database.TempoDays.AddRange(rows ?? []);

        await database.SaveChangesAsync();
    }

    private async Task<List<TempoDay>> RowsAsync()
    {
        using var scope = factory.Services.CreateScope();
        var database = scope.ServiceProvider.GetRequiredService<HomonDbContext>();

        return await database.TempoDays.AsNoTracking().OrderBy(d => d.Date).ToListAsync();
    }

    /// <summary>The Tempo rows in the alert outbox, oldest day first.</summary>
    private async Task<List<AlertNotification>> TempoAlertsAsync()
    {
        using var scope = factory.Services.CreateScope();
        var database = scope.ServiceProvider.GetRequiredService<HomonDbContext>();

        return await database.AlertNotifications.AsNoTracking()
            .Where(n => n.Kind == AlertKind.Tempo)
            .OrderBy(n => n.TempoDay)
            .ToListAsync();
    }

    /// <summary>AC-17: the last fetch is a success at <paramref name="at"/>, with no failure detail.</summary>
    private async Task AssertSuccessfulFetchAtAsync(DateTimeOffset at)
    {
        var settings = await SettingsAsync();
        Assert.Equal(at, settings.LastFetchAt);
        Assert.True(settings.LastFetchSucceeded);
        Assert.Null(settings.LastFetchDetail);
    }

    private async Task<TempoSettings> SettingsAsync()
    {
        using var scope = factory.Services.CreateScope();
        var database = scope.ServiceProvider.GetRequiredService<HomonDbContext>();

        return await database.TempoSettings.AsNoTracking().SingleAsync();
    }
}
