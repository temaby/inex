using inex.Services.Models.Records.Base;
using inex.Services.Models.Records.FamilyReportCategory;

namespace inex.Services.Services.Base;

public interface IFamilyReportCategoryService : IInExService
{
    Task<FamilyReportCategoryConfigurationResponse> GetAsync(int userId, CancellationToken ct);
    Task<FamilyReportCategoryResponse> GetAsync(int id, int userId, CancellationToken ct);
    Task<CreatedResponse> CreateAsync(CreateFamilyReportCategoryRequest request, int userId, CancellationToken ct);
    Task<FamilyReportCategoryResponse> UpdateAsync(int id, UpdateFamilyReportCategoryRequest request, int userId, CancellationToken ct);
}
