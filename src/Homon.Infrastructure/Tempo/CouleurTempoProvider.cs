using System.Globalization;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using Homon.Domain.Tempo;

namespace Homon.Infrastructure.Tempo;

/// <summary>
/// Reads Tempo days from api-couleur-tempo.fr (unofficial, no key, JSON; docs/ARCHITECTURE.md
/// §3.33). Outbound HTTP with a timeout follows <c>OpenMeteoWeatherProvider</c>: a linked
/// <see cref="CancellationTokenSource"/> per call, not <see cref="HttpClient.Timeout"/>, because
/// the client is shared through the factory.
/// </summary>
/// <remarks>
/// The provider's <c>today</c> and <c>tomorrow</c> are calendar dates, not the Tempo day in force:
/// at 03:00 Paris on D its <c>today</c> is D, whose Tempo day only starts at 06:00. Each answer is
/// stored under the date it names, so that is harmless; the reader endpoint decides which stored
/// day is in force.
/// </remarks>
public sealed class CouleurTempoProvider : ITempoProvider
{
    /// <summary>The name <c>AddHttpClient</c> registers this provider's client under.</summary>
    internal const string HttpClientName = "CouleurTempo";

    /// <summary>Ceiling on one call; three calls make a fetch, well under its 30-second bound.</summary>
    private static readonly TimeSpan DefaultRequestTimeout = TimeSpan.FromSeconds(10);

    private readonly IHttpClientFactory _httpClientFactory;
    private readonly TimeSpan _requestTimeout;

    public CouleurTempoProvider(IHttpClientFactory httpClientFactory)
        : this(httpClientFactory, DefaultRequestTimeout)
    {
    }

    /// <summary>
    /// Test-only seam: a short <paramref name="requestTimeout"/> so a hang test waits milliseconds.
    /// Internal, so dependency injection always resolves the public constructor above.
    /// </summary>
    internal CouleurTempoProvider(IHttpClientFactory httpClientFactory, TimeSpan requestTimeout)
    {
        _httpClientFactory = httpClientFactory;
        _requestTimeout = requestTimeout;
    }

    public async Task<TempoDayPair> GetDaysAsync(CancellationToken cancellationToken)
    {
        var today = await GetAsync<DayBody>("api/jourTempo/today", cancellationToken).ConfigureAwait(false);
        var tomorrow = await GetAsync<DayBody>("api/jourTempo/tomorrow", cancellationToken).ConfigureAwait(false);

        return new TempoDayPair(ToReport(today), ToReport(tomorrow));
    }

    public async Task<TempoSeason> GetSeasonAsync(CancellationToken cancellationToken)
    {
        var stats = await GetAsync<StatsBody>("api/stats", cancellationToken).ConfigureAwait(false);

        if (string.IsNullOrWhiteSpace(stats.Periode)
            || stats.RedUsed is not { } redUsed || stats.RedRemaining is not { } redRemaining
            || stats.WhiteUsed is not { } whiteUsed || stats.WhiteRemaining is not { } whiteRemaining)
        {
            throw new InvalidOperationException("The provider's season counts were incomplete.");
        }

        // The provider writes "2026-2027"; the glossary (Domain/Tempo/README.md) writes the season
        // with an en dash, and normalising it here means every surface prints the same form.
        return new TempoSeason(stats.Periode.Replace('-', '–'), redUsed, redRemaining, whiteUsed, whiteRemaining);
    }

    private async Task<T> GetAsync<T>(string path, CancellationToken cancellationToken)
        where T : class
    {
        var client = _httpClientFactory.CreateClient(HttpClientName);

        using var timeoutSource = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        timeoutSource.CancelAfter(_requestTimeout);

        try
        {
            using var response = await client
                .GetAsync(new Uri(path, UriKind.Relative), timeoutSource.Token)
                .ConfigureAwait(false);

            if (!response.IsSuccessStatusCode)
            {
                throw new HttpRequestException(
                    $"The Tempo provider answered HTTP {(int)response.StatusCode}.", null, response.StatusCode);
            }

            try
            {
                return await response.Content
                    .ReadFromJsonAsync<T>(timeoutSource.Token)
                    .ConfigureAwait(false)
                    ?? throw new InvalidOperationException("The Tempo provider returned an empty body.");
            }
            catch (JsonException ex)
            {
                throw new InvalidOperationException("The Tempo provider returned malformed JSON.", ex);
            }
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            throw new TimeoutException(
                $"The Tempo provider did not answer within {_requestTimeout.TotalSeconds:0} seconds.");
        }
    }

    /// <summary>codeJour: 0 not announced, 1 Blue, 2 White, 3 Red; anything else is refused.</summary>
    private static TempoDayReport ToReport(DayBody body)
    {
        if (!DateOnly.TryParseExact(body.DateJour, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var date))
        {
            throw new InvalidOperationException("The Tempo provider returned a malformed date.");
        }

        TempoColour? colour = body.CodeJour switch
        {
            0 => null,
            1 => TempoColour.Blue,
            2 => TempoColour.White,
            3 => TempoColour.Red,
            _ => throw new InvalidOperationException(
                $"The Tempo provider returned an unknown day code ({body.CodeJour?.ToString(CultureInfo.InvariantCulture) ?? "none"})."),
        };

        return new TempoDayReport(date, colour);
    }

    private sealed record DayBody(
        [property: JsonPropertyName("dateJour")] string? DateJour,
        [property: JsonPropertyName("codeJour")] int? CodeJour);

    private sealed record StatsBody(
        [property: JsonPropertyName("periode")] string? Periode,
        [property: JsonPropertyName("joursRougesConsommes")] int? RedUsed,
        [property: JsonPropertyName("joursRougesRestants")] int? RedRemaining,
        [property: JsonPropertyName("joursBlancsConsommes")] int? WhiteUsed,
        [property: JsonPropertyName("joursBlancsRestants")] int? WhiteRemaining);
}
