using inex.Data.Models;

namespace inex.Services.Models.Records.FamilyReportCategory;

public sealed record FamilyReportCategoryResponse(
    int Id, string Name, FamilyReportCategoryType Type, int SortOrder, bool IsActive,
    Guid Revision, IReadOnlyList<FamilyReportCategoryMappingResponse> Mappings);

public sealed record FamilyReportCategoryMappingResponse(
    int SourceUserId, int SourceCategoryId, bool IncludeDescendants);

public sealed record FamilyReportCategoryConfigurationResponse(
    IReadOnlyList<FamilyReportCategoryResponse> Categories,
    IReadOnlyList<FamilyReportParticipantResponse> Participants,
    FamilyReportCategoryCoverageResponse Coverage);

public sealed record FamilyReportParticipantResponse(
    int UserId, string Username, bool IsMaster, IReadOnlyList<FamilyReportSourceCategoryResponse> Categories);

public sealed record FamilyReportSourceCategoryResponse(
    int Id, int? ParentId, string Name, string Path, bool IsActive, bool HasIncome, bool HasExpense,
    int? ExplicitFamilyCategoryId, int? EffectiveFamilyCategoryId, int? InheritedFromCategoryId);

public sealed record FamilyReportCategoryCoverageResponse(int MappedCount, int TotalCount);
