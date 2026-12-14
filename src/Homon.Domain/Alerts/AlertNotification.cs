using Homon.Domain.Monitoring;
using Homon.Domain.Tempo;

namespace Homon.Domain.Alerts;

/// <summary>
/// One alert email waiting to be sent, or the record of one that was — the outbox the
/// <c>AlertDispatcher</c> drains (plan 026, Decision 2). Written in the same save as the status
/// change it announces, so it is neither lost nor sent twice.
/// </summary>
public sealed class AlertNotification
{
    /// <summary>Longest <see cref="Detail"/> the column holds.</summary>
    public const int DetailMaxLength = 500;

    /// <summary>Longest <see cref="ProbeName"/> the column holds.</summary>
    public const int ProbeNameMaxLength = 200;

    /// <summary>Longest <see cref="LastError"/> the column holds.</summary>
    public const int LastErrorMaxLength = 500;

    public long Id { get; set; }

    public AlertKind Kind { get; set; }

    /// <summary>The probe concerned; null for a test, and after the probe is deleted.</summary>
    public Guid? ProbeId { get; set; }

    /// <summary>The probe's name at the event — a snapshot, so it survives the probe's deletion.</summary>
    public string ProbeName { get; set; } = string.Empty;

    /// <summary>
    /// The probe's last detail line at the event. For a <see cref="AlertKind.Tempo"/> row, the
    /// announced colour's name ("Red"): the message is built from the row alone, and Detail is not
    /// exposed on the deliveries API, so it needs no column of its own (#31, OQ-3).
    /// </summary>
    public string? Detail { get; set; }

    public DateTimeOffset OccurredAt { get; set; }

    /// <summary>When the outage this alert belongs to began. Null for a test and a Tempo row.</summary>
    public DateTimeOffset? DownSince { get; set; }

    public AlertDeliveryState State { get; set; }

    public int Attempts { get; set; }

    /// <summary>The earliest the dispatcher may try this row again.</summary>
    public DateTimeOffset NextAttemptAt { get; set; }

    public DateTimeOffset? SentAt { get; set; }

    /// <summary>Why the last attempt failed, or why the row was skipped. Never holds a secret.</summary>
    public string? LastError { get; set; }

    /// <summary>
    /// The date the announced Tempo day starts on, for a <see cref="AlertKind.Tempo"/> row; null
    /// for every other kind. A unique index on (Kind, TempoDay), filtered to set values, is what
    /// keeps a day to one email (docs/ARCHITECTURE.md §3.33).
    /// </summary>
    public DateOnly? TempoDay { get; set; }

    /// <summary>
    /// The outbox row for an outage change. <paramref name="downSinceBefore"/> is the probe's
    /// <see cref="Probe.DownSince"/> from before the observation, because a recovery clears it.
    /// </summary>
    /// <exception cref="ArgumentOutOfRangeException"><paramref name="change"/> is <see cref="ProbeOutageChange.None"/>.</exception>
    public static AlertNotification ForOutage(
        Probe probe, ProbeOutageChange change, DateTimeOffset? downSinceBefore, DateTimeOffset at)
    {
        ArgumentNullException.ThrowIfNull(probe);

        var (kind, downSince) = change switch
        {
            ProbeOutageChange.WentDown => (AlertKind.Down, probe.DownSince),
            ProbeOutageChange.Recovered => (AlertKind.Up, downSinceBefore),
            _ => throw new ArgumentOutOfRangeException(nameof(change), change, "Only an outage change produces an alert."),
        };

        return new AlertNotification
        {
            Kind = kind,
            ProbeId = probe.Id,
            // Truncated because the sources are unbounded (Probe.LastDetail is plain text and a
            // runner writes raw exception messages into it) while these columns are not, and
            // this row is written inside the scheduler's single save: an over-long value would
            // make PostgreSQL reject that save, lose the poll, and the probe would never be
            // recorded as Down — the very event alerts exist for.
            ProbeName = Truncate(probe.Name, ProbeNameMaxLength) ?? string.Empty,
            Detail = Truncate(probe.LastDetail, DetailMaxLength),
            OccurredAt = at,
            DownSince = downSince,
            State = AlertDeliveryState.Pending,
            NextAttemptAt = at,
        };
    }

    /// <summary>
    /// The outbox row announcing that the Tempo day starting on <paramref name="day"/> will be
    /// <paramref name="colour"/>. "Tempo" stands in the probe-name column, as §3.33 decided rather
    /// than renaming the outbox's probe-centric columns.
    /// </summary>
    public static AlertNotification ForTempo(DateOnly day, TempoColour colour, DateTimeOffset at) => new()
    {
        Kind = AlertKind.Tempo,
        ProbeId = null,
        ProbeName = "Tempo",
        Detail = colour.ToString(),
        OccurredAt = at,
        DownSince = null,
        State = AlertDeliveryState.Pending,
        NextAttemptAt = at,
        TempoDay = day,
    };

    private static string? Truncate(string? value, int maxLength) =>
        value is not null && value.Length > maxLength ? value[..maxLength] : value;
}
