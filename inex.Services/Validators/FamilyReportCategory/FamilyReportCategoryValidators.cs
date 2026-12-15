using System.Text;
using FluentValidation;
using inex.Data.Configurations;
using inex.Services.Models.Records.FamilyReportCategory;

namespace inex.Services.Validators.FamilyReportCategory;

public sealed class CreateFamilyReportCategoryValidator : AbstractValidator<CreateFamilyReportCategoryRequest>
{
    public CreateFamilyReportCategoryValidator()
    {
        RuleFor(request => request.Name).Cascade(CascadeMode.Stop)
            .NotEmpty().WithMessage("name.required")
            .MaximumLength(FamilyReportCategoryConfiguration.NameMaxLength).WithMessage("name.max_length")
            .Must(name => NormalizeName(name).Length <= FamilyReportCategoryConfiguration.NameMaxLength)
            .WithMessage("name.max_length");
        RuleFor(request => request.Type).IsInEnum().WithMessage("family-category-type");
        RuleFor(request => request.SortOrder).GreaterThanOrEqualTo(0).WithMessage("family-category-sort-order");
        RuleFor(request => request.Mappings).NotNull().WithMessage("family-category-mappings-required");
        RuleForEach(request => request.Mappings).NotNull().WithMessage("family-category-source-unavailable")
            .ChildRules(mapping =>
            {
                mapping.RuleFor(item => item.SourceUserId).GreaterThan(0).WithMessage("family-category-source-unavailable");
                mapping.RuleFor(item => item.SourceCategoryId).GreaterThan(0).WithMessage("family-category-source-unavailable");
            });
    }

    internal static string NormalizeName(string name) =>
        name.Normalize(NormalizationForm.FormKC).Trim().ToUpperInvariant();
}

public sealed class UpdateFamilyReportCategoryValidator : AbstractValidator<UpdateFamilyReportCategoryRequest>
{
    public UpdateFamilyReportCategoryValidator(IValidator<CreateFamilyReportCategoryRequest> createValidator)
    {
        RuleFor(request => request.Revision).NotEmpty().WithMessage("family-category-conflict");
        RuleFor(request => new CreateFamilyReportCategoryRequest(
            request.Name, request.Type, request.SortOrder, request.IsActive, request.Mappings))
            .SetValidator(createValidator);
    }
}
