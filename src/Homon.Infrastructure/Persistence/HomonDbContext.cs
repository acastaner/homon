using Homon.Domain.Alerts;
using Homon.Domain.Auth;
using Homon.Domain.Links;
using Homon.Domain.Messaging;
using Homon.Domain.Monitoring;
using Homon.Domain.Pages;
using Homon.Domain.Tempo;
using Homon.Domain.Weather;
using Homon.Infrastructure.Identity;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;

namespace Homon.Infrastructure.Persistence;

/// <summary>
/// The application's single database context: ASP.NET Core Identity's user and role
/// tables, the API keys, the probes and their groups, the household's links, the
/// administrator's pages, the weather location, the push reporters and their messages, the
/// alert settings and outbox, and the Tempo settings and days.
/// </summary>
/// <remarks>
/// Derives from <see cref="IdentityDbContext{TUser, TRole, TKey}"/> so the role tables
/// exist: authorisation in Homon is role membership (<c>Administrator</c>), which is the
/// simplest model that still admits a second administrator later.
/// </remarks>
public class HomonDbContext(DbContextOptions<HomonDbContext> options)
    : IdentityDbContext<ApplicationUser, IdentityRole<Guid>, Guid>(options)
{
    public DbSet<ApiKey> ApiKeys => Set<ApiKey>();

    public DbSet<Probe> Probes => Set<Probe>();

    public DbSet<ProbeObservation> ProbeObservations => Set<ProbeObservation>();

    public DbSet<ProbeGroup> ProbeGroups => Set<ProbeGroup>();

    public DbSet<Link> Links => Set<Link>();

    public DbSet<Page> Pages => Set<Page>();

    public DbSet<WeatherSettings> WeatherSettings => Set<WeatherSettings>();

    public DbSet<Reporter> Reporters => Set<Reporter>();

    public DbSet<Message> Messages => Set<Message>();

    public DbSet<AlertSettings> AlertSettings => Set<AlertSettings>();

    public DbSet<AlertNotification> AlertNotifications => Set<AlertNotification>();

    public DbSet<TempoSettings> TempoSettings => Set<TempoSettings>();

    public DbSet<TempoDay> TempoDays => Set<TempoDay>();

    protected override void OnModelCreating(ModelBuilder builder)
    {
        base.OnModelCreating(builder);
        builder.ApplyConfigurationsFromAssembly(typeof(HomonDbContext).Assembly);
    }
}
