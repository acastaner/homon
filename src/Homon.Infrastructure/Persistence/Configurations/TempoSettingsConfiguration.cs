using Homon.Domain.Tempo;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Homon.Infrastructure.Persistence.Configurations;

internal sealed class TempoSettingsConfiguration : IEntityTypeConfiguration<TempoSettings>
{
    public void Configure(EntityTypeBuilder<TempoSettings> builder)
    {
        builder.ToTable("TempoSettings");

        builder.HasKey(s => s.Id);

        // Like AlertSettings, the singleton invariant (at most one row, always at
        // TempoSettings.SingletonId) is held by that constant being the only id ever written,
        // not by a database constraint.

        // A primitive collection (text[]) of colour names, not a child table: three possible
        // values. The element conversion keeps the schema's string-enum convention inside the
        // array too, where the default would store integers.
        builder.PrimitiveCollection(s => s.AlertColours)
            .IsRequired()
            .ElementType()
            .HasConversion<string>();

        builder.Property(s => s.LastFetchDetail).HasMaxLength(TempoSettings.DetailMaxLength);

        builder.Property(s => s.LastFetchToday).HasConversion<string>().HasMaxLength(20);

        builder.Property(s => s.LastFetchTomorrow).HasConversion<string>().HasMaxLength(20);

        builder.Property(s => s.CreatedAt).IsRequired();

        builder.Property(s => s.UpdatedAt).IsRequired();
    }
}
