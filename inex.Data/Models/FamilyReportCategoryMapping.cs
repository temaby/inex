using System.ComponentModel.DataAnnotations.Schema;
using inex.Data.Models.Base;

namespace inex.Data.Models;

[Table("family_report_category_mapping")]
public sealed class FamilyReportCategoryMapping : AuditableEntity
{
    [Column("owner_user_fk")]
    public int OwnerUserId { get; set; }

    [Column("source_category_fk")]
    public int SourceCategoryId { get; set; }

    [Column("source_user_fk")]
    public int SourceUserId { get; set; }

    [Column("family_report_category_fk")]
    public int FamilyReportCategoryId { get; set; }

    [Column("include_descendants")]
    public bool IncludeDescendants { get; set; }
}
