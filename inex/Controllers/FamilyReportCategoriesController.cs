using inex.Controllers.Base;
using inex.Services.Models.Records.Base;
using inex.Services.Models.Records.FamilyReportCategory;
using inex.Services.Services.Base;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace inex.Controllers;

[Authorize]
[ApiController]
[ResponseCache(Location = ResponseCacheLocation.None, NoStore = true)]
[Route("api/family-report-categories")]
public sealed class FamilyReportCategoriesController(IFamilyReportCategoryService service) : ApiControllerBase
{
    [HttpGet]
    public async Task<ActionResult<FamilyReportCategoryConfigurationResponse>> List(CancellationToken ct) =>
        Ok(await service.GetAsync(CurrentUserId, ct));

    [HttpGet("{id:int}")]
    public async Task<ActionResult<FamilyReportCategoryResponse>> Get(int id, CancellationToken ct) =>
        Ok(await service.GetAsync(id, CurrentUserId, ct));

    [HttpPost]
    public async Task<ActionResult<CreatedResponse>> Create(CreateFamilyReportCategoryRequest request, CancellationToken ct)
    {
        var created = await service.CreateAsync(request, CurrentUserId, ct);
        return CreatedAtAction(nameof(Get), new { id = created.Id }, created);
    }

    [HttpPut("{id:int}")]
    public async Task<ActionResult<FamilyReportCategoryResponse>> Update(int id, UpdateFamilyReportCategoryRequest request, CancellationToken ct) =>
        Ok(await service.UpdateAsync(id, request, CurrentUserId, ct));

    [HttpDelete("{id:int}")]
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        await service.DeleteAsync(id, CurrentUserId, ct);
        return NoContent();
    }
}
