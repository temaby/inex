using System.Linq.Expressions;
using inex.Data.Models;
using inex.Data.Repositories.Base;
using inex.Services.Exceptions;
using inex.Services.Infrastructure.Time;
using inex.Services.Models.Enums;
using inex.Services.Models.Records.Account;
using inex.Services.Models.Records.Category;
using inex.Services.Models.Records.Data;
using inex.Services.Models.Records.ExchangeRate;
using inex.Services.Models.Records.Report;
using inex.Services.Models.Records.Transaction;
using inex.Services.Services;
using inex.Services.Services.Base;
using inex.Services.Tests.Helpers;

namespace inex.Services.Tests.Services;

public class FamilyStatisticsTests
{
    private static readonly DateTime Today = new(2026, 11, 7);

    [Fact]
    public async Task CombinesActiveDirectFamilyAndKeepsCurrentBalanceForHistoricalMonth()
    {
        var fixture = new Fixture();
        fixture.Links.AddRange([
            new() { MasterUserId = 1, LinkedUserId = 3, Status = UserAccountLinkStatus.Active },
            new() { MasterUserId = 2, LinkedUserId = 4, Status = UserAccountLinkStatus.Active },
            new() { MasterUserId = 1, LinkedUserId = 5, Status = UserAccountLinkStatus.Pending },
            new() { MasterUserId = 1, LinkedUserId = 6, Status = UserAccountLinkStatus.Revoked },
            new() { MasterUserId = 7, LinkedUserId = 1, Status = UserAccountLinkStatus.Active }
        ]);
        fixture.Accounts[1] = [Account(10), Account(11, enabled: false)];
        fixture.Accounts[2] = [Account(20, "EUR")];
        fixture.Accounts[3] = [Account(30)];
        fixture.Categories[3] = [new() { Id = 9, Name = "Food" }];
        fixture.Transactions[1] = [Posting(10, 100m, new(2022, 10, 5)), Posting(10, 30m, Today), Posting(11, 999m, Today)];
        fixture.Transactions[2] = [Posting(20, -60m, new(2022, 10, 5))];
        fixture.Transactions[3] = [Posting(30, 10m, new(2022, 10, 5))];
        fixture.Rates.AddRange([Rate("EUR", 3m, new(2022, 10, 5)), Rate("EUR", 7m, new(2024, 5, 1)), Rate("EUR", 2m, Today)]);

        var report = await fixture.Service.GetFamilyStatistics(1, 2022, 10);

        Assert.Equal("USD", report.Currency);
        Assert.Equal(Today, report.BalanceDate);
        Assert.Equal([1, 2, 3], report.Participants.Select(participant => participant.UserId));
        Assert.Equal(110m, report.Totals.Income);
        Assert.Equal(20m, report.Totals.Expenses);
        Assert.Equal(90m, report.Totals.Surplus);
        Assert.Equal(110m, report.Totals.Balance);
        Assert.True(report.Totals.CashFlowComplete);
        fixture.AccountService.Verify(service => service.Get(It.Is<int>(id => id > 3), It.IsAny<ActivityMode>()), Times.Never);
        fixture.ExchangeRates.Verify(service => service.GetCached(1, new DateTime(2022, 10, 1), new DateTime(2022, 10, 31), "USD", It.IsAny<CancellationToken>()), Times.Once);
        fixture.ExchangeRates.Verify(service => service.GetCached(1, Today, Today, "USD", It.IsAny<CancellationToken>()), Times.Once);
        fixture.ExchangeRates.VerifyNoOtherCalls();
    }

    [Fact]
    public async Task PreservesOwnerCategoryIdentityPathsAndSmallAmountsWithoutMerging()
    {
        var fixture = new Fixture();
        fixture.Categories[1] = [new() { Id = 8, Name = "Home" }, new() { Id = 9, ParentId = 8, Name = "Food", IsEnabled = false }];
        fixture.Categories[2] = [new() { Id = 8, Name = "Home" }, new() { Id = 9, ParentId = 8, Name = "Food" }];
        fixture.Transactions[1] = [Posting(10, -1.25m, Today)];
        fixture.Transactions[2] = [Posting(20, -2.50m, Today)];

        var report = await fixture.Service.GetFamilyStatistics(1);

        Assert.Equal(3.75m, report.Totals.Expenses);
        Assert.NotNull(report.ExpenseCategories);
        Assert.Equal(2, report.ExpenseCategories.Count);
        Assert.All(report.ExpenseCategories, category => Assert.Equal("Home / Food", category.Path));
        Assert.Equal([2, 1], report.ExpenseCategories.Select(category => category.UserId));
        Assert.All(report.ExpenseCategories, category => Assert.Equal(9, category.CategoryId));
        var fallback = Assert.Single(report.ConsolidatedExpenseCategories!);
        Assert.Null(fallback.CategoryId);
        Assert.Equal(3.75m, fallback.Amount);
        Assert.Equal([2, 1], fallback.Participants.Select(participant => participant.UserId));
        Assert.All(fallback.Participants, contribution =>
        {
            var source = Assert.Single(contribution.SourceCategories!);
            Assert.Equal(9, source.CategoryId);
            Assert.Equal("Home / Food", source.Path);
            Assert.Equal(contribution.Amount, source.Amount);
        });
    }

    [Fact]
    public async Task ConsolidatesConvertedFlowsWithOverridesAndCurrentMappings()
    {
        var fixture = new Fixture();
        fixture.Accounts[2] = [Account(20, "EUR")];
        DateTime date = new(2025, 10, 4);
        fixture.Rates.AddRange([Rate("EUR", 4m, date), Rate("EUR", 2m, Today)]);
        fixture.Sources.AddRange([
            new() { Id = 6, UserId = 1, Name = "Shopping" },
            new() { Id = 7, UserId = 1, ParentCategoryId = 6, Name = "Food" },
            new() { Id = 8, UserId = 1, ParentCategoryId = 7, Name = "Stores" },
            new() { Id = 9, UserId = 1, ParentCategoryId = 8, Name = "Market" },
            new() { Id = 16, UserId = 2, Name = "Market" },
            new() { Id = 17, UserId = 2, Name = "Transit" },
            new() { Id = 18, UserId = 2, Name = "Salary" },
            new() { Id = 19, UserId = 2, Name = "Correction", IsSystem = true },
        ]);
        foreach (var owner in fixture.Sources.GroupBy(category => category.UserId))
            fixture.Categories[owner.Key] = owner.Select(category => new CategoryResponse
            {
                Id = category.Id, ParentId = category.ParentCategoryId, Name = category.Name, IsSystem = category.IsSystem,
            }).ToArray();

        fixture.Transactions[1] = [
            Posting(10, -320m, date),
            Posting(10, -20m, date) with { CategoryId = 6 },
            Posting(10, 15m, date),
            Posting(10, 0m, date),
        ];
        fixture.Transactions[2] = [
            Posting(20, -800m, date) with { CategoryId = 16 },
            Posting(20, -120m, date) with { CategoryId = 17 },
            Posting(20, 400m, date) with { CategoryId = 18 },
            Posting(20, -28m, date) with { CategoryId = 19 },
        ];
        var baseline = await fixture.Service.GetFamilyStatistics(1, date.Year, date.Month);
        var groceries = FamilyCategory(101, "Groceries", FamilyReportCategoryType.Expense, (1, 7, true), (2, 16, false));
        var shopping = FamilyCategory(102, "Shopping", FamilyReportCategoryType.Expense, (1, 6, true), (2, 19, false));
        var transit = FamilyCategory(103, "Transit", FamilyReportCategoryType.Expense, (2, 17, false));
        transit.IsActive = false;
        var salary = FamilyCategory(104, "Salary", FamilyReportCategoryType.Income, (2, 18, false));
        var foreign = FamilyCategory(105, "Foreign", FamilyReportCategoryType.Expense, (2, 17, false));
        foreign.OwnerUserId = 3;
        foreach (var mapping in foreign.Mappings) mapping.OwnerUserId = 3;
        fixture.FamilyCategories.AddRange([groceries, shopping, transit, salary, foreign]);

        var report = await fixture.Service.GetFamilyStatistics(1, date.Year, date.Month);
        Assert.Equal(baseline.Totals, report.Totals);
        Assert.Equal(baseline.Participants, report.Participants);
        Assert.Equal(-455m, report.Totals.Surplus);
        Assert.Equal(-599m, report.Totals.Balance);
        AssertReconciles(report, report.ConsolidatedExpenseCategories!, totals => totals.Expenses);
        AssertReconciles(report, report.ConsolidatedIncomeCategories!, totals => totals.Income);
        var groceriesBucket = Assert.Single(report.ConsolidatedExpenseCategories!, category => category.CategoryId == 101);
        Assert.Equal("Groceries", groceriesBucket.Name);
        Assert.Equal(520m, groceriesBucket.Amount);
        Assert.Collection(groceriesBucket.Participants,
            participant => Assert.Equal(new FamilyCategoryParticipantSummary(1, 320m, null), participant),
            participant => Assert.Equal(new FamilyCategoryParticipantSummary(2, 200m, null), participant));
        Assert.Equal(20m, Assert.Single(report.ConsolidatedExpenseCategories!, category => category.CategoryId == 102).Amount);
        var unmapped = Assert.Single(report.ConsolidatedExpenseCategories!, category => category.CategoryId == null);
        Assert.Equal(new FamilyCategorySourceSummary(17, "Transit", 30m),
            Assert.Single(Assert.Single(unmapped.Participants).SourceCategories!));
        Assert.Equal(100m, Assert.Single(report.ConsolidatedIncomeCategories!, category => category.CategoryId == 104).Amount);
        Assert.Equal(15m, Assert.Single(report.ConsolidatedIncomeCategories!, category => category.CategoryId == null).Amount);

        groceries.IsActive = false;
        var updated = await fixture.Service.GetFamilyStatistics(1, date.Year, date.Month);
        Assert.Equal(report.Totals, updated.Totals);
        Assert.Equal(340m, Assert.Single(updated.ConsolidatedExpenseCategories!, category => category.CategoryId == 102).Amount);
        Assert.Equal(230m, Assert.Single(updated.ConsolidatedExpenseCategories!, category => category.CategoryId == null).Amount);
        Assert.DoesNotContain(updated.ConsolidatedExpenseCategories!, category => category.CategoryId == 101);

        fixture.Links.Add(new() { MasterUserId = 1, LinkedUserId = 3, Status = UserAccountLinkStatus.Active });
        fixture.Links[0].Status = UserAccountLinkStatus.Revoked;
        var afterRevocation = await fixture.Service.GetFamilyStatistics(1, date.Year, date.Month);
        Assert.Equal([1, 3], afterRevocation.Participants.Select(participant => participant.UserId));
        Assert.Equal(340m, Assert.Single(afterRevocation.ConsolidatedExpenseCategories!).Amount);
        Assert.Equal(15m, Assert.Single(afterRevocation.ConsolidatedIncomeCategories!).Amount);
        AssertReconciles(afterRevocation, afterRevocation.ConsolidatedExpenseCategories!, totals => totals.Expenses);
    }

    [Fact]
    public async Task SystemTransfersAffectActualBalancesButNeverCashFlow()
    {
        var fixture = new Fixture();
        foreach (int owner in new[] { 1, 2 }) fixture.Categories[owner] = [new() { Id = 9, IsSystem = true, SystemCode = "internal-transfer", Name = "Transfer" }];
        fixture.Transactions[1] = [Posting(10, -50m, Today), Posting(10, -7m, Today), Posting(10, -3m, Today), Posting(10, 2m, Today)];
        fixture.Transactions[2] = [Posting(20, 50m, Today)];

        var report = await fixture.Service.GetFamilyStatistics(1);

        Assert.Equal(-8m, report.Totals.Balance);
        Assert.Equal(0m, report.Totals.Income);
        Assert.Equal(0m, report.Totals.Expenses);
        Assert.Empty(report.IncomeCategories!);
        Assert.Empty(report.ExpenseCategories!);
        Assert.Empty(report.ConsolidatedIncomeCategories!);
        Assert.Empty(report.ConsolidatedExpenseCategories!);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-2)]
    public async Task MissingOrNonpositiveMonthlyRateInvalidatesFlowIndependently(decimal rate)
    {
        var fixture = new Fixture();
        fixture.Accounts[2] = [Account(20, "EUR")];
        fixture.Transactions[1] = [Posting(10, 100m, new(2026, 10, 5))];
        fixture.Transactions[2] = [Posting(20, -30m, new(2026, 10, 5))];
        fixture.Rates.Add(Rate("EUR", 2m, Today));
        if (rate != 0) fixture.Rates.Add(Rate("EUR", rate, new(2026, 10, 5)));

        var report = await fixture.Service.GetFamilyStatistics(1, 2026, 10);

        Assert.Equal(85m, report.Totals.Balance);
        Assert.True(report.Totals.BalanceComplete);
        Assert.False(report.Totals.CashFlowComplete);
        Assert.Null(report.Totals.Income);
        Assert.Null(report.Totals.Expenses);
        Assert.Null(report.Totals.Surplus);
        Assert.Null(report.IncomeCategories);
        Assert.Null(report.ExpenseCategories);
        Assert.Null(report.ConsolidatedIncomeCategories);
        Assert.Null(report.ConsolidatedExpenseCategories);
        var missing = Assert.Single(report.MissingRates);
        Assert.Equal("cashFlow", missing.Scope);
        Assert.Equal(new DateTime(2026, 10, 5), missing.Date);
        Assert.Equal(100m, report.Participants[0].Totals.Income);
    }

    [Fact]
    public async Task MissingCurrentBalanceRateDoesNotInvalidateMonthlyCashFlowOrUseOtherCurrencyPair()
    {
        var fixture = new Fixture();
        fixture.Accounts[2] = [Account(20, "EUR")];
        fixture.Transactions[2] = [Posting(20, -30m, new(2026, 10, 5))];
        fixture.Rates.Add(Rate("EUR", 3m, new(2026, 10, 5)));
        fixture.Rates.Add(Rate("EUR", 5m, Today) with { CurrencyFrom = "GBP" });

        var report = await fixture.Service.GetFamilyStatistics(1, 2026, 10);

        Assert.Equal(10m, report.Totals.Expenses);
        Assert.True(report.Totals.CashFlowComplete);
        Assert.False(report.Totals.BalanceComplete);
        Assert.Null(report.Totals.Balance);
        Assert.Equal("balance", Assert.Single(report.MissingRates).Scope);
    }

    [Fact]
    public async Task CurrentMonthExcludesFuturePostingsAndRetainsDecimalPrecision()
    {
        var fixture = new Fixture();
        fixture.Accounts[2] = [Account(20, "EUR")];
        fixture.Transactions[1] = [Posting(10, 50m, Today.AddDays(1))];
        fixture.Transactions[2] = [Posting(20, -1m, Today), Posting(20, -1m, Today), Posting(20, -1m, Today)];
        fixture.Rates.Add(Rate("EUR", 3m, Today));

        var report = await fixture.Service.GetFamilyStatistics(1);

        Assert.Equal(0m, report.Totals.Income);
        Assert.Equal(1m, decimal.Round(report.Totals.Expenses.GetValueOrDefault(), 2));
        Assert.Equal(-1m, report.Totals.Balance);
        fixture.ExchangeRates.Verify(service => service.GetCached(1, new DateTime(2026, 11, 1), Today, "USD", It.IsAny<CancellationToken>()), Times.Once);
        fixture.ExchangeRates.VerifyNoOtherCalls();
    }

    [Fact]
    public async Task RechecksRevocationAndRejectsFamilyBeforeReadingFinancialSources()
    {
        var fixture = new Fixture();
        await fixture.Service.GetFamilyStatistics(1);
        fixture.AccountService.Invocations.Clear();
        fixture.ExchangeRates.Invocations.Clear();
        fixture.Links[0].Status = UserAccountLinkStatus.Revoked;

        await Assert.ThrowsAsync<ResourceNotFoundException>(() => fixture.Service.GetFamilyStatistics(1));
        fixture.AccountService.VerifyNoOtherCalls();
        fixture.ExchangeRates.VerifyNoOtherCalls();
        await Assert.ThrowsAsync<ResourceNotFoundException>(() => fixture.Service.GetFamilyStatistics(2));
    }

    [Theory]
    [InlineData(2026, 12)]
    [InlineData(1, 1)]
    [InlineData(2026, 0)]
    public async Task RejectsInvalidOrFuturePeriodsBeforeReadingFinancialSources(int year, int month)
    {
        var fixture = new Fixture();
        await Assert.ThrowsAsync<ValidationFailedException>(() => fixture.Service.GetFamilyStatistics(1, year, month));
        fixture.AccountService.VerifyNoOtherCalls();
        fixture.ExchangeRates.VerifyNoOtherCalls();
    }

    [Fact]
    public async Task EmptyAccountsReturnCompleteZerosWithoutRates()
    {
        var fixture = new Fixture();
        fixture.Accounts.Clear();
        var report = await fixture.Service.GetFamilyStatistics(1);
        Assert.Equal(0m, report.Totals.Balance);
        Assert.Equal(0m, report.Totals.Surplus);
        Assert.Empty(report.MissingRates);
        Assert.True(report.Totals.BalanceComplete);
        Assert.True(report.Totals.CashFlowComplete);
    }

    private static void AssertReconciles(FamilyStatisticsResponse report,
        IReadOnlyList<FamilyReportCategorySummary> categories, Func<FamilyTotalsResponse, decimal?> selectTotal)
    {
        Assert.Equal(selectTotal(report.Totals), categories.Sum(category => category.Amount));
        Assert.All(categories, category => Assert.Equal(category.Amount, category.Participants.Sum(participant => participant.Amount)));
        Assert.All(report.Participants, participant => Assert.Equal(selectTotal(participant.Totals),
            categories.SelectMany(category => category.Participants).Where(contribution => contribution.UserId == participant.UserId)
                .Sum(contribution => contribution.Amount)));
    }

    private static FamilyReportCategory FamilyCategory(int id, string name, FamilyReportCategoryType type,
        params (int UserId, int CategoryId, bool Descendants)[] sources)
    {
        var category = new FamilyReportCategory { Id = id, OwnerUserId = 1, Name = name, Type = type, IsActive = true };
        foreach (var source in sources)
            category.Mappings.Add(new FamilyReportCategoryMapping
            {
                OwnerUserId = category.OwnerUserId, FamilyReportCategoryId = id,
                SourceUserId = source.UserId, SourceCategoryId = source.CategoryId, IncludeDescendants = source.Descendants,
            });
        return category;
    }

    private static AccountResponse Account(int id, string currency = "USD", bool enabled = true) => new()
    { Id = id, Currency = currency, IsEnabled = enabled, IsFavourite = false };

    private static TransactionResponse Posting(int accountId, decimal amount, DateTime date) => new()
    { AccountId = accountId, CategoryId = 9, Amount = amount, Created = date };

    private static ExchangeRateResponse Rate(string currency, decimal rate, DateTime date) => new()
    { CurrencyFrom = "USD", CurrencyTo = currency, Rate = rate, Date = date };

    private sealed class Fixture
    {
        public List<UserAccountLink> Links { get; } = [new() { MasterUserId = 1, LinkedUserId = 2, Status = UserAccountLinkStatus.Active }];
        public Dictionary<int, AccountResponse[]> Accounts { get; } = new() { [1] = [Account(10)], [2] = [Account(20)] };
        public Dictionary<int, CategoryResponse[]> Categories { get; } = new() { [1] = [new() { Id = 9, Name = "Food" }], [2] = [new() { Id = 9, Name = "Food" }] };
        public Dictionary<int, TransactionResponse[]> Transactions { get; } = new();
        public List<ExchangeRateResponse> Rates { get; } = [];
        public List<Category> Sources { get; } = [];
        public List<FamilyReportCategory> FamilyCategories { get; } = [];
        public Mock<IAccountService> AccountService { get; } = new();
        public Mock<IExchangeRateService> ExchangeRates { get; } = new();
        public ReportService Service { get; }

        public Fixture()
        {
            var uow = new Mock<IInExUnitOfWork>();
            var links = new Mock<IRepository<UserAccountLink>>();
            links.Setup(repository => repository.Get(true, It.IsAny<Expression<Func<UserAccountLink, bool>>?>(), It.IsAny<Expression<Func<UserAccountLink, object>>[]>()))
                .Returns((bool _, Expression<Func<UserAccountLink, bool>>? predicate, Expression<Func<UserAccountLink, object>>[] _) =>
                    predicate is null ? Links.AsQueryable() : Links.AsQueryable().Where(predicate));
            uow.Setup(unit => unit.UserAccountLinkRepository).Returns(links.Object);
            var users = new[] { 1, 2, 3 }.Select(id => new AppUser { Id = id, UserName = $"user-{id}", Currency = new Currency { Key = id == 1 ? "USD" : "GBP" } }).ToArray();
            var userRepository = new Mock<IRepository<AppUser>>();
            userRepository.Setup(repository => repository.Get(true, It.IsAny<Expression<Func<AppUser, bool>>?>(), It.IsAny<Expression<Func<AppUser, object>>[]>()))
                .Returns((bool _, Expression<Func<AppUser, bool>>? predicate, Expression<Func<AppUser, object>>[] _) =>
                    predicate is null ? users.AsQueryable() : users.AsQueryable().Where(predicate));
            uow.Setup(unit => unit.UserRepository).Returns(userRepository.Object);
            uow.Setup(unit => unit.CategoryRepository).Returns(ReadRepository(Sources));
            uow.Setup(unit => unit.FamilyReportCategoryRepository).Returns(ReadRepository(FamilyCategories));
            AccountService.Setup(service => service.Get(It.IsAny<int>(), ActivityMode.ACTIVE))
                .Returns((int id, ActivityMode _) => new ListResponse<AccountResponse> { Data = Accounts.GetValueOrDefault(id, []) });
            var categories = new Mock<ICategoryService>();
            categories.Setup(service => service.Get(It.IsAny<int>(), ActivityMode.ALL))
                .Returns((int id, ActivityMode _) => new ListResponse<CategoryResponse> { Data = Categories.GetValueOrDefault(id, []) });
            var transactions = new Mock<ITransactionService>();
            transactions.Setup(service => service.Get(It.IsAny<int>(), ActivityMode.ALL, It.IsAny<IDictionary<string, string>>()))
                .Returns((int id, ActivityMode _, IDictionary<string, string> _) => new ListResponse<TransactionResponse> { Data = Transactions.GetValueOrDefault(id, []) });
            ExchangeRates.Setup(service => service.GetCached(It.IsAny<int>(), It.IsAny<DateTime>(), It.IsAny<DateTime>(), It.IsAny<string>(), It.IsAny<CancellationToken>()))
                .ReturnsAsync((int _, DateTime start, DateTime end, string _, CancellationToken _) =>
                    new ListResponse<ExchangeRateResponse> { Data = Rates.Where(rate => rate.Date.Date >= start.Date && rate.Date.Date <= end.Date).ToArray() });
            Service = new ReportService(uow.Object, AccountService.Object, categories.Object, transactions.Object, ExchangeRates.Object, new FakeClock(Today));
        }

        private static IEditableRepository<T> ReadRepository<T>(List<T> rows) where T : class
        {
            var repository = new Mock<IEditableRepository<T>>();
            repository.Setup(repo => repo.Get(true, It.IsAny<Expression<Func<T, bool>>?>(), It.IsAny<Expression<Func<T, object>>[]>()))
                .Returns((bool _, Expression<Func<T, bool>>? predicate, Expression<Func<T, object>>[] _) =>
                    rows.AsAsyncQueryable().Where(predicate ?? (_ => true)));
            return repository.Object;
        }
    }
}
