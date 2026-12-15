using inex.Data.Models;

namespace inex.Services.Models.Records.FamilyReportCategory;

public sealed record UpdateFamilyReportCategoryRequest(
    string Name, FamilyReportCategoryType Type, int SortOrder, bool IsActive,
    IReadOnlyList<SetFamilyReportCategoryMappingRequest> Mappings, Guid Revision);
