using inex.Data.Models;

namespace inex.Services.Models.Records.FamilyReportCategory;

public sealed record CreateFamilyReportCategoryRequest(
    string Name, FamilyReportCategoryType Type, int SortOrder, bool IsActive,
    IReadOnlyList<SetFamilyReportCategoryMappingRequest> Mappings);

public sealed record SetFamilyReportCategoryMappingRequest(
    int SourceUserId, int SourceCategoryId, bool IncludeDescendants);
