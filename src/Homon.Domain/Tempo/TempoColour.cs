namespace Homon.Domain.Tempo;

/// <summary>
/// The price band of a Tempo day (see this folder's README). Stored as its name, like every other
/// enum in the schema, so a dump stays readable and a reorder never reassigns stored values.
/// </summary>
public enum TempoColour
{
    /// <summary>The cheapest band, most days of the season.</summary>
    Blue,

    /// <summary>The middle band, 43 days a season.</summary>
    White,

    /// <summary>By far the dearest band, 22 days a season.</summary>
    Red,
}
