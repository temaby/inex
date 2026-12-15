using inex.Data.Models;
using inex.Services.Models.Records.FamilyReportCategory;

namespace inex.Services.Models.Mappers;

internal static class FamilyReportCategoryMapper
{
    internal static FamilyReportCategoryResponse ToResponse(this FamilyReportCategory category, ISet<int> visibleUsers) =>
        new(category.Id, category.Name, category.Type, category.SortOrder, category.IsActive, category.Revision,
            category.Mappings.Where(mapping => visibleUsers.Contains(mapping.SourceUserId))
                .OrderBy(mapping => mapping.SourceUserId).ThenBy(mapping => mapping.SourceCategoryId)
                .Select(mapping => new FamilyReportCategoryMappingResponse(
                    mapping.SourceUserId, mapping.SourceCategoryId, mapping.IncludeDescendants))
                .ToArray());
}
