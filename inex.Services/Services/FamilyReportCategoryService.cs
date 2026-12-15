using inex.Data.Models;
using inex.Data.Repositories.Base;
using inex.Services.Exceptions;
using inex.Services.Models.Mappers;
using inex.Services.Models.Records.Base;
using inex.Services.Models.Records.FamilyReportCategory;
using inex.Services.Services.Authorization;
using inex.Services.Services.Base;
using inex.Services.Validators.FamilyReportCategory;
using Microsoft.EntityFrameworkCore;
using MySqlConnector;

namespace inex.Services.Services;

public sealed class FamilyReportCategoryService(IInExUnitOfWork unitOfWork)
    : InExService(unitOfWork), IFamilyReportCategoryService
{
    public async Task<FamilyReportCategoryConfigurationResponse> GetAsync(int userId, CancellationToken ct)
    {
        await using var atomic = await DbInEx.BeginAtomicAsync(ct);
        var users = await GetParticipantsAsync(userId, ct);
        var visibleUsers = users.Select(user => user.Id).ToHashSet();
        var categories = await GetOwnedCategories(userId, true)
            .OrderBy(category => category.SortOrder).ThenBy(category => category.Id).ToListAsync(ct);
        var sources = await QuerySources(DbInEx, visibleUsers).ToListAsync(ct);

        var assignments = categories.SelectMany(category => category.Mappings
            .Where(mapping => visibleUsers.Contains(mapping.SourceUserId))
            .Select(mapping => new FamilyReportCategoryAssignment(
                mapping.SourceUserId, mapping.SourceCategoryId, category.Id,
                category.Type, category.IsActive, mapping.IncludeDescendants)))
            .ToDictionary(mapping => (mapping.SourceUserId, mapping.SourceCategoryId));
        var resolver = new FamilyReportCategoryResolver(sources, assignments.Values);
        var participantCategories = sources.GroupBy(source => source.SourceUserId)
            .ToDictionary(group => group.Key, group => group.Select(source =>
            {
                var ancestry = resolver.AncestorsAndSelf(source).ToArray();
                var explicitAssignment = assignments.GetValueOrDefault((source.SourceUserId, source.Id));
                var effectiveAssignment = resolver.Resolve(source.SourceUserId, source.Id);
                return new FamilyReportSourceCategoryResponse(
                    source.Id, ancestry.Length > 1 ? ancestry[1].Id : null, source.Name,
                    string.Join(" → ", ancestry.Reverse().Select(category => category.Name)),
                    source.IsActive, source.HasIncome, source.HasExpense,
                    explicitAssignment?.FamilyCategoryId, effectiveAssignment?.FamilyCategoryId,
                    effectiveAssignment?.SourceCategoryId != source.Id ? effectiveAssignment?.SourceCategoryId : null);
            }).OrderBy(source => source.Path, StringComparer.CurrentCultureIgnoreCase).ToArray());
        var participants = users.Select(user => new FamilyReportParticipantResponse(
            user.Id, user.Name, user.Id == userId, participantCategories.GetValueOrDefault(user.Id) ?? [])).ToArray();
        int mappedCount = participants.Sum(participant => participant.Categories.Count(source => source.EffectiveFamilyCategoryId.HasValue));

        await atomic.CommitAsync(ct);
        return new(categories.Select(category => category.ToResponse(visibleUsers)).ToArray(), participants,
            new FamilyReportCategoryCoverageResponse(mappedCount, sources.Count));
    }

    public async Task<FamilyReportCategoryResponse> GetAsync(int id, int userId, CancellationToken ct)
    {
        await using var atomic = await DbInEx.BeginAtomicAsync(ct);
        var visibleUsers = (await GetParticipantsAsync(userId, ct)).Select(user => user.Id).ToHashSet();
        var category = await FindCategoryAsync(id, userId, true, ct);
        await atomic.CommitAsync(ct);
        return category.ToResponse(visibleUsers);
    }

    public async Task<CreatedResponse> CreateAsync(CreateFamilyReportCategoryRequest request, int userId, CancellationToken ct)
    {
        var category = await SaveAsync(userId, request, null, null, ct);
        return new(category.Id);
    }

    public async Task<FamilyReportCategoryResponse> UpdateAsync(
        int id, UpdateFamilyReportCategoryRequest request, int userId, CancellationToken ct)
    {
        var fields = new CreateFamilyReportCategoryRequest(request.Name, request.Type, request.SortOrder, request.IsActive, request.Mappings);
        return await SaveAsync(userId, fields, id, request.Revision, ct);
    }

    public override Task DeleteAsync(IEnumerable<int> ids, int userId, CancellationToken ct = default)
    {
        int[] categoryIds = ids.Distinct().ToArray();
        return RunWriteAsync(async () =>
        {
            await GetParticipantsAsync(userId, ct);
            var categories = await DbInEx.FamilyReportCategoryRepository
                .Get(false, category => category.OwnerUserId == userId && categoryIds.Contains(category.Id))
                .ToListAsync(ct);
            if (categories.Count != categoryIds.Length)
                throw CategoryUnavailable();
            DbInEx.FamilyReportCategoryRepository.Delete(categories);
            return await DbInEx.SaveAsync(ct);
        }, ct);
    }

    private Task<FamilyReportCategoryResponse> SaveAsync(
        int userId, CreateFamilyReportCategoryRequest request, int? id, Guid? revision, CancellationToken ct) =>
        RunWriteAsync(async () =>
        {
            var visibleUsers = (await GetParticipantsAsync(userId, ct)).Select(user => user.Id).ToHashSet();
            var category = id.HasValue
                ? await FindCategoryAsync(id.Value, userId, false, ct)
                : new FamilyReportCategory { OwnerUserId = userId, CreatedBy = userId };
            if (id.HasValue && category.Revision != revision)
                throw ConfigurationConflict();

            var requestedMappings = new Dictionary<int, SetFamilyReportCategoryMappingRequest>();
            foreach (var mapping in request.Mappings)
            {
                if (!visibleUsers.Contains(mapping.SourceUserId))
                    throw SourceUnavailable();
                if (!requestedMappings.TryAdd(mapping.SourceCategoryId, mapping))
                    throw new DomainRuleException("family-category-mapping-conflict", "A source category may only be mapped once.");
            }

            string normalizedName = CreateFamilyReportCategoryValidator.NormalizeName(request.Name);
            if (await DbInEx.FamilyReportCategoryRepository.Get(true, existing => existing.OwnerUserId == userId
                    && existing.Type == request.Type && existing.NormalizedName == normalizedName && existing.Id != category.Id)
                .AnyAsync(ct))
                throw new DomainRuleException("family-category-duplicate-name", "A category with this name and type already exists.");
            await ValidateMappingsAsync(category, request.Type, visibleUsers, requestedMappings, ct);

            category.Name = request.Name.Trim();
            category.NormalizedName = normalizedName;
            category.Type = request.Type;
            category.SortOrder = request.SortOrder;
            category.IsActive = request.IsActive;
            category.Revision = Guid.NewGuid();
            category.UpdatedBy = userId;

            // Replace mappings the master can see in this request, and keep retained revoked mappings.
            foreach (var existing in category.Mappings.Where(mapping => visibleUsers.Contains(mapping.SourceUserId)).ToArray())
            {
                if (requestedMappings.Remove(existing.SourceCategoryId, out var updated))
                    existing.IncludeDescendants = updated.IncludeDescendants;
                else
                {
                    category.Mappings.Remove(existing);
                    DbInEx.FamilyReportCategoryMappingRepository.Delete(existing);
                }
            }

            foreach (var mapping in requestedMappings.Values)
            {
                category.Mappings.Add(new FamilyReportCategoryMapping
                {
                    OwnerUserId = userId,
                    SourceUserId = mapping.SourceUserId,
                    SourceCategoryId = mapping.SourceCategoryId,
                    IncludeDescendants = mapping.IncludeDescendants,
                    CreatedBy = userId,
                });
            }

            if (!id.HasValue)
                DbInEx.FamilyReportCategoryRepository.Create(category);
            await DbInEx.SaveAsync(ct);
            return category.ToResponse(visibleUsers);
        }, ct);

    private async Task ValidateMappingsAsync(FamilyReportCategory category, FamilyReportCategoryType type,
        HashSet<int> visibleUsers, Dictionary<int, SetFamilyReportCategoryMappingRequest> requestedMappings,
        CancellationToken ct)
    {
        if (requestedMappings.Count == 0) return;

        int[] sourceIds = requestedMappings.Keys.ToArray();
        // Validate the requested (owner, category) pairs against a freshly authorized category population.
        var sources = await QuerySources(DbInEx, visibleUsers, sourceIds).ToDictionaryAsync(source => source.Id, ct);
        foreach (var requested in requestedMappings.Values)
        {
            if (!sources.TryGetValue(requested.SourceCategoryId, out var source) || source.SourceUserId != requested.SourceUserId)
                throw SourceUnavailable();
            if (!source.Supports(type))
                throw new DomainRuleException("family-category-source-type", "The source category does not support this transaction direction.");
        }

        if (await DbInEx.FamilyReportCategoryMappingRepository.Get(true, mapping =>
                mapping.OwnerUserId == category.OwnerUserId && mapping.FamilyReportCategoryId != category.Id
                && sourceIds.Contains(mapping.SourceCategoryId)).AnyAsync(ct))
            throw new DomainRuleException("family-category-mapping-conflict", "A source category already has an explicit mapping.");
    }

    internal static IQueryable<FamilyReportSourceCategory> QuerySources(
        IInExUnitOfWork db, HashSet<int> visibleUsers, int[]? sourceIds = null)
    {
        var categories = db.CategoryRepository.Get(true, source => visibleUsers.Contains(source.UserId)
            && !source.IsSystem && (source.SystemCode == null || source.SystemCode == string.Empty));
        if (sourceIds is not null)
            categories = categories.Where(source => sourceIds.Contains(source.Id));
        return categories.Select(source => new FamilyReportSourceCategory(
            source.UserId, source.Id, source.ParentCategoryId,
            string.IsNullOrEmpty(source.Name) ? source.Key : source.Name, source.IsEnabled,
            source.Transactions.Any(transaction => transaction.UserId == source.UserId && transaction.Value > 0),
            source.Transactions.Any(transaction => transaction.UserId == source.UserId && transaction.Value < 0)));
    }

    private async Task<List<Participant>> GetParticipantsAsync(int userId, CancellationToken ct)
    {
        var linked = await LinkedAccountReadScopeResolver.ActiveLinks(DbInEx, userId)
            .Select(link => new { Id = link.LinkedUserId, Name = link.LinkedUser.UserName ?? string.Empty })
            .Distinct().OrderBy(user => user.Name).ThenBy(user => user.Id)
            .Select(user => new Participant(user.Id, user.Name)).ToListAsync(ct);
        if (linked.Count == 0)
            throw new ResourceNotFoundException("Family report configuration is unavailable.");

        var owner = await DbInEx.UserRepository.Get(true, user => user.Id == userId)
            .Select(user => new Participant(user.Id, user.UserName ?? string.Empty)).SingleAsync(ct);
        linked.Insert(0, owner);
        return linked;
    }

    private IQueryable<FamilyReportCategory> GetOwnedCategories(int userId, bool noTracking) =>
        DbInEx.FamilyReportCategoryRepository.Get(noTracking, category => category.OwnerUserId == userId, category => category.Mappings);

    private async Task<FamilyReportCategory> FindCategoryAsync(int id, int userId, bool noTracking, CancellationToken ct) =>
        await GetOwnedCategories(userId, noTracking).SingleOrDefaultAsync(category => category.Id == id, ct) ?? throw CategoryUnavailable();

    private async Task<T> RunWriteAsync<T>(Func<Task<T>> write, CancellationToken ct)
    {
        await using var atomic = await DbInEx.BeginAtomicAsync(ct);
        try
        {
            var result = await write();
            await atomic.CommitAsync(ct);
            return result;
        }
        catch (DbUpdateConcurrencyException)
        {
            throw ConfigurationConflict();
        }
        catch (DbUpdateException error) when (error.InnerException is MySqlException { Number: 1062 or 1205 or 1213 })
        {
            throw ConfigurationConflict();
        }
        catch (MySqlException error) when (error.Number is 1205 or 1213)
        {
            throw ConfigurationConflict();
        }
    }

    private static ResourceNotFoundException CategoryUnavailable() => new("Family report category is unavailable.");
    private static ResourceNotFoundException SourceUnavailable() => new("Source category is unavailable.");
    private static ConflictException ConfigurationConflict() => new("family-category-conflict");

    private sealed record Participant(int Id, string Name);
}
