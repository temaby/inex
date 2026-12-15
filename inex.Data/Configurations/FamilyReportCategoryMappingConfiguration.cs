using inex.Data.Configurations.Base;
using inex.Data.Models;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace inex.Data.Configurations;

public sealed class FamilyReportCategoryMappingConfiguration : EntityConfiguration<FamilyReportCategoryMapping>
{
    public override void Configure(EntityTypeBuilder<FamilyReportCategoryMapping> builder)
    {
        base.Configure(builder);
        builder.HasKey(mapping => new { mapping.OwnerUserId, mapping.SourceCategoryId });
        builder.HasIndex(mapping => new { mapping.FamilyReportCategoryId, mapping.OwnerUserId })
            .HasDatabaseName("IX_family_report_mapping__target_owner");
        builder.HasIndex(mapping => new { mapping.SourceCategoryId, mapping.SourceUserId })
            .HasDatabaseName("IX_family_report_mapping__source_owner");
        builder.HasOne<FamilyReportCategory>().WithMany(category => category.Mappings)
            .HasForeignKey(mapping => new { mapping.FamilyReportCategoryId, mapping.OwnerUserId })
            .HasPrincipalKey(category => new { category.Id, category.OwnerUserId })
            .OnDelete(DeleteBehavior.Cascade).HasConstraintName("family_report_mapping__target_owner__FK");
        builder.HasOne<Category>().WithMany()
            .HasForeignKey(mapping => new { mapping.SourceCategoryId, mapping.SourceUserId })
            .HasPrincipalKey(category => new { category.Id, category.UserId })
            .OnDelete(DeleteBehavior.Cascade).HasConstraintName("family_report_mapping__source_owner__FK");
    }
}
