namespace Homon.Domain.Tempo;

/// <summary>
/// The Tempo day rule, and the only place it lives: a Tempo day runs from 06:00 to 06:00 the next
/// morning, Paris time, and is named by the date it starts on (docs/ARCHITECTURE.md §3.33).
/// </summary>
/// <remarks>
/// <see cref="TimeZoneInfo"/>, not NodaTime (§3.33 rejected a dependency for one zone). The
/// production image must carry tzdata for <c>Europe/Paris</c>; see the API Dockerfile. 06:00 local
/// always exists and is never ambiguous (the DST changes happen at 02:00 and 03:00), so the start
/// of a Tempo day is always one well-defined instant; the day itself is 23 hours long on the March
/// change weekend and 25 on the October one.
/// </remarks>
public static class TempoCalendar
{
    /// <summary>The hour, Paris time, at which one Tempo day ends and the next begins.</summary>
    public static readonly TimeOnly DayStart = new(6, 0);

    /// <summary>The tariff's zone. Resolved once; a host without tzdata fails here, loudly.</summary>
    public static TimeZoneInfo Paris { get; } = TimeZoneInfo.FindSystemTimeZoneById("Europe/Paris");

    /// <summary>The Paris wall-clock reading of <paramref name="instant"/>, with Paris's offset.</summary>
    public static DateTimeOffset ToParis(DateTimeOffset instant) => TimeZoneInfo.ConvertTime(instant, Paris);

    /// <summary>
    /// The Tempo day in force at <paramref name="instant"/>: before 06:00 Paris it is still the
    /// previous date's day.
    /// </summary>
    public static DateOnly DayInForce(DateTimeOffset instant)
    {
        var local = ToParis(instant);
        var date = DateOnly.FromDateTime(local.DateTime);

        return TimeOnly.FromDateTime(local.DateTime) < DayStart ? date.AddDays(-1) : date;
    }

    /// <summary>The instants a Tempo day starts and ends, each carrying Paris's offset at that moment.</summary>
    public static (DateTimeOffset Start, DateTimeOffset End) Span(DateOnly day) =>
        (At(day, DayStart), At(day.AddDays(1), DayStart));

    /// <summary>
    /// The instant at which Paris's clocks read <paramref name="time"/> on <paramref name="date"/>.
    /// Only meant for times that exist exactly once (anything outside 02:00 to 03:00).
    /// </summary>
    public static DateTimeOffset At(DateOnly date, TimeOnly time)
    {
        var local = date.ToDateTime(time, DateTimeKind.Unspecified);

        return new DateTimeOffset(local, Paris.GetUtcOffset(local));
    }
}
