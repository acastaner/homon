namespace Homon.Infrastructure.Tempo;

/// <summary>
/// The Tempo module's operator knobs. What the administrator chooses (on/off, alert colours) is
/// the <c>TempoSettings</c> row; the poll window and interval are constants on
/// <see cref="TempoPoller"/>, not settings (docs/ARCHITECTURE.md §3.33).
/// </summary>
public sealed class TempoOptions
{
    public const string SectionName = "Tempo";

    /// <summary>
    /// Defaults to <see cref="TempoProviderKind.CouleurTempo"/>. <see cref="TempoProviderKind.Fake"/>
    /// exists so automated runs never reach the network, and a Production host refuses to start
    /// with it (see <c>InfrastructureServiceCollectionExtensions.AddTempo</c>).
    /// </summary>
    public TempoProviderKind Provider { get; set; } = TempoProviderKind.CouleurTempo;

    /// <summary>
    /// Whether <see cref="TempoPoller"/>'s hosted loop runs. True by default; the xunit factory
    /// sets it false and drives <c>TickAsync</c> by hand, as it does for the probe scheduler.
    /// </summary>
    public bool PollerEnabled { get; set; } = true;
}

/// <summary>Which <see cref="ITempoProvider"/> the host resolves.</summary>
public enum TempoProviderKind
{
    /// <summary>api-couleur-tempo.fr: unofficial, no key, JSON.</summary>
    CouleurTempo,

    /// <summary>A deterministic answer from the clock. Only reachable via <c>Tempo:Provider=Fake</c>.</summary>
    Fake,
}
