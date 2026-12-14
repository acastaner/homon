namespace Homon.Domain.Tempo;

/// <summary>
/// One announced Tempo day. A row exists only once its colour is known: "not announced yet" is
/// the absence of a row, never a placeholder colour, so missing data can never read as Blue.
/// Rows are kept (about 365 small rows a year, docs/ARCHITECTURE.md §3.33).
/// </summary>
public sealed class TempoDay
{
    /// <summary>The date the Tempo day starts on, at 06:00 Paris time. The key.</summary>
    public DateOnly Date { get; set; }

    public TempoColour Colour { get; set; }

    /// <summary>When the fetch that last wrote this row ran.</summary>
    public DateTimeOffset FetchedAt { get; set; }
}
