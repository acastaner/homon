namespace Homon.Domain.Alerts;

/// <summary>What an <see cref="AlertNotification"/> announces.</summary>
public enum AlertKind
{
    /// <summary>A probe was declared Down.</summary>
    Down,

    /// <summary>A probe was declared Up again after an outage.</summary>
    Up,

    /// <summary>The administrator asked for a test email from the Alerts page.</summary>
    Test,

    /// <summary>
    /// A Tempo day that has not started yet was announced in one of the Alert colours
    /// (docs/ARCHITECTURE.md §3.33). One per Tempo day, held to that by a unique index.
    /// </summary>
    Tempo,
}
