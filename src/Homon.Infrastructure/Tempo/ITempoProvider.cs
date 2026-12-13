using Homon.Domain.Tempo;

namespace Homon.Infrastructure.Tempo;

/// <summary>
/// Where Tempo days come from (docs/ARCHITECTURE.md §3.33). Both calls throw on any failure
/// (transport, timeout, a non-success status, malformed JSON, a code outside the known ones), so
/// garbage is never stored as a colour; <see cref="TempoFetcher"/> decides what a failure means.
/// </summary>
public interface ITempoProvider
{
    /// <summary>The provider's today and tomorrow, each a date and a colour or "not announced".</summary>
    Task<TempoDayPair> GetDaysAsync(CancellationToken cancellationToken);

    /// <summary>The current season's red and white days, used and remaining.</summary>
    Task<TempoSeason> GetSeasonAsync(CancellationToken cancellationToken);
}

/// <summary>One day as the provider reports it.</summary>
/// <param name="Date">The calendar date the provider names. The Tempo day starting that date at 06:00.</param>
/// <param name="Colour">The announced colour, or null while it is not announced yet.</param>
public sealed record TempoDayReport(DateOnly Date, TempoColour? Colour);

/// <summary>What one days call returned.</summary>
/// <param name="Today">The provider's today (a calendar date; see <c>CouleurTempoProvider</c>).</param>
/// <param name="Tomorrow">The provider's tomorrow.</param>
public sealed record TempoDayPair(TempoDayReport Today, TempoDayReport Tomorrow);

/// <summary>A season's counts.</summary>
/// <param name="Label">The season, written with an en dash: "2026–2027".</param>
/// <param name="RedUsed">Red days already past this season.</param>
/// <param name="RedRemaining">Red days still to come this season.</param>
/// <param name="WhiteUsed">White days already past this season.</param>
/// <param name="WhiteRemaining">White days still to come this season.</param>
public sealed record TempoSeason(string Label, int RedUsed, int RedRemaining, int WhiteUsed, int WhiteRemaining);
