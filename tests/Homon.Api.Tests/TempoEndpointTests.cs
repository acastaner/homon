using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Homon.Api.Authentication;
using Homon.Domain.Auth;
using Homon.Domain.Tempo;
using Homon.Infrastructure.Persistence;
using Homon.Infrastructure.Tempo;
using Microsoft.AspNetCore.Hosting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Options;

namespace Homon.Api.Tests;

/// <summary>
/// <c>/api/v1/tempo</c> over HTTP on a database-backed host whose <see cref="ITempoProvider"/> is a
/// <see cref="StubTempoProvider"/> and whose <see cref="TimeProvider"/> is a
/// <see cref="FixedTimeProvider"/>, so Paris time is pinned and nothing reaches the network.
/// </summary>
public class TempoEndpointTests(TempoEndpointTests.TempoFactory factory) : IClassFixture<TempoEndpointTests.TempoFactory>
{
    /// <summary>14:00 Paris on Monday 14 December 2026 (winter, UTC+1).</summary>
    private static readonly DateTimeOffset Dec14At1400Paris = new(2026, 12, 14, 13, 0, 0, TimeSpan.Zero);

    private static readonly DateOnly Dec14 = new(2026, 12, 14);

    private static readonly string[] RedOnly = ["red"];

    private static readonly string[] RedAndWhite = ["red", "white"];

    private static readonly string[] BlueOnly = ["blue"];

    // ---- Fresh install and settings -------------------------------------------------------

    // AC-1
    [DatabaseFact]
    public async Task AC1_on_a_fresh_database_GET_tempo_answers_204()
    {
        await ResetAsync();
        using var client = TestClient.Create(factory);

        var response = await client.GetAsync("/api/v1/tempo");

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
    }

    // AC-2
    [DatabaseFact]
    public async Task AC2_on_a_fresh_database_the_settings_say_off_Red_and_White_and_no_last_fetch()
    {
        await ResetAsync();
        using var client = await SignedInAsync();

        var response = await client.GetAsync("/api/v1/tempo/settings");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.False(body.GetProperty("isEnabled").GetBoolean());
        Assert.Equal(["red", "white"], Colours(body));
        Assert.Equal(JsonValueKind.Null, body.GetProperty("lastFetch").ValueKind);
    }

    // AC-3
    [DatabaseFact]
    public async Task AC3_PUT_saves_the_switch_and_the_alert_colours()
    {
        await ResetAsync();
        using var client = await SignedInAsync();

        var put = await client.PutAsJsonAsync("/api/v1/tempo/settings", new { isEnabled = true, alertColours = RedOnly });
        Assert.Equal(HttpStatusCode.OK, put.StatusCode);

        var body = await (await client.GetAsync("/api/v1/tempo/settings")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(body.GetProperty("isEnabled").GetBoolean());
        Assert.Equal(["red"], Colours(body));
    }

    // AC-4
    [DatabaseFact]
    public async Task AC4_switching_the_module_on_fetches_before_answering_and_carries_that_fetch()
    {
        await ResetAsync();
        factory.Provider.Days = () => StubTempoProvider.Pair(Dec14, TempoColour.Blue, TempoColour.Red);
        using var client = await SignedInAsync();

        var put = await client.PutAsJsonAsync("/api/v1/tempo/settings", new { isEnabled = true, alertColours = RedAndWhite });

        Assert.Equal(HttpStatusCode.OK, put.StatusCode);
        Assert.Equal(1, factory.Provider.DaysCalls);
        var lastFetch = (await put.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("lastFetch");
        Assert.Equal(Dec14At1400Paris, lastFetch.GetProperty("at").GetDateTimeOffset());
        Assert.True(lastFetch.GetProperty("succeeded").GetBoolean());
        Assert.Equal("blue", lastFetch.GetProperty("today").GetString());
        Assert.Equal("red", lastFetch.GetProperty("tomorrow").GetString());
        Assert.Equal(JsonValueKind.Null, lastFetch.GetProperty("detail").ValueKind);
    }

    // AC-5
    [DatabaseFact]
    public async Task AC5_a_PUT_that_leaves_the_module_on_does_not_call_the_provider()
    {
        await ResetAsync(isEnabled: true);
        using var client = await SignedInAsync();

        var put = await client.PutAsJsonAsync("/api/v1/tempo/settings", new { isEnabled = true, alertColours = BlueOnly });

        Assert.Equal(HttpStatusCode.OK, put.StatusCode);
        Assert.Equal(0, factory.Provider.DaysCalls);
    }

    // OQ-6: a failed switch-on fetch does not fail the PUT.
    [DatabaseFact]
    public async Task A_switch_on_whose_fetch_fails_still_saves_and_reports_the_failure()
    {
        await ResetAsync();
        factory.Provider.Days = () => throw new HttpRequestException("The Tempo provider answered HTTP 503.");
        using var client = await SignedInAsync();

        var put = await client.PutAsJsonAsync("/api/v1/tempo/settings", new { isEnabled = true, alertColours = Array.Empty<string>() });

        Assert.Equal(HttpStatusCode.OK, put.StatusCode);
        var body = await put.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(body.GetProperty("isEnabled").GetBoolean());
        Assert.False(body.GetProperty("lastFetch").GetProperty("succeeded").GetBoolean());
        Assert.Equal("The Tempo provider answered HTTP 503.", body.GetProperty("lastFetch").GetProperty("detail").GetString());
    }

    // AC-6
    [DatabaseTheory]
    [InlineData("""["green"]""")]
    [InlineData("""["red","red"]""")]
    [InlineData("""["red",null]""")]
    public async Task AC6_unknown_or_duplicate_alert_colours_answer_400_keyed_alertColours_and_save_nothing(string colours)
    {
        await ResetAsync();
        using var client = await SignedInAsync();

        var put = await client.PutAsync(
            "/api/v1/tempo/settings",
            new StringContent($$"""{"isEnabled":true,"alertColours":{{colours}}}""", Encoding.UTF8, "application/json"));

        Assert.Equal(HttpStatusCode.BadRequest, put.StatusCode);
        var problem = await put.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(problem.GetProperty("errors").TryGetProperty("alertColours", out _));

        var settings = await (await client.GetAsync("/api/v1/tempo/settings")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.False(settings.GetProperty("isEnabled").GetBoolean());
        Assert.Equal(["red", "white"], Colours(settings));
        Assert.Equal(0, factory.Provider.DaysCalls);
    }

    // AC-6: any subset, none included.
    [DatabaseFact]
    public async Task AC6_an_empty_alert_colour_list_is_accepted()
    {
        await ResetAsync(isEnabled: true);
        using var client = await SignedInAsync();

        var put = await client.PutAsJsonAsync("/api/v1/tempo/settings", new { isEnabled = true, alertColours = Array.Empty<string>() });

        Assert.Equal(HttpStatusCode.OK, put.StatusCode);
        Assert.Empty(Colours(await put.Content.ReadFromJsonAsync<JsonElement>()));
    }

    // AC-7
    [DatabaseFact]
    public async Task AC7_a_PUT_without_application_json_is_refused_415_and_saves_nothing()
    {
        await ResetAsync();
        using var client = await SignedInAsync();

        var put = await client.PutAsync(
            "/api/v1/tempo/settings",
            new StringContent("""{"isEnabled":true,"alertColours":["red"]}""", Encoding.UTF8, "text/plain"));

        Assert.Equal(HttpStatusCode.UnsupportedMediaType, put.StatusCode);
        var settings = await (await client.GetAsync("/api/v1/tempo/settings")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.False(settings.GetProperty("isEnabled").GetBoolean());
    }

    // ---- Reader endpoint ------------------------------------------------------------------

    // AC-8
    [DatabaseFact]
    public async Task AC8_GET_tempo_returns_today_and_tomorrow_with_server_computed_Paris_spans_and_now()
    {
        await ResetAsync(isEnabled: true, rows: [Row(Dec14, TempoColour.White)]);
        using var client = TestClient.Create(factory);

        var body = await GetTempoAsync(client);

        var today = body.GetProperty("today");
        Assert.Equal("2026-12-14", today.GetProperty("date").GetString());
        Assert.Equal("white", today.GetProperty("colour").GetString());
        AssertInstant("2026-12-14T06:00+01:00", today.GetProperty("start"));
        AssertInstant("2026-12-15T06:00+01:00", today.GetProperty("end"));

        var tomorrow = body.GetProperty("tomorrow");
        Assert.Equal("2026-12-15", tomorrow.GetProperty("date").GetString());
        AssertInstant("2026-12-15T06:00+01:00", tomorrow.GetProperty("start"));
        AssertInstant("2026-12-16T06:00+01:00", tomorrow.GetProperty("end"));

        Assert.Equal(Dec14At1400Paris, body.GetProperty("now").GetDateTimeOffset());
    }

    // AC-9
    [DatabaseFact]
    public async Task AC9_with_a_row_for_tomorrow_tomorrow_is_announced_with_its_colour()
    {
        await ResetAsync(isEnabled: true, rows: [Row(Dec14, TempoColour.Blue), Row(Dec14.AddDays(1), TempoColour.Red)]);
        using var client = TestClient.Create(factory);

        var tomorrow = (await GetTempoAsync(client)).GetProperty("tomorrow");

        Assert.Equal("announced", tomorrow.GetProperty("state").GetString());
        Assert.Equal("red", tomorrow.GetProperty("colour").GetString());
    }

    // AC-10
    [DatabaseFact]
    public async Task AC10_with_no_row_for_tomorrow_before_18_00_Paris_tomorrow_is_not_announced()
    {
        await ResetAsync(isEnabled: true, rows: [Row(Dec14, TempoColour.Blue)]);
        factory.Clock.Set(new DateTimeOffset(2026, 12, 14, 16, 59, 0, TimeSpan.Zero)); // 17:59 Paris
        using var client = TestClient.Create(factory);

        var tomorrow = (await GetTempoAsync(client)).GetProperty("tomorrow");

        Assert.Equal("notAnnounced", tomorrow.GetProperty("state").GetString());
        Assert.Equal(JsonValueKind.Null, tomorrow.GetProperty("colour").ValueKind);
    }

    // AC-11
    [DatabaseTheory]
    [InlineData("2026-12-14T17:00:00Z")] // 18:00 Paris on today's date
    [InlineData("2026-12-14T22:30:00Z")] // 23:30 Paris
    [InlineData("2026-12-15T02:00:00Z")] // 03:00 Paris the next morning, still the 14th's Tempo day
    public async Task AC11_with_no_row_for_tomorrow_at_or_after_18_00_Paris_tomorrow_is_unknown(string instant)
    {
        await ResetAsync(isEnabled: true, rows: [Row(Dec14, TempoColour.Blue)]);
        factory.Clock.Set(DateTimeOffset.Parse(instant, CultureInfo.InvariantCulture));
        using var client = TestClient.Create(factory);

        var tomorrow = (await GetTempoAsync(client)).GetProperty("tomorrow");

        Assert.Equal("unknown", tomorrow.GetProperty("state").GetString());
        Assert.Equal(JsonValueKind.Null, tomorrow.GetProperty("colour").ValueKind);
    }

    // AC-12
    [DatabaseFact]
    public async Task AC12_at_03_00_Paris_on_the_15th_today_is_the_14th_and_tomorrow_the_15th()
    {
        await ResetAsync(isEnabled: true, rows: [Row(Dec14, TempoColour.Red), Row(Dec14.AddDays(1), TempoColour.White)]);
        factory.Clock.Set(new DateTimeOffset(2026, 12, 15, 2, 0, 0, TimeSpan.Zero));
        using var client = TestClient.Create(factory);

        var body = await GetTempoAsync(client);

        Assert.Equal("2026-12-14", body.GetProperty("today").GetProperty("date").GetString());
        Assert.Equal("red", body.GetProperty("today").GetProperty("colour").GetString());
        Assert.Equal("2026-12-15", body.GetProperty("tomorrow").GetProperty("date").GetString());
        Assert.Equal("announced", body.GetProperty("tomorrow").GetProperty("state").GetString());
    }

    // AC-13
    [DatabaseFact]
    public async Task AC13_after_a_successful_fetch_GET_tempo_carries_the_season_counts()
    {
        await ResetAsync(isEnabled: true);
        factory.Provider.Season = () => new TempoSeason("2026–2027", RedUsed: 5, RedRemaining: 17, WhiteUsed: 15, WhiteRemaining: 28);
        using var client = await SignedInAsync();
        Assert.Equal(HttpStatusCode.OK, (await PostFetchAsync(client)).StatusCode);

        var season = (await GetTempoAsync(client)).GetProperty("season");

        Assert.Equal("2026–2027", season.GetProperty("label").GetString());
        Assert.Equal(5, season.GetProperty("redUsed").GetInt32());
        Assert.Equal(17, season.GetProperty("redRemaining").GetInt32());
        Assert.Equal(15, season.GetProperty("whiteUsed").GetInt32());
        Assert.Equal(28, season.GetProperty("whiteRemaining").GetInt32());
    }

    // AC-14
    [DatabaseFact]
    public async Task AC14_with_no_row_for_today_and_a_failed_last_fetch_GET_tempo_answers_503_problem()
    {
        await ResetAsync(isEnabled: true);
        factory.Provider.Days = () => throw new HttpRequestException("down");
        using var client = await SignedInAsync();
        await PostFetchAsync(client);

        var response = await client.GetAsync("/api/v1/tempo");

        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(503, problem.GetProperty("status").GetInt32());
        Assert.False(string.IsNullOrEmpty(problem.GetProperty("title").GetString()));
    }

    // AC-15, the open half.
    [DatabaseFact]
    public async Task AC15_by_default_an_anonymous_GET_tempo_is_answered()
    {
        await ResetAsync(isEnabled: true, rows: [Row(Dec14, TempoColour.Blue)]);
        using var anonymous = TestClient.Create(factory);

        Assert.Equal(HttpStatusCode.OK, (await anonymous.GetAsync("/api/v1/tempo")).StatusCode);
    }

    // AC-15, the gated half. Needs no database: the reader policy refuses before the handler runs.
    [Fact]
    public async Task AC15_once_readers_must_sign_in_an_anonymous_GET_tempo_answers_401()
    {
        using var gated = new ReaderGatedFactory();
        using var client = TestClient.Create(gated);

        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/v1/tempo")).StatusCode);
    }

    // ---- Fetch now ------------------------------------------------------------------------

    // AC-16
    [DatabaseFact]
    public async Task AC16_POST_fetch_with_the_module_on_answers_200_with_the_new_last_fetch()
    {
        await ResetAsync(isEnabled: true);
        factory.Provider.Days = () => StubTempoProvider.Pair(Dec14, TempoColour.White, null);
        using var client = await SignedInAsync();

        var response = await PostFetchAsync(client);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(1, factory.Provider.DaysCalls);
        var lastFetch = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(Dec14At1400Paris, lastFetch.GetProperty("at").GetDateTimeOffset());
        Assert.True(lastFetch.GetProperty("succeeded").GetBoolean());
        Assert.Equal("white", lastFetch.GetProperty("today").GetString());
        Assert.Equal(JsonValueKind.Null, lastFetch.GetProperty("tomorrow").ValueKind);
    }

    // AC-17
    [DatabaseFact]
    public async Task AC17_POST_fetch_while_a_fetch_is_running_answers_409_at_once_without_calling_the_provider_again()
    {
        await ResetAsync(isEnabled: true);
        factory.Provider.Hold();
        using var client = await SignedInAsync();

        var first = PostFetchAsync(client);
        await factory.Provider.Entered.WaitAsync(TimeSpan.FromSeconds(10));

        var second = await PostFetchAsync(client).WaitAsync(TimeSpan.FromSeconds(10));

        Assert.Equal(HttpStatusCode.Conflict, second.StatusCode);
        Assert.Equal("application/problem+json", second.Content.Headers.ContentType?.MediaType);
        Assert.Equal(1, factory.Provider.DaysCalls);

        factory.Provider.Release();
        Assert.Equal(HttpStatusCode.OK, (await first).StatusCode);
    }

    // AC-18
    [DatabaseFact]
    public async Task AC18_POST_fetch_with_the_module_off_answers_409_and_does_not_call_the_provider()
    {
        await ResetAsync(isEnabled: false);
        using var client = await SignedInAsync();

        var response = await PostFetchAsync(client);

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.False(string.IsNullOrEmpty(problem.GetProperty("detail").GetString()));
        Assert.Equal(0, factory.Provider.DaysCalls);
    }

    // AC-19
    [DatabaseFact]
    public async Task AC19_POST_fetch_without_application_json_answers_415()
    {
        await ResetAsync(isEnabled: true);
        using var client = await SignedInAsync();

        var response = await client.PostAsync("/api/v1/tempo/fetch", null);

        Assert.Equal(HttpStatusCode.UnsupportedMediaType, response.StatusCode);
        Assert.Equal(0, factory.Provider.DaysCalls);
    }

    // AC-20
    [DatabaseTheory]
    [InlineData(ApiKeyScope.Read)]
    [InlineData(ApiKeyScope.ReadWrite)]
    public async Task AC20_anonymous_callers_get_401_and_any_api_key_403_on_the_admin_routes(ApiKeyScope scope)
    {
        await ResetAsync(isEnabled: true);
        string presented;
        using (var serviceScope = factory.Services.CreateScope())
        {
            var database = serviceScope.ServiceProvider.GetRequiredService<HomonDbContext>();
            (_, presented) = await new ApiKeyIssuer(database, TimeProvider.System).IssueAsync($"tempo {scope}", scope);
        }

        using var anonymous = TestClient.Create(factory);
        using var keyed = TestClient.Create(factory);
        keyed.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", presented);

        var body = new { isEnabled = false, alertColours = RedOnly };

        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.GetAsync("/api/v1/tempo/settings")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await keyed.GetAsync("/api/v1/tempo/settings")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.PutAsJsonAsync("/api/v1/tempo/settings", body)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await keyed.PutAsJsonAsync("/api/v1/tempo/settings", body)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await PostFetchAsync(anonymous)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await PostFetchAsync(keyed)).StatusCode);
        Assert.Equal(0, factory.Provider.DaysCalls);
    }

    // ---- Configuration --------------------------------------------------------------------

    // AC-33
    [Fact]
    public void AC33_the_test_host_runs_with_the_hosted_poller_disabled()
    {
        using var host = new HomonApiFactory();

        Assert.False(host.Services.GetRequiredService<IOptions<TempoOptions>>().Value.PollerEnabled);
    }

    // AC-41
    [Fact]
    public void AC41_with_no_Tempo_Provider_set_the_host_resolves_the_CouleurTempo_provider()
    {
        using var host = new HomonApiFactory();

        Assert.IsType<CouleurTempoProvider>(host.Services.GetRequiredService<ITempoProvider>());
    }

    // AC-41
    [Fact]
    public void AC41_with_Tempo_Provider_Fake_the_host_resolves_the_Fake_provider()
    {
        using var host = new ProviderFactory(Environments.Development, "Fake");

        Assert.IsType<FakeTempoProvider>(host.Services.GetRequiredService<ITempoProvider>());
    }

    // AC-42
    [Fact]
    public void AC42_a_Production_host_with_Tempo_Provider_Fake_refuses_to_start()
    {
        using var host = new ProviderFactory(Environments.Production, "Fake");

        var exception = Assert.ThrowsAny<Exception>(() => host.Services);

        Assert.Contains("Tempo:Provider=Fake", Flatten(exception), StringComparison.Ordinal);
    }

    // ---- Helpers --------------------------------------------------------------------------

    private static TempoDay Row(DateOnly date, TempoColour colour) =>
        new() { Date = date, Colour = colour, FetchedAt = new DateTimeOffset(2026, 12, 13, 10, 45, 0, TimeSpan.Zero) };

    private static string[] Colours(JsonElement settings) =>
        settings.GetProperty("alertColours").EnumerateArray().Select(c => c.GetString()!).ToArray();

    private static void AssertInstant(string expected, JsonElement actual)
    {
        var expectedValue = DateTimeOffset.Parse(expected, CultureInfo.InvariantCulture);
        var actualValue = actual.GetDateTimeOffset();

        // Both the instant and the Paris offset it is written with.
        Assert.Equal(expectedValue, actualValue);
        Assert.Equal(expectedValue.Offset, actualValue.Offset);
    }

    private static async Task<JsonElement> GetTempoAsync(HttpClient client)
    {
        var response = await client.GetAsync("/api/v1/tempo");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        return await response.Content.ReadFromJsonAsync<JsonElement>();
    }

    private static Task<HttpResponseMessage> PostFetchAsync(HttpClient client) =>
        client.PostAsync("/api/v1/tempo/fetch", JsonContent.Create(new { }));

    private async Task<HttpClient> SignedInAsync()
    {
        var client = TestClient.Create(factory);
        var signIn = await client.SignInAsync();
        Assert.True(signIn.IsSuccessStatusCode);

        return client;
    }

    /// <summary>
    /// Puts this class's shared database clone, stub and clock back to a known state: every test
    /// here starts from it.
    /// </summary>
    private async Task ResetAsync(bool? isEnabled = null, TempoDay[]? rows = null)
    {
        factory.Provider.Reset();
        factory.Clock.Set(Dec14At1400Paris);

        using var scope = factory.Services.CreateScope();
        var database = scope.ServiceProvider.GetRequiredService<HomonDbContext>();

        await database.TempoDays.ExecuteDeleteAsync();
        await database.TempoSettings.ExecuteDeleteAsync();

        if (isEnabled is { } enabled)
        {
            database.TempoSettings.Add(new TempoSettings { IsEnabled = enabled, CreatedAt = Dec14At1400Paris, UpdatedAt = Dec14At1400Paris });
        }

        database.TempoDays.AddRange(rows ?? []);
        await database.SaveChangesAsync();
    }

    private static string Flatten(Exception exception)
    {
        var messages = new List<string>();

        for (Exception? current = exception; current is not null; current = current.InnerException)
        {
            messages.Add(current.Message);
        }

        return string.Join(" | ", messages);
    }

    /// <summary>
    /// An <see cref="ApiDatabaseFactory"/> with the Tempo provider replaced by a
    /// <see cref="StubTempoProvider"/> and the host's clock by a <see cref="FixedTimeProvider"/>.
    /// </summary>
    public sealed class TempoFactory : ApiDatabaseFactory
    {
        public StubTempoProvider Provider { get; } = new();

        public FixedTimeProvider Clock { get; } = new(Dec14At1400Paris);

        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            base.ConfigureWebHost(builder);

            builder.ConfigureServices(services =>
            {
                services.RemoveAll<ITempoProvider>();
                services.AddSingleton<ITempoProvider>(Provider);
                services.RemoveAll<TimeProvider>();
                services.AddSingleton<TimeProvider>(Clock);
            });
        }
    }

    /// <summary>A <see cref="HomonApiFactory"/> with <c>Auth:RequireSignInForReaders</c> forced on.</summary>
    private sealed class ReaderGatedFactory : HomonApiFactory
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            base.ConfigureWebHost(builder);

            builder.ConfigureAppConfiguration((_, configuration) =>
                configuration.AddInMemoryCollection(new Dictionary<string, string?>
                {
                    ["Auth:RequireSignInForReaders"] = "true",
                }));
        }
    }

    /// <summary>
    /// A host in a given environment with a given <c>Tempo:Provider</c>. Email goes to Resend so a
    /// Production host is refused for the Tempo setting alone, not for the factory's Log transport.
    /// </summary>
    private sealed class ProviderFactory(string environment, string provider) : HomonApiFactory
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            base.ConfigureWebHost(builder);

            builder.UseEnvironment(environment);
            builder.ConfigureAppConfiguration((_, configuration) =>
                configuration.AddInMemoryCollection(new Dictionary<string, string?>
                {
                    ["Tempo:Provider"] = provider,
                    ["Email:Transport"] = "Resend",
                }));
        }
    }
}
