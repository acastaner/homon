using Homon.Domain.Tempo;

namespace Homon.Infrastructure.Tempo;

/// <summary>
/// A deterministic Tempo provider for automated runs (<c>Tempo:Provider=Fake</c>; refused in
/// Production). Today is Blue; tomorrow is not announced before 10:30 Paris and Red from then on;
/// the season counts are fixed. No network.
/// </summary>
/// <remarks>
/// "Today" is the Tempo day in force, not the calendar date the real provider names, so an e2e run
/// between midnight and 06:00 Paris still finds a stored day in force. "From 10:30" is 10:30 on
/// that day's own date, so at 03:00 the next morning tomorrow is still Red, as it would really be.
/// </remarks>
public sealed class FakeTempoProvider(TimeProvider timeProvider) : ITempoProvider
{
    /// <summary>When, Paris time, the fake announces tomorrow; the poll window's opening.</summary>
    private static readonly TimeOnly AnnouncedAt = new(10, 30);

    public Task<TempoDayPair> GetDaysAsync(CancellationToken cancellationToken)
    {
        var now = timeProvider.GetUtcNow();
        var today = TempoCalendar.DayInForce(now);
        TempoColour? tomorrow = now >= TempoCalendar.At(today, AnnouncedAt) ? TempoColour.Red : null;

        return Task.FromResult(new TempoDayPair(
            new TempoDayReport(today, TempoColour.Blue),
            new TempoDayReport(today.AddDays(1), tomorrow)));
    }

    public Task<TempoSeason> GetSeasonAsync(CancellationToken cancellationToken)
    {
        // The label follows the clock (a season starts on 1 September) so a screenshot taken next
        // year does not print last year's season; the counts are fixed.
        var today = TempoCalendar.DayInForce(timeProvider.GetUtcNow());
        var startYear = today.Month >= 9 ? today.Year : today.Year - 1;

        return Task.FromResult(new TempoSeason(
            $"{startYear}–{startYear + 1}", RedUsed: 4, RedRemaining: 18, WhiteUsed: 14, WhiteRemaining: 29));
    }
}
