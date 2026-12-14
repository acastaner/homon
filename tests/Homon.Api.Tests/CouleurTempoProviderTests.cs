using System.Net;
using Homon.Domain.Tempo;
using Homon.Infrastructure.Tempo;

namespace Homon.Api.Tests;

/// <summary>
/// The api-couleur-tempo.fr provider through a stub HTTP handler: it never reaches the network.
/// The bodies are the live shapes captured on 2026-12-13 (factory job f002, notes.md §3); if the
/// provider changes them, refresh these from a fresh curl, because the gate otherwise stays green
/// on the Fake provider while the real integration has broken.
/// </summary>
public class CouleurTempoProviderTests
{
    private const string TodayBody =
        """{"dateJour":"2026-12-13","codeJour":1,"periode":"2026-2027","libCouleur":"Bleu"}""";

    private const string TomorrowBody =
        """{"dateJour":"2026-12-14","codeJour":2,"periode":"2026-2027","libCouleur":"Blanc"}""";

    private const string StatsBody =
        """{"periode":"2026-2027","bissextile":false,"dernierJourInclus":"2026-12-13","joursBleusConsommes":86,"joursBlancsConsommes":14,"joursRougesConsommes":4,"joursBleusRestants":214,"joursBlancsRestants":29,"joursRougesRestants":18}""";

    // AC-34
    [Theory]
    [InlineData(1, TempoColour.Blue)]
    [InlineData(2, TempoColour.White)]
    [InlineData(3, TempoColour.Red)]
    public async Task AC34_codeJour_1_2_3_parse_to_Blue_White_Red_with_the_date_from_dateJour(int code, TempoColour expected)
    {
        var (provider, handler) = MakeProvider();
        handler.Handler = (request, _) => Task.FromResult(request.RequestUri!.AbsolutePath switch
        {
            "/api/jourTempo/today" => Ok($$"""{"dateJour":"2026-12-13","codeJour":{{code}},"periode":"2026-2027"}"""),
            "/api/jourTempo/tomorrow" => Ok(TomorrowBody),
            _ => new HttpResponseMessage(HttpStatusCode.NotFound),
        });

        var days = await provider.GetDaysAsync(CancellationToken.None);

        Assert.Equal(new TempoDayReport(new DateOnly(2026, 12, 13), expected), days.Today);
        Assert.Equal(new TempoDayReport(new DateOnly(2026, 12, 14), TempoColour.White), days.Tomorrow);
    }

    // AC-35
    [Fact]
    public async Task AC35_codeJour_0_parses_to_not_announced()
    {
        var (provider, handler) = MakeProvider();
        handler.Handler = (request, _) => Task.FromResult(request.RequestUri!.AbsolutePath == "/api/jourTempo/today"
            ? Ok(TodayBody)
            : Ok("""{"dateJour":"2026-12-14","codeJour":0,"periode":"2026-2027","libCouleur":"Inconnu"}"""));

        var days = await provider.GetDaysAsync(CancellationToken.None);

        Assert.Equal(new TempoDayReport(new DateOnly(2026, 12, 14), null), days.Tomorrow);
    }

    // AC-36
    [Theory]
    [InlineData(-1)]
    [InlineData(4)]
    public async Task AC36_a_codeJour_outside_0_to_3_throws(int code)
    {
        var (provider, handler) = MakeProvider();
        handler.Handler = (_, _) =>
            Task.FromResult(Ok($$"""{"dateJour":"2026-12-13","codeJour":{{code}},"periode":"2026-2027"}"""));

        await Assert.ThrowsAnyAsync<Exception>(() => provider.GetDaysAsync(CancellationToken.None));
    }

    // AC-36, the date half: a malformed dateJour is refused too.
    [Fact]
    public async Task AC36_a_malformed_dateJour_throws()
    {
        var (provider, handler) = MakeProvider();
        handler.Handler = (_, _) =>
            Task.FromResult(Ok("""{"dateJour":"13/12/2026","codeJour":1,"periode":"2026-2027"}"""));

        await Assert.ThrowsAnyAsync<Exception>(() => provider.GetDaysAsync(CancellationToken.None));
    }

    // AC-37
    [Theory]
    [InlineData("{not json")]
    [InlineData("")]
    [InlineData("null")]
    public async Task AC37_malformed_JSON_throws(string body)
    {
        var (provider, handler) = MakeProvider();
        handler.Handler = (_, _) => Task.FromResult(Ok(body));

        await Assert.ThrowsAnyAsync<Exception>(() => provider.GetDaysAsync(CancellationToken.None));
        await Assert.ThrowsAnyAsync<Exception>(() => provider.GetSeasonAsync(CancellationToken.None));
    }

    // AC-38
    [Theory]
    [InlineData(HttpStatusCode.InternalServerError)]
    [InlineData(HttpStatusCode.NotFound)]
    [InlineData(HttpStatusCode.TooManyRequests)]
    public async Task AC38_a_non_success_status_throws(HttpStatusCode status)
    {
        var (provider, handler) = MakeProvider();
        handler.Handler = (_, _) => Task.FromResult(new HttpResponseMessage(status)
        {
            Content = new StringContent(TodayBody),
        });

        await Assert.ThrowsAnyAsync<Exception>(() => provider.GetDaysAsync(CancellationToken.None));
        await Assert.ThrowsAnyAsync<Exception>(() => provider.GetSeasonAsync(CancellationToken.None));
    }

    // AC-39
    [Fact]
    public async Task AC39_the_stats_payload_parses_to_the_season_label_and_red_and_white_counts()
    {
        var (provider, handler) = MakeProvider();
        handler.Handler = (request, _) => Task.FromResult(request.RequestUri!.AbsolutePath == "/api/stats"
            ? Ok(StatsBody)
            : new HttpResponseMessage(HttpStatusCode.NotFound));

        var season = await provider.GetSeasonAsync(CancellationToken.None);

        // The provider writes a hyphen; the glossary writes the season with an en dash (OQ-10).
        Assert.Equal(new TempoSeason("2026–2027", RedUsed: 4, RedRemaining: 18, WhiteUsed: 14, WhiteRemaining: 29), season);
    }

    // AC-40
    [Fact]
    public async Task AC40_a_call_that_does_not_answer_within_its_timeout_throws()
    {
        var (provider, handler) = MakeProvider(TimeSpan.FromMilliseconds(50));
        handler.Handler = async (_, cancellationToken) =>
        {
            await Task.Delay(Timeout.Infinite, cancellationToken);
            return Ok(TodayBody);
        };

        await Assert.ThrowsAsync<TimeoutException>(() => provider.GetDaysAsync(CancellationToken.None));
        await Assert.ThrowsAsync<TimeoutException>(() => provider.GetSeasonAsync(CancellationToken.None));
    }

    [Fact]
    public async Task The_provider_asks_the_named_client_for_the_three_documented_paths()
    {
        var (provider, handler) = MakeProvider();
        var paths = new List<string>();
        handler.Handler = (request, _) =>
        {
            paths.Add(request.RequestUri!.AbsolutePath);
            return Task.FromResult(request.RequestUri.AbsolutePath switch
            {
                "/api/jourTempo/today" => Ok(TodayBody),
                "/api/jourTempo/tomorrow" => Ok(TomorrowBody),
                _ => Ok(StatsBody),
            });
        };

        await provider.GetDaysAsync(CancellationToken.None);
        await provider.GetSeasonAsync(CancellationToken.None);

        Assert.Equal(["/api/jourTempo/today", "/api/jourTempo/tomorrow", "/api/stats"], paths);
    }

    private static HttpResponseMessage Ok(string body) =>
        new(HttpStatusCode.OK) { Content = new StringContent(body, System.Text.Encoding.UTF8, "application/json") };

    private static (CouleurTempoProvider Provider, StubHttpMessageHandler Handler) MakeProvider(TimeSpan? requestTimeout = null)
    {
        var handler = new StubHttpMessageHandler();
        var httpClientFactory = new FakeHttpClientFactory(
            CouleurTempoProvider.HttpClientName, handler, new Uri("https://www.api-couleur-tempo.fr/"));

        var provider = requestTimeout is { } timeout
            ? new CouleurTempoProvider(httpClientFactory, timeout)
            : new CouleurTempoProvider(httpClientFactory);

        return (provider, handler);
    }
}
