using Homon.Domain.Alerts;
using Homon.Domain.Monitoring;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Homon.Infrastructure.Persistence.Configurations;

internal sealed class AlertNotificationConfiguration : IEntityTypeConfiguration<AlertNotification>
{
    /// <summary>
    /// The unique index that keeps one Tempo email per Tempo day. Named, not left to EF's
    /// convention, because <c>TempoFetcher</c> matches a unique violation by this name: a
    /// violation of any other constraint must not be mistaken for "already queued".
    /// </summary>
    public const string TempoDayIndexName = "UX_AlertNotifications_Kind_TempoDay";

    public void Configure(EntityTypeBuilder<AlertNotification> builder)
    {
        builder.ToTable("AlertNotifications");

        builder.HasKey(n => n.Id);

        // Identity long key, as for ProbeObservations: an append-mostly, time-ordered table.
        builder.Property(n => n.Id).ValueGeneratedOnAdd();

        // Strings, not ints, for the same reason as Probe.Kind — a dump stays readable.
        builder.Property(n => n.Kind).HasConversion<string>().HasMaxLength(20).IsRequired();

        builder.Property(n => n.State).HasConversion<string>().HasMaxLength(20).IsRequired();

        builder.Property(n => n.ProbeName).HasMaxLength(AlertNotification.ProbeNameMaxLength).IsRequired();

        builder.Property(n => n.Detail).HasMaxLength(AlertNotification.DetailMaxLength);

        builder.Property(n => n.LastError).HasMaxLength(AlertNotification.LastErrorMaxLength);

        builder.Property(n => n.OccurredAt).IsRequired();

        builder.Property(n => n.NextAttemptAt).IsRequired();

        // SetNull, not Cascade: the row is a record of what was mailed and ProbeName is a
        // snapshot, so deleting a probe must not erase the history of its alerts.
        builder.HasOne<Probe>()
            .WithMany()
            .HasForeignKey(n => n.ProbeId)
            .OnDelete(DeleteBehavior.SetNull);

        // The dispatcher's query: Pending rows that are due.
        builder.HasIndex(n => new { n.State, n.NextAttemptAt });

        // The deliveries list (newest first) and the retention sweep.
        builder.HasIndex(n => n.OccurredAt);

        // One Tempo email per Tempo day (docs/ARCHITECTURE.md §3.33). The database is the guard,
        // not a check in code: a check-then-add would leave two overlapping fetches free to both
        // add. Filtered to rows with a day, so Down, Up and Test rows (no day) are never compared.
        // Kind is in the key so another day-carrying kind could later share the column.
        builder.HasIndex(n => new { n.Kind, n.TempoDay })
            .IsUnique()
            .HasFilter("\"TempoDay\" IS NOT NULL")
            .HasDatabaseName(TempoDayIndexName);
    }
}
