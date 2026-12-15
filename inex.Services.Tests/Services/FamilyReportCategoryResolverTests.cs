using inex.Data.Models;
using inex.Services.Services;

namespace inex.Services.Tests.Services;

public sealed class FamilyReportCategoryResolverTests
{
    [Fact]
    public void ResolvesAnExactMappingBeforeTheNearestEligibleBranch()
    {
        FamilyReportSourceCategory[] categories =
        [
            Source(1), Source(2, 1), Source(3, 2), Source(4, 3), Source(5, 2), Source(6, 1),
            Source(7, 6), Source(8),
        ];
        var resolver = new FamilyReportCategoryResolver(categories,
            [Assignment(1, 100, true), Assignment(2, 200, true), Assignment(3, 300), Assignment(6, 600)]);

        Assert.Equal(100, resolver.Resolve(1, 1)?.FamilyCategoryId);
        Assert.Equal(300, resolver.Resolve(1, 3)?.FamilyCategoryId);
        Assert.Equal(200, resolver.Resolve(1, 4)?.FamilyCategoryId);
        Assert.Equal(200, resolver.Resolve(1, 5)?.FamilyCategoryId);
        Assert.Equal(100, resolver.Resolve(1, 7)?.FamilyCategoryId);
        Assert.Null(resolver.Resolve(1, 8));
    }

    [Fact]
    public void SkipsInactiveAndIncompatibleTargetsWhileRetainingInactiveSources()
    {
        var mixed = Source(3, 2) with { HasIncome = true };
        var incomeOnly = Source(4, 2) with { HasIncome = true, HasExpense = false };
        var historical = Source(5, 2) with { IsActive = false };
        var resolver = new FamilyReportCategoryResolver(
            [Source(1), Source(2, 1), mixed, incomeOnly, historical],
            [Assignment(1, 100, true), Assignment(2, 200, true) with { IsActive = false }, Assignment(3, 300)]);

        Assert.Equal(100, resolver.Resolve(1, 2)?.FamilyCategoryId);
        Assert.Equal(300, resolver.Resolve(1, 3, FamilyReportCategoryType.Expense));
        Assert.Null(resolver.Resolve(1, 3, FamilyReportCategoryType.Income));
        Assert.Null(resolver.Resolve(1, 4));
        Assert.Equal(100, resolver.Resolve(1, 5)?.FamilyCategoryId);
    }

    [Fact]
    public void UsesCurrentHierarchyAndIgnoresDeletedOrForeignSources()
    {
        var categories = new[] { Source(1), Source(2, 1), Source(3, 2), Source(4, 1) with { SourceUserId = 2 } };
        var reshaped = categories.Where(source => source.Id != 1)
            .Select(source => source.Id == 3 ? source with { ParentId = null } : source);
        FamilyReportCategoryAssignment[] assignments = [Assignment(1, 100, true), Assignment(2, 200, true)];
        var originalResolver = new FamilyReportCategoryResolver(categories, assignments);
        var updatedResolver = new FamilyReportCategoryResolver(reshaped, assignments);

        Assert.Null(originalResolver.Resolve(2, 4));
        Assert.Null(originalResolver.Resolve(2, 1));
        Assert.Equal(200, originalResolver.Resolve(1, 3)?.FamilyCategoryId);
        Assert.Null(updatedResolver.Resolve(1, 1));
        Assert.Null(updatedResolver.Resolve(1, 3));
    }

    [Fact]
    public void RejectsConflictingExplicitAssignments()
    {
        Assert.Throws<ArgumentException>(() => new FamilyReportCategoryResolver(
            [Source(1)], [Assignment(1, 100), Assignment(1, 200)]));
    }

    [Fact]
    public void CyclicLegacyHierarchyTerminates()
    {
        var resolver = new FamilyReportCategoryResolver([Source(1, 2), Source(2, 1)], []);
        Assert.Null(resolver.Resolve(1, 1));
    }

    private static FamilyReportSourceCategory Source(int id, int? parentId = null) =>
        new(1, id, parentId, $"Category {id}", true, false, true);

    private static FamilyReportCategoryAssignment Assignment(int sourceId, int targetId, bool includeDescendants = false) =>
        new(1, sourceId, targetId, FamilyReportCategoryType.Expense, true, includeDescendants);
}
