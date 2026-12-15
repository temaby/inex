using inex.Data;
using inex.Data.Models;
using inex.Data.Repositories;
using inex.Services.Exceptions;
using inex.Services.Models.Records.FamilyReportCategory;
using inex.Services.Services;
using inex.Services.Services.Base;
using inex.Tests.Infrastructure;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.DependencyInjection;
using MySqlConnector;

namespace inex.Tests.FamilyReportCategories;

public sealed class ApprovedFamilyReportMySqlFactAttribute : FactAttribute
{
    public ApprovedFamilyReportMySqlFactAttribute()
    {
        if (Environment.GetEnvironmentVariable("INEX_FAMILY_MYSQL_APPROVED") != "1" ||
            string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("INEX_FAMILY_MYSQL_CONNECTION")))
            Skip = "Requires a separately approved disposable MySQL database.";
    }
}

public sealed class FamilyReportCategoryMySqlTests
{
    [ApprovedFamilyReportMySqlFact]
    public async Task MigrationServiceQueriesConcurrencyAndCascadesWorkOnMySql()
    {
        await using var db = CreateContext();
        await db.Database.MigrateAsync();
        // The account overview migration is not discovered on a fresh EF database.
        // Match the account schema required by the existing Family Dashboard read path.
        if (!await db.Database.SqlQuery<int>($"""
            SELECT 1 AS `Value` FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'account' AND COLUMN_NAME = 'is_favourite'
            """).AnyAsync())
            await db.Database.ExecuteSqlRawAsync("ALTER TABLE `account` ADD COLUMN `is_favourite` tinyint(1) NOT NULL DEFAULT TRUE");
        var usd = await db.Currencies.FirstAsync();
        string suffix = Guid.NewGuid().ToString("N");
        var master = new AppUser { UserName = $"family-master-{suffix}", CurrencyId = usd.Id };
        var linked = new AppUser { UserName = $"family-linked-{suffix}", CurrencyId = usd.Id };
        db.Users.AddRange(master, linked);
        await db.SaveChangesAsync();
        var link = new UserAccountLink { MasterUserId = master.Id, LinkedUserId = linked.Id, Status = UserAccountLinkStatus.Active };
        var root = new Category { UserId = linked.Id, Key = "shopping", Name = "Shopping", IsEnabled = true };
        var child = new Category { UserId = linked.Id, Key = "groceries", Name = "Groceries", ParentCategory = root, IsEnabled = true };
        var removable = new Category { UserId = linked.Id, Key = "pharmacy", Name = "Pharmacy", IsEnabled = true };
        var unassigned = new Category { UserId = linked.Id, Key = "travel", Name = "Travel", IsEnabled = true };
        var account = new Account
        {
            UserId = linked.Id, CurrencyId = usd.Id, Key = "family-test-account", Name = "Verification account", IsEnabled = true,
        };
        db.AddRange(link, child, removable, unassigned, account);
        await db.SaveChangesAsync();
        DateTime postingDate = DateTime.UtcNow.Date;
        db.Transactions.Add(new Transaction
        {
            AccountId = account.Id, UserId = linked.Id, CategoryId = child.Id, Value = -30, Created = postingDate,
        });
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();

        var service = CreateService(db);
        var request = new CreateFamilyReportCategoryRequest("Shopping", FamilyReportCategoryType.Expense, 0, true,
            [new(linked.Id, root.Id, true), new(linked.Id, removable.Id, false)]);
        int targetId = (await service.CreateAsync(request, master.Id, default)).Id;
        var configuration = await service.GetAsync(master.Id, default);
        var grocery = configuration.Participants.Single(p => p.UserId == linked.Id).Categories.Single(c => c.Id == child.Id);
        Assert.False(grocery.HasIncome);
        Assert.True(grocery.HasExpense);
        Assert.Equal(targetId, grocery.EffectiveFamilyCategoryId);
        Assert.Equal(root.Id, grocery.InheritedFromCategoryId);
        using var factory = new InExWebApplicationFactory();
        using var mysqlFactory = factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
            services.AddScoped<InExDbContext>(_ => CreateContext())));
        await using var reportScope = mysqlFactory.Services.CreateAsyncScope();
        var reports = reportScope.ServiceProvider.GetRequiredService<IReportService>();
        var report = await reports.GetFamilyStatistics(master.Id, postingDate.Year, postingDate.Month);
        var bucket = Assert.Single(report.ConsolidatedExpenseCategories!);
        Assert.Equal(targetId, bucket.CategoryId);
        Assert.Equal(30m, report.Totals.Expenses);
        Assert.Equal(report.Totals.Expenses, bucket.Amount);
        Assert.Equal(linked.Id, Assert.Single(bucket.Participants).UserId);
        await Assert.ThrowsAsync<DomainRuleException>(() => service.CreateAsync(
            request with { Name = "Wrong direction", Type = FamilyReportCategoryType.Income, Mappings = [new(linked.Id, child.Id, false)] },
            master.Id, default));

        async Task<bool> AssignAsync(string name)
        {
            await using var context = CreateContext();
            try
            {
                await CreateService(context).CreateAsync(request with { Name = name, Mappings = [new(linked.Id, child.Id, false)] },
                    master.Id, default);
                return true;
            }
            catch (ConflictException) { return false; }
            catch (DomainRuleException error) when (error.Rule == "family-category-mapping-conflict") { return false; }
        }

        Assert.Single(await Task.WhenAll(AssignAsync("Override one"), AssignAsync("Override two")), success => success);
        Assert.Equal(2, await db.FamilyReportCategories.CountAsync(c => c.OwnerUserId == master.Id));
        Assert.Equal(3, await db.FamilyReportCategoryMappings.CountAsync(m => m.OwnerUserId == master.Id));

        await AssertDatabaseErrorAsync(new FamilyReportCategoryMapping
        {
            OwnerUserId = master.Id, FamilyReportCategoryId = targetId,
            SourceUserId = linked.Id, SourceCategoryId = root.Id,
        }, 1062);
        await AssertDatabaseErrorAsync(new FamilyReportCategoryMapping
        {
            OwnerUserId = linked.Id, FamilyReportCategoryId = targetId,
            SourceUserId = linked.Id, SourceCategoryId = root.Id,
        }, 1452);
        await AssertDatabaseErrorAsync(new FamilyReportCategoryMapping
        {
            OwnerUserId = master.Id, FamilyReportCategoryId = targetId,
            SourceUserId = master.Id, SourceCategoryId = unassigned.Id,
        }, 1452);
        await AssertDatabaseErrorAsync(new FamilyReportCategory
        {
            OwnerUserId = master.Id, Name = "shopping", NormalizedName = "SHOPPING",
            Type = FamilyReportCategoryType.Expense, IsActive = true, Revision = Guid.NewGuid(),
        }, 1062);

        db.ChangeTracker.Clear();
        var stored = await service.GetAsync(targetId, master.Id, default);
        var updated = await service.UpdateAsync(targetId,
            new UpdateFamilyReportCategoryRequest(request.Name, request.Type, 2, true,
                [.. request.Mappings, new(linked.Id, unassigned.Id, false)], stored.Revision),
            master.Id, default);
        Assert.Equal(2, updated.SortOrder);
        Assert.Equal(3, updated.Mappings.Count);

        await db.Categories.Where(category => category.UserId == linked.Id && category.Id == removable.Id).ExecuteDeleteAsync();
        Assert.False(await db.FamilyReportCategoryMappings.AnyAsync(mapping =>
            mapping.OwnerUserId == master.Id && mapping.SourceCategoryId == removable.Id));
        db.ChangeTracker.Clear();
        await service.DeleteAsync(targetId, master.Id, default);
        Assert.False(await db.FamilyReportCategoryMappings.AnyAsync(mapping =>
            mapping.OwnerUserId == master.Id && mapping.FamilyReportCategoryId == targetId));
        Assert.True(await db.Categories.AnyAsync(category => category.UserId == linked.Id && category.Id == root.Id));

        await db.UserAccountLinks.Where(row => row.MasterUserId == master.Id && row.LinkedUserId == linked.Id)
            .ExecuteUpdateAsync(update => update.SetProperty(row => row.Status, UserAccountLinkStatus.Revoked));
        await Assert.ThrowsAsync<ResourceNotFoundException>(() => service.GetAsync(master.Id, default));

        await db.GetService<IMigrator>().MigrateAsync("20261204074942_AddInternalTransferAccountingMode");
        Assert.DoesNotContain(await db.Database.GetAppliedMigrationsAsync(), id => id.EndsWith("_AddFamilyReportCategories", StringComparison.Ordinal));
        Assert.True(await db.Transactions.AnyAsync(transaction => transaction.UserId == linked.Id && transaction.CategoryId == child.Id));
    }

    private static FamilyReportCategoryService CreateService(InExDbContext db) => new(new InExUnitOfWork(db));

    private static async Task AssertDatabaseErrorAsync<TEntity>(TEntity entity, int errorNumber) where TEntity : class
    {
        await using var db = CreateContext();
        db.Set<TEntity>().Add(entity);
        var error = await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync());
        Assert.Equal(errorNumber, Assert.IsType<MySqlException>(error.InnerException).Number);
    }

    private static InExDbContext CreateContext()
    {
        string connection = Environment.GetEnvironmentVariable("INEX_FAMILY_MYSQL_CONNECTION")
            ?? throw new InvalidOperationException("Missing the approved disposable database connection.");
        var settings = new MySqlConnectionStringBuilder(connection);
        const string prefix = "inex_family_verify_";
        if (!settings.Database.StartsWith(prefix, StringComparison.Ordinal) || settings.Database.Length <= prefix.Length)
            throw new InvalidOperationException("Use an explicitly approved disposable inex_family_verify_* database.");
        var options = new DbContextOptionsBuilder<InExDbContext>()
            .UseMySql(connection, new MySqlServerVersion(new Version(8, 0, 0))).Options;
        return new(options);
    }
}
