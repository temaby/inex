using inex.Data.Models;

namespace inex.Services.Services;

public sealed record FamilyReportSourceCategory(
    int SourceUserId, int Id, int? ParentId, string Name, bool IsActive, bool HasIncome, bool HasExpense)
{
    public bool Supports(FamilyReportCategoryType type) => type switch
    {
        FamilyReportCategoryType.Income => HasIncome || !HasExpense,
        FamilyReportCategoryType.Expense => HasExpense || !HasIncome,
        _ => false,
    };
}

public sealed record FamilyReportCategoryAssignment(
    int SourceUserId, int SourceCategoryId, int FamilyCategoryId,
    FamilyReportCategoryType Type, bool IsActive, bool IncludeDescendants);

/// <summary>Resolves an authorized snapshot of personal categories and family assignments.</summary>
public sealed class FamilyReportCategoryResolver(
    IEnumerable<FamilyReportSourceCategory> categories,
    IEnumerable<FamilyReportCategoryAssignment> assignments)
{
    private readonly Dictionary<(int UserId, int CategoryId), FamilyReportSourceCategory> _categories =
        categories.ToDictionary(source => (source.SourceUserId, source.Id));

    private readonly Dictionary<(int UserId, int CategoryId), FamilyReportCategoryAssignment> _assignments =
        assignments.ToDictionary(assignment => (assignment.SourceUserId, assignment.SourceCategoryId));

    public FamilyReportCategoryAssignment? Resolve(int sourceUserId, int sourceCategoryId)
    {
        if (!_categories.TryGetValue((sourceUserId, sourceCategoryId), out var source))
            return null;

        foreach (var category in AncestorsAndSelf(source))
        {
            if (_assignments.TryGetValue((sourceUserId, category.Id), out var assignment)
                && assignment.IsActive && category.Supports(assignment.Type) && source.Supports(assignment.Type)
                && (category.Id == source.Id || assignment.IncludeDescendants))
                return assignment;
        }

        return null;
    }

    public int? Resolve(int sourceUserId, int sourceCategoryId, FamilyReportCategoryType transactionType)
    {
        var assignment = Resolve(sourceUserId, sourceCategoryId);
        return assignment?.Type == transactionType ? assignment.FamilyCategoryId : null;
    }

    internal IEnumerable<FamilyReportSourceCategory> AncestorsAndSelf(FamilyReportSourceCategory source)
    {
        var visited = new HashSet<int>();
        for (FamilyReportSourceCategory? category = source;
            category is not null && visited.Add(category.Id);
            category = category.ParentId is int parentId
                ? _categories.GetValueOrDefault((source.SourceUserId, parentId))
                : null)
            yield return category;
    }
}
