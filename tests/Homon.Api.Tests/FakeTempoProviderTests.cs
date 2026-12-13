using Homon.Domain.Tempo;
using Homon.Infrastructure.Tempo;

namespace Homon.Api.Tests;

public class FakeTempoProviderTests
{
    // AC-43: 10:29 Paris on 14 December 2026 is 09:29Z (winter, UTC+1).
    [Fact]
    public async Task AC43_today_is_Blue_and_tomorrow_is_not_announced_before_10_30_Paris()
    {
        var provider = new FakeTempoProvider(new FixedTimeProvider(new DateTimeOffset(2026, 12, 14, 9, 29, 0, TimeSpan.Zero)));

        var days = await provider.GetDaysAsync(CancellationToken.None);

        Assert.Equal(new TempoDayReport(new DateOnly(2026, 12, 14), TempoColour.Blue), days.Today);
        Assert.Equal(new TempoDayReport(new DateOnly(2026, 12, 15), null), days.Tomorrow);
    }

    // AC-43: 10:30 Paris on 14 June 2027 is 08:30Z (summer, UTC+2).
    [Fact]
    public async Task AC43_tomorrow_is_Red_from_10_30_Paris()
    {
        var provider = new FakeTempoProvider(new FixedTimeProvider(new DateTimeOffset(2027, 6, 14, 8, 30, 0, TimeSpan.Zero)));

        var days = await provider.GetDaysAsync(CancellationToken.None);

        Assert.Equal(new TempoDayReport(new DateOnly(2027, 6, 14), TempoColour.Blue), days.Today);
        Assert.Equal(new TempoDayReport(new DateOnly(2027, 6, 15), TempoColour.Red), days.Tomorrow);
    }

    // AC-43
    [Fact]
    public async Task AC43_the_season_counts_are_fixed()
    {
        var provider = new FakeTempoProvider(new FixedTimeProvider(new DateTimeOffset(2026, 12, 14, 12, 0, 0, TimeSpan.Zero)));

        var season = await provider.GetSeasonAsync(CancellationToken.None);

        Assert.Equal(new TempoSeason("2026–2027", RedUsed: 4, RedRemaining: 18, WhiteUsed: 14, WhiteRemaining: 29), season);
    }

    [Fact]
    public async Task Before_06_00_Paris_the_fake_today_is_the_Tempo_day_in_force()
    {
        // 03:00 Paris on 15 December 2026 is 02:00Z: the Tempo day in force is still the 14th.
        var provider = new FakeTempoProvider(new FixedTimeProvider(new DateTimeOffset(2026, 12, 15, 2, 0, 0, TimeSpan.Zero)));

        var days = await provider.GetDaysAsync(CancellationToken.None);

        Assert.Equal(new DateOnly(2026, 12, 14), days.Today.Date);
    }
}
