using inex.Data.Configurations.Base;
using inex.Data.Models;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace inex.Data.Configurations;

public sealed class FamilyReportCategoryConfiguration : EntityConfiguration<FamilyReportCategory>
{
    public const int NameMaxLength = 255;

    public override void Configure(EntityTypeBuilder<FamilyReportCategory> builder)
    {
        base.Configure(builder);
        builder.HasKey(category => category.Id);
        builder.HasAlternateKey(category => new { category.Id, category.OwnerUserId })
            .HasName("AK_family_report_category__id_owner");
        builder.Property(category => category.Name).HasMaxLength(NameMaxLength).IsRequired();
        builder.Property(category => category.NormalizedName).HasMaxLength(NameMaxLength)
            .UseCollation("utf8mb4_bin").IsRequired();
        builder.Property(category => category.Type).HasConversion<int>();
        builder.Property(category => category.Revision).IsConcurrencyToken();
        builder.HasIndex(category => new { category.OwnerUserId, category.Type, category.NormalizedName })
            .IsUnique().HasDatabaseName("UX_family_report_category__owner_type_name");
        builder.HasOne<AppUser>().WithMany().HasForeignKey(category => category.OwnerUserId)
            .OnDelete(DeleteBehavior.Cascade).HasConstraintName("family_report_category__user__FK");
        builder.ToTable(table =>
        {
            table.HasCheckConstraint("CK_family_report_category__type", "`type` IN (1, 2)");
            table.HasCheckConstraint("CK_family_report_category__name", "CHAR_LENGTH(`normalized_name`) > 0");
            table.HasCheckConstraint("CK_family_report_category__sort_order", "`sort_order` >= 0");
        });
    }
}
