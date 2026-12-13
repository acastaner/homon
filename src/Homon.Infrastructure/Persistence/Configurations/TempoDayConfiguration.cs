using Homon.Domain.Tempo;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Homon.Infrastructure.Persistence.Configurations;

internal sealed class TempoDayConfiguration : IEntityTypeConfiguration<TempoDay>
{
    public void Configure(EntityTypeBuilder<TempoDay> builder)
    {
        builder.ToTable("TempoDays");

        // The date is the identity: one row per Tempo day, upserted by every fetch that sees it.
        // Never generated: a DateOnly key has no sensible database default anyway.
        builder.HasKey(d => d.Date);
        builder.Property(d => d.Date).ValueGeneratedNever();

        // String, like every other enum in the schema (ProbeConfiguration's Kind).
        builder.Property(d => d.Colour)
            .HasConversion<string>()
            .HasMaxLength(20)
            .IsRequired();

        builder.Property(d => d.FetchedAt).IsRequired();
    }
}
