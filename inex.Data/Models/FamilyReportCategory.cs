using System.ComponentModel.DataAnnotations.Schema;
using inex.Data.Models.Base;

namespace inex.Data.Models;

public enum FamilyReportCategoryType
{
    Income = 1,
    Expense = 2,
}

[Table("family_report_category")]
public sealed class FamilyReportCategory : AuditableEntity
{
    [Column("family_report_category_pk")]
    public int Id { get; set; }

    [Column("owner_user_fk")]
    public int OwnerUserId { get; set; }

    [Column("name")]
    public string Name { get; set; } = string.Empty;

    [Column("normalized_name")]
    public string NormalizedName { get; set; } = string.Empty;

    [Column("type")]
    public FamilyReportCategoryType Type { get; set; }

    [Column("sort_order")]
    public int SortOrder { get; set; }

    [Column("is_active")]
    public bool IsActive { get; set; }

    [Column("revision")]
    public Guid Revision { get; set; }

    public ICollection<FamilyReportCategoryMapping> Mappings { get; } = new List<FamilyReportCategoryMapping>();
}
