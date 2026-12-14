using Homon.Domain.Tempo;
using Homon.Infrastructure.Tempo;

namespace Homon.Api.Tests;

/// <summary>
/// A scriptable <see cref="ITempoProvider"/>: it returns what the test sets, throws what the test
/// sets, or blocks on <see cref="Hold"/> until <see cref="Release"/> for the in-flight cases. It
/// counts the days calls, which is what "the provider was (not) called" means in the tests.
/// </summary>
public sealed class StubTempoProvider : ITempoProvider
{
    private int _daysCalls;
    private TaskCompletionSource? _gate;
    private TaskCompletionSource _entered = new(TaskCreationOptions.RunContinuationsAsynchronously);

    /// <summary>What the next days call answers. Defaults to today Blue, tomorrow not announced.</summary>
    public Func<TempoDayPair> Days { get; set; } = () => Pair(new DateOnly(2026, 12, 14), TempoColour.Blue, null);

    /// <summary>What the next season call answers.</summary>
    public Func<TempoSeason> Season { get; set; } = () => new TempoSeason("2026–2027", 4, 18, 14, 29);

    /// <summary>How many times the days call (the start of every fetch) has been made.</summary>
    public int DaysCalls => Volatile.Read(ref _daysCalls);

    /// <summary>Completes once a days call has entered and is waiting on <see cref="Hold"/>.</summary>
    public Task Entered => _entered.Task;

    public static TempoDayPair Pair(DateOnly today, TempoColour? todayColour, TempoColour? tomorrowColour) =>
        new(new TempoDayReport(today, todayColour), new TempoDayReport(today.AddDays(1), tomorrowColour));

    /// <summary>Makes every following days call wait until <see cref="Release"/>.</summary>
    public void Hold()
    {
        _gate = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        _entered = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    }

    public void Release() => _gate?.TrySetResult();

    /// <summary>Back to the defaults, between tests that share one host.</summary>
    public void Reset()
    {
        Release();
        _gate = null;
        Volatile.Write(ref _daysCalls, 0);
        Days = () => Pair(new DateOnly(2026, 12, 14), TempoColour.Blue, null);
        Season = () => new TempoSeason("2026–2027", 4, 18, 14, 29);
    }

    public async Task<TempoDayPair> GetDaysAsync(CancellationToken cancellationToken)
    {
        Interlocked.Increment(ref _daysCalls);

        if (_gate is { } gate)
        {
            _entered.TrySetResult();
            await gate.Task.WaitAsync(cancellationToken);
        }

        return Days();
    }

    public Task<TempoSeason> GetSeasonAsync(CancellationToken cancellationToken) => Task.FromResult(Season());
}
