namespace Homon.Domain.Tempo;

/// <summary>
/// The Tempo module's switch, its alert colours and what the last fetch saw. The table holds at
/// most one row, always at <see cref="SingletonId"/>, like <c>AlertSettings</c>. A missing row
/// reads as a fresh instance of this class: the module off, Red and White ticked, no fetch yet.
/// </summary>
public sealed class TempoSettings
{
    /// <summary>Longest <see cref="LastFetchDetail"/> stored; a provider's message is cut to it.</summary>
    public const int DetailMaxLength = 200;

    /// <summary>The only id a <see cref="TempoSettings"/> row is ever stored at.</summary>
    public static readonly Guid SingletonId = Guid.Parse("00000000-0000-0000-0000-000000000001");

    public Guid Id { get; set; } = SingletonId;

    /// <summary>
    /// Off by default: a household not on Tempo must never meet the module, nor have Homon call a
    /// Tempo provider on its behalf.
    /// </summary>
    public bool IsEnabled { get; set; }

    /// <summary>The colours whose announcement sends an email (read by the Alerts outbox, #31).</summary>
    public List<TempoColour> AlertColours { get; set; } = [TempoColour.Red, TempoColour.White];

    /// <summary>When the last fetch attempt ran, successful or not; null before the first.</summary>
    public DateTimeOffset? LastFetchAt { get; set; }

    /// <summary>Whether the last fetch got both the days and the season counts.</summary>
    public bool LastFetchSucceeded { get; set; }

    /// <summary>Why the last fetch failed, at most <see cref="DetailMaxLength"/> characters; null on success.</summary>
    public string? LastFetchDetail { get; set; }

    /// <summary>The colour the last fetch gave for the provider's today; null when it got no days.</summary>
    public TempoColour? LastFetchToday { get; set; }

    /// <summary>
    /// The colour the last fetch gave for the provider's tomorrow. Null on a fetch that got the
    /// days means tomorrow was not announced yet.
    /// </summary>
    public TempoColour? LastFetchTomorrow { get; set; }

    public DateTimeOffset CreatedAt { get; set; }

    public DateTimeOffset UpdatedAt { get; set; }
}
