using System.Net.Http.Json;
using inex.Data;
using inex.Data.Models;
using inex.Services.Models.Records.Base;
using inex.Services.Models.Records.FamilyReportCategory;
using inex.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace inex.Tests.FamilyReportCategories;

[Collection(IntegrationTestCollection.Name)]
public sealed class FamilyReportCategoriesControllerTests(InExWebApplicationFactory factory)
    : IClassFixture<InExWebApplicationFactory>
{
    private const string Route = "/api/family-report-categories";

    [Fact]
    public async Task PersistsCrudAndResolvesBranchesWithoutChangingThePersonalTree()
    {
        var (master, masterId) = await CreateUserAsync();
        var (_, linkedId) = await CreateUserAsync();
        await LinkAsync(masterId, linkedId);
        var initial = await ReadAsync<FamilyReportCategoryConfigurationResponse>(await master.GetAsync(Route));
        int expectedTotal = initial.Coverage.TotalCount + 6;
        int ownSourceId = await SourceAsync(masterId, "Home");
        int rootId = await SourceAsync(linkedId, "Shopping");
        int groceriesId = await SourceAsync(linkedId, "Groceries", rootId);
        int marketId = await SourceAsync(linkedId, "Market", groceriesId, active: false);
        int clothingId = await SourceAsync(linkedId, "Clothing", rootId);
        int unmappedId = await SourceAsync(linkedId, "Travel");

        var branch = Request("Shopping", mappings: [new(linkedId, rootId, true), new(masterId, ownSourceId, false)]);
        var branchTarget = await CreateAsync(master, branch);
        var overrideRequest = Request("Food", mappings: [new(linkedId, groceriesId, true)]);
        var overrideTarget = await CreateAsync(master, overrideRequest);
        var configuration = await ReadAsync<FamilyReportCategoryConfigurationResponse>(await master.GetAsync(Route));
        var linkedSources = configuration.Participants.Single(p => p.UserId == linkedId).Categories.ToDictionary(c => c.Id);
        Assert.Equal(new FamilyReportCategoryCoverageResponse(5, expectedTotal), configuration.Coverage);
        Assert.Equal(overrideTarget.Id, linkedSources[groceriesId].ExplicitFamilyCategoryId);
        Assert.Equal(overrideTarget.Id, linkedSources[marketId].EffectiveFamilyCategoryId);
        Assert.Equal(groceriesId, linkedSources[marketId].InheritedFromCategoryId);
        Assert.Equal("Shopping → Groceries → Market", linkedSources[marketId].Path);
        Assert.False(linkedSources[marketId].IsActive);
        Assert.Equal(branchTarget.Id, linkedSources[clothingId].EffectiveFamilyCategoryId);
        Assert.Null(linkedSources[unmappedId].EffectiveFamilyCategoryId);
        Assert.Contains(branchTarget.Mappings, mapping => mapping.SourceUserId == masterId && mapping.SourceCategoryId == ownSourceId);

        var inactive = await ReadAsync<FamilyReportCategoryResponse>(await master.PutAsJsonAsync(
            $"{Route}/{overrideTarget.Id}", Update(overrideTarget, overrideRequest with { IsActive = false, SortOrder = 4 })));
        Assert.False(inactive.IsActive);
        Assert.Equal(4, inactive.SortOrder);
        Assert.Single(inactive.Mappings);
        Assert.NotEqual(overrideTarget.Revision, inactive.Revision);
        Assert.Equal(HttpStatusCode.Conflict, (await master.PutAsJsonAsync(
            $"{Route}/{overrideTarget.Id}", Update(overrideTarget, overrideRequest))).StatusCode);

        var removed = await ReadAsync<FamilyReportCategoryResponse>(await master.PutAsJsonAsync(
            $"{Route}/{overrideTarget.Id}", Update(inactive, overrideRequest with { Name = "Groceries", Mappings = [] })));
        Assert.Empty(removed.Mappings);
        Assert.Equal("Groceries", removed.Name);
        Assert.Equal(HttpStatusCode.NoContent, (await master.DeleteAsync($"{Route}/{branchTarget.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await master.GetAsync($"{Route}/{branchTarget.Id}")).StatusCode);
        configuration = await ReadAsync<FamilyReportCategoryConfigurationResponse>(await master.GetAsync(Route));
        Assert.Equal(new FamilyReportCategoryCoverageResponse(0, expectedTotal), configuration.Coverage);
        Assert.Equal(rootId, configuration.Participants.Single(p => p.UserId == linkedId)
            .Categories.Single(c => c.Id == groceriesId).ParentId);
    }

    [Fact]
    public async Task RejectsNameAndMappingConflictsAndValidatesTransactionDirection()
    {
        var (master, masterId) = await CreateUserAsync();
        var (_, linkedId) = await CreateUserAsync();
        await LinkAsync(masterId, linkedId);
        int sourceId = await SourceAsync(linkedId, "Salary");
        int systemId = await SourceAsync(linkedId, "Correction", system: true);
        await WithDbAsync(db => db.Transactions.Add(new Transaction
        {
            UserId = linkedId, CategoryId = sourceId, Value = 10, Created = DateTime.UtcNow, Updated = DateTime.UtcNow,
        }));

        var income = Request("Salary", FamilyReportCategoryType.Income, [new(linkedId, sourceId, false)]);
        var existing = await CreateAsync(master, income);
        await AssertRuleAsync(await master.PostAsJsonAsync(Route, income with { Name = "  ｓＡＬＡＲＹ  ", Mappings = [] }),
            "family-category-duplicate-name");
        await CreateAsync(master, Request("Salary"));
        await AssertRuleAsync(await master.PostAsJsonAsync(Route, income with { Name = "Second income" }),
            "family-category-mapping-conflict");
        await AssertRuleAsync(await master.PostAsJsonAsync(Route,
            income with { Name = "Duplicates", Mappings = [income.Mappings[0], income.Mappings[0]] }),
            "family-category-mapping-conflict");
        await AssertRuleAsync(await master.PutAsJsonAsync($"{Route}/{existing.Id}",
            Update(existing, income with { Name = "Expenses", Type = FamilyReportCategoryType.Expense })), "family-category-source-type");
        Assert.Equal(HttpStatusCode.NotFound, (await master.PostAsJsonAsync(Route,
            Request("Correction", mappings: [new(linkedId, systemId, false)]))).StatusCode);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await master.PostAsJsonAsync(Route, Request(" "))).StatusCode);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await master.PostAsJsonAsync(Route, Request("Invalid", (FamilyReportCategoryType)99))).StatusCode);
        var unchanged = await ReadAsync<FamilyReportCategoryResponse>(await master.GetAsync($"{Route}/{existing.Id}"));
        Assert.Equal(existing.Revision, unchanged.Revision);
        Assert.Equal(income.Mappings[0].SourceCategoryId, Assert.Single(unchanged.Mappings).SourceCategoryId);
    }

    [Fact]
    public async Task DeniesDirectUnauthorizedRequestsAndHidesRevokedConfigurationUntilAccessReturns()
    {
        var (master, masterId) = await CreateUserAsync();
        var (linked, linkedId) = await CreateUserAsync();
        var (_, secondLinkedId) = await CreateUserAsync();
        var (otherMaster, otherMasterId) = await CreateUserAsync();
        var (_, outsiderId) = await CreateUserAsync();
        await LinkAsync(masterId, linkedId);
        await LinkAsync(masterId, secondLinkedId);
        await LinkAsync(otherMasterId, outsiderId);
        int linkedSourceId = await SourceAsync(linkedId, "Linked");
        int outsiderCategoryId = await SourceAsync(outsiderId, "Outsider");
        using var anonymous = factory.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.GetAsync(Route)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await linked.GetAsync(Route)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await linked.PostAsJsonAsync(Route, Request("Forbidden"))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await master.PostAsJsonAsync(Route,
            Request("Wrong owner", mappings: [new(linkedId, outsiderCategoryId, true)]))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await master.PostAsJsonAsync(Route,
            Request("Outsider", mappings: [new(outsiderId, outsiderCategoryId, true)]))).StatusCode);

        var request = Request("Household", mappings: [new(linkedId, linkedSourceId, true)]);
        var category = await CreateAsync(master, request);
        await CreateAsync(otherMaster, Request("Household"));
        foreach (var other in new[] { linked, otherMaster })
        {
            Assert.Equal(HttpStatusCode.NotFound, (await other.GetAsync($"{Route}/{category.Id}")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await other.PutAsJsonAsync($"{Route}/{category.Id}", Update(category, request))).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await other.DeleteAsync($"{Route}/{category.Id}")).StatusCode);
        }

        await SetLinkStatusAsync(masterId, linkedId, UserAccountLinkStatus.Revoked);
        var configuration = await ReadAsync<FamilyReportCategoryConfigurationResponse>(await master.GetAsync(Route));
        Assert.DoesNotContain(configuration.Participants, participant => participant.UserId == linkedId);
        Assert.Empty(Assert.Single(configuration.Categories).Mappings);
        Assert.Equal(0, configuration.Coverage.MappedCount);
        Assert.Equal(HttpStatusCode.NotFound, (await master.PutAsJsonAsync($"{Route}/{category.Id}", Update(category, request))).StatusCode);
        var renamed = await ReadAsync<FamilyReportCategoryResponse>(await master.PutAsJsonAsync(
            $"{Route}/{category.Id}", Update(category, request with { Name = "Home", Mappings = [] })));
        Assert.Empty(renamed.Mappings);

        await SetLinkStatusAsync(masterId, linkedId, UserAccountLinkStatus.Active);
        var restored = await ReadAsync<FamilyReportCategoryResponse>(await master.GetAsync($"{Route}/{category.Id}"));
        Assert.Equal(linkedId, Assert.Single(restored.Mappings).SourceUserId);
        Assert.Equal("Home", restored.Name);
    }

    private static CreateFamilyReportCategoryRequest Request(string name,
        FamilyReportCategoryType type = FamilyReportCategoryType.Expense,
        IReadOnlyList<SetFamilyReportCategoryMappingRequest>? mappings = null) =>
        new(name, type, 0, true, mappings ?? []);

    private static UpdateFamilyReportCategoryRequest Update(FamilyReportCategoryResponse stored, CreateFamilyReportCategoryRequest request) =>
        new(request.Name, request.Type, request.SortOrder, request.IsActive, request.Mappings, stored.Revision);

    private static async Task<FamilyReportCategoryResponse> CreateAsync(HttpClient client, CreateFamilyReportCategoryRequest request)
    {
        using var response = await client.PostAsJsonAsync(Route, request);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var created = await ReadAsync<CreatedResponse>(response);
        return await ReadAsync<FamilyReportCategoryResponse>(await client.GetAsync($"{Route}/{created.Id}"));
    }

    private static async Task<T> ReadAsync<T>(HttpResponseMessage response)
    {
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<T>()) ?? throw new InvalidOperationException("Expected a JSON response body.");
    }

    private static async Task AssertRuleAsync(HttpResponseMessage response, string rule)
    {
        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(rule, problem.GetProperty("rule").GetString());
    }

    private async Task<(HttpClient Client, int Id)> CreateUserAsync()
    {
        string username = $"family-{Guid.NewGuid():N}";
        var client = await factory.CreateAuthenticatedClientAsync($"{username}@example.com", username);
        var profile = await ReadAsync<JsonElement>(await client.GetAsync("/api/auth/me"));
        return (client, profile.GetProperty("id").GetInt32());
    }

    private async Task<int> SourceAsync(int userId, string name, int? parentId = null, bool active = true, bool system = false)
    {
        var source = new Category
        {
            UserId = userId, ParentCategoryId = parentId, Name = name, Key = Guid.NewGuid().ToString("N"),
            IsEnabled = active, IsSystem = system, SystemCode = system ? "correction" : null,
        };
        await WithDbAsync(db => db.Categories.Add(source));
        return source.Id;
    }

    private Task LinkAsync(int masterId, int linkedId) => WithDbAsync(db => db.UserAccountLinks.Add(new UserAccountLink
    {
        MasterUserId = masterId, LinkedUserId = linkedId, Status = UserAccountLinkStatus.Active,
        CreatedAt = DateTime.UtcNow, AcceptedAt = DateTime.UtcNow,
    }));

    private Task SetLinkStatusAsync(int masterId, int linkedId, UserAccountLinkStatus status) => WithDbAsync(db =>
    {
        db.UserAccountLinks.Single(link => link.MasterUserId == masterId && link.LinkedUserId == linkedId).Status = status;
    });

    private async Task WithDbAsync(Action<InExDbContext> configure)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<InExDbContext>();
        configure(db);
        await db.SaveChangesAsync();
    }
}
