using inex.Data.Repositories.Base;
using inex.Data.Models;
using inex.Services.Models.Enums;
using inex.Services.Models.Records.Account;
using inex.Services.Models.Records.Category;
using inex.Services.Models.Records.Data;
using inex.Services.Models.Records.ExchangeRate;
using inex.Services.Models.Records.Report;
using inex.Services.Models.Records.Transaction;
using inex.Services.Infrastructure.Time;
using inex.Services.Exceptions;
using inex.Services.Tests.Helpers;
using inex.Services.Services;
using inex.Services.Services.Base;
using System.Linq.Expressions;

namespace inex.Services.Tests.Services;

public class ReportServiceTests
{
    private const int UserId = 42;
    private static readonly DateTime Start = new(2026, 5, 1);
    private static readonly DateTime End = new(2026, 5, 31);
    private static readonly DateTime ClockNow = new(2026, 5, 15, 10, 0, 0, DateTimeKind.Utc);

    [Fact]
    public async Task GetMonthlyHistory_RequestsOnlyRatesForReportedTransactions()
    {
        var expenseDate = new DateTime(2024, 2, 29);
        var incomeDate = new DateTime(2024, 12, 31, 23, 59, 59);
        var expectedRates = new[] { (expenseDate, "EUR") };
        var exchangeRates = new Mock<IExchangeRateService>(MockBehavior.Strict);
        exchangeRates.Setup(service => service.GetForDates(UserId,
                It.Is<IReadOnlyCollection<(DateTime, string)>>(rates => rates.SequenceEqual(expectedRates)),
                "USD", CancellationToken.None))
            .ReturnsAsync(new ListResponse<ExchangeRateResponse> { Data = [Rate("EUR", 2m, expenseDate)] });
        var service = CreateService(
            categories: [Category(10, "Food", isEnabled: false), Category(11, "Transfer", isSystem: true)],
            accounts: [Account(20, "EUR", isEnabled: false), Account(21, "USD"), Account(22, "GEL")],
            transactions:
            [
                Transaction(1, 20, 10, -120m, expenseDate.AddHours(8)),
                Transaction(2, 21, 10, 100m, incomeDate),
                Transaction(3, 22, 11, -1000m, expenseDate),
                Transaction(4, 22, 10, 0m, expenseDate),
                Transaction(5, 22, 10, -200m, new DateTime(2025, 1, 1))
            ],
            rates: [], exchangeRateServiceOverride: exchangeRates);

        var months = (await service.GetMonthlyHistory(UserId, 2024, "USD")).Data.ToList();

        Assert.Equal(12, months.Count);
        Assert.Equal(-60m, months[1].Expense);
        Assert.Equal(-60m, months[1].Savings);
        Assert.Equal(100m, months[11].Income);
        Assert.Equal(40m, months.Sum(month => month.Savings));
        exchangeRates.Verify(service => service.GetForDates(UserId,
            It.Is<IReadOnlyCollection<(DateTime, string)>>(rates => rates.SequenceEqual(expectedRates)),
            "USD", CancellationToken.None), Times.Once);
        exchangeRates.VerifyNoOtherCalls();
    }

    [Fact]
    public async Task GetMonthlyHistory_WhenRequiredRateIsMissing_RejectsUnconvertedTotals()
    {
        var date = new DateTime(2024, 1, 1);
        var exchangeRates = new Mock<IExchangeRateService>();
        exchangeRates.Setup(service => service.GetForDates(UserId,
                It.IsAny<IReadOnlyCollection<(DateTime, string)>>(), "USD", CancellationToken.None))
            .ReturnsAsync(new ListResponse<ExchangeRateResponse> { Data = [Rate("EUR", 0m, date)] });
        var service = CreateService(
            categories: [Category(10, "Food")], accounts: [Account(20, "EUR")],
            transactions: [Transaction(1, 20, 10, -120m, date)], rates: [],
            exchangeRateServiceOverride: exchangeRates);

        var error = await Assert.ThrowsAsync<DomainRuleException>(() => service.GetMonthlyHistory(UserId, 2024, "USD"));

        Assert.Equal("incomplete-cash-flow-data", error.Rule);
    }

    [Fact]
    public async Task GetMonthlyHistory_CurrentYearIncludesTodayAndExcludesFutureTransactions()
    {
        var exchangeRates = new Mock<IExchangeRateService>(MockBehavior.Strict);
        var service = CreateService(
            categories: [Category(10, "Food")], accounts: [Account(20, "USD"), Account(21, "EUR")],
            transactions:
            [
                Transaction(1, 20, 10, 120m, ClockNow),
                Transaction(2, 21, 10, -50m, ClockNow.AddDays(1))
            ],
            rates: [], exchangeRateServiceOverride: exchangeRates);

        var months = (await service.GetMonthlyHistory(UserId, ClockNow.Year, "USD")).Data.ToList();

        Assert.Equal(120m, months.Sum(month => month.Savings));
        Assert.Equal(ClockNow.Date.AddDays(1).AddTicks(-1), months[ClockNow.Month - 1].PeriodEnd);
        Assert.Null(months[ClockNow.Month].PeriodEnd);
        exchangeRates.VerifyNoOtherCalls();
    }

    [Fact]
    public async Task GetCategoriesReportData_IncludesInactiveUserCategoriesAndExcludesUnknownCategories()
    {
        var inactiveCategory = Category(id: 10, name: "Old Groceries", isEnabled: false);
        var otherUserCategoryId = 999;

        var service = CreateService(
            categories: [inactiveCategory],
            accounts: [Account(id: 20, currency: "USD")],
            transactions:
            [
                Transaction(id: 1, accountId: 20, categoryId: inactiveCategory.Id, amount: -25m),
                Transaction(id: 2, accountId: 20, categoryId: otherUserCategoryId, amount: -100m)
            ],
            rates: []);

        var result = await service.GetCategoriesReportData(UserId, "USD", Filters());
        var rows = result.Data.ToList();

        Assert.Single(rows);
        Assert.Equal(inactiveCategory.Id, rows[0].Id);
        Assert.Equal(-25m, rows[0].Value);
        Assert.Equal(25m, result.Metadata.TotalOutcome);
    }

    [Fact]
    public async Task GetCategoriesReportData_PopulatesConvertedTotalsForNonSystemTransactions()
    {
        var expenseCategory = Category(id: 10, name: "Groceries");
        var incomeCategory = Category(id: 11, name: "Salary");
        var systemCategory = Category(id: 12, name: "Transfer", isSystem: true);

        var service = CreateService(
            categories: [expenseCategory, incomeCategory, systemCategory],
            accounts: [Account(id: 20, currency: "EUR")],
            transactions:
            [
                Transaction(id: 1, accountId: 20, categoryId: expenseCategory.Id, amount: -50m),
                Transaction(id: 2, accountId: 20, categoryId: incomeCategory.Id, amount: 100m),
                Transaction(id: 3, accountId: 20, categoryId: systemCategory.Id, amount: -200m)
            ],
            rates:
            [
                Rate(currencyTo: "EUR", rate: 2m, date: Start.AddDays(1)),
                Rate(currencyTo: "EUR", rate: 2m, date: Start.AddDays(2)),
                Rate(currencyTo: "EUR", rate: 2m, date: Start.AddDays(3))
            ]);

        var result = await service.GetCategoriesReportData(UserId, "USD", Filters());

        Assert.Equal(50m, result.Metadata.TotalIncome);
        Assert.Equal(25m, result.Metadata.TotalOutcome);
        Assert.DoesNotContain(result.Data, row => row.Id == systemCategory.Id);
    }

    [Fact]
    public async Task GetCategoriesReportData_SummarizesOnlyInternalTransferSystemCodeOutsideCategoryTotals()
    {
        var incomeCategory = Category(id: 10, name: "Salary");
        var expenseCategory = Category(id: 11, name: "Groceries");
        var ownTransferCategory = Category(id: 12, name: "Transfer", isSystem: true) with { SystemCode = "transfer" };
        var internalTransferCategory = Category(id: 13, name: "Internal transfer", isSystem: true) with { SystemCode = "internal-transfer" };
        var service = CreateService(
            categories: [incomeCategory, expenseCategory, ownTransferCategory, internalTransferCategory],
            accounts: [Account(id: 20, currency: "USD")],
            transactions:
            [
                Transaction(id: 1, accountId: 20, categoryId: incomeCategory.Id, amount: 100m),
                Transaction(id: 2, accountId: 20, categoryId: expenseCategory.Id, amount: -25m),
                Transaction(id: 3, accountId: 20, categoryId: internalTransferCategory.Id, amount: 70m),
                Transaction(id: 4, accountId: 20, categoryId: internalTransferCategory.Id, amount: -30m),
                Transaction(id: 5, accountId: 20, categoryId: ownTransferCategory.Id, amount: -90m)
            ],
            rates: []);

        var result = await service.GetCategoriesReportData(UserId, "USD", Filters());

        Assert.Equal(100m, result.Metadata.TotalIncome);
        Assert.Equal(25m, result.Metadata.TotalOutcome);
        Assert.Equal(70m, result.Metadata.InternalTransfers.AmountReceived);
        Assert.Equal(30m, result.Metadata.InternalTransfers.AmountSent);
        Assert.Equal(40m, result.Metadata.InternalTransfers.NetChange);
        Assert.Equal(2, result.Metadata.InternalTransfers.TransactionCount);
        Assert.DoesNotContain(result.Data, row => row.Id is 12 or 13);
    }

    [Fact]
    public async Task CategoryAndHistoryReports_RecalculateBookedTransfersWithTheCurrentOwnerModeAndDatedRates()
    {
        var owner = new AppUser { Id = UserId };
        var postingDate = Start.AddDays(1);
        var rate = Rate("EUR", 2m, postingDate);
        var exchangeRates = new Mock<IExchangeRateService>();
        exchangeRates.Setup(service => service.GetForDates(UserId,
                It.IsAny<IReadOnlyCollection<(DateTime, string)>>(), "USD", CancellationToken.None))
            .ReturnsAsync(new ListResponse<ExchangeRateResponse> { Data = [rate] });
        var service = CreateService(
            categories:
            [
                Category(10, "Salary"),
                Category(11, "Groceries"),
                Category(12, "Internal transfer", isSystem: true) with { SystemCode = "internal-transfer" },
                Category(13, "Transfer", isSystem: true) with { SystemCode = "transfer" },
                Category(14, "Correction", isSystem: true) with { SystemCode = "correction" },
            ],
            accounts: [Account(20, "USD"), Account(21, "EUR", isEnabled: false)],
            transactions:
            [
                Transaction(1, 20, 10, 5000m, postingDate),
                Transaction(2, 20, 11, -3000m, postingDate),
                Transaction(3, 21, 12, 2000m, postingDate),
                Transaction(4, 21, 12, -3000m, postingDate),
                Transaction(5, 20, 13, 30m, postingDate),
                Transaction(6, 20, 14, -50m, postingDate),
            ],
            rates: [rate], exchangeRateServiceOverride: exchangeRates, reportOwner: owner);

        var separateCategory = await service.GetCategoriesReportData(UserId, "USD", Filters());
        var separateMonth = (await service.GetMonthlyHistory(UserId, 2026, "USD")).Data.Single(row => row.Month == 5);
        owner.InternalTransferAccountingMode = InternalTransferAccountingMode.IncomeAndExpense;
        var includedCategory = await service.GetCategoriesReportData(UserId, "USD", Filters());
        var includedMonth = (await service.GetMonthlyHistory(UserId, 2026, "USD")).Data.Single(row => row.Month == 5);

        Assert.Equal((5000m, 3000m), (separateCategory.Metadata.TotalIncome, separateCategory.Metadata.TotalOutcome));
        Assert.Equal((6000m, 4500m), (includedCategory.Metadata.TotalIncome, includedCategory.Metadata.TotalOutcome));
        Assert.Equal((5000m, -3000m, 2000m), (separateMonth.Income, separateMonth.Expense, separateMonth.Savings));
        Assert.Equal((6000m, -4500m, 1500m), (includedMonth.Income, includedMonth.Expense, includedMonth.Savings));
        Assert.Equal(InternalTransferAccountingMode.IncomeAndExpense, includedMonth.InternalTransferAccountingMode);
        Assert.Equal(InternalTransferAccountingMode.IncomeAndExpense, includedCategory.Metadata.InternalTransferAccountingMode);
        Assert.Equal(12, includedCategory.Metadata.InternalTransferCategoryId);
        Assert.Equal(separateCategory.Data.ToArray(), includedCategory.Data.ToArray());
        Assert.Equal(separateCategory.Metadata.InternalTransfers, includedCategory.Metadata.InternalTransfers);
        Assert.Equal(new InternalTransferSummary
        {
            AmountReceived = 1000m,
            AmountSent = 1500m,
            NetChange = -500m,
            TransactionCount = 2,
        }, includedCategory.Metadata.InternalTransfers);
    }

    [Fact]
    public async Task GetCategoriesReportData_UsesTranslationKeyForMetadataName()
    {
        var service = CreateService(
            categories: [Category(id: 10, name: "Groceries")],
            accounts: [Account(id: 20, currency: "USD")],
            transactions: [Transaction(id: 1, accountId: 20, categoryId: 10, amount: -25m)],
            rates: []);

        var result = await service.GetCategoriesReportData(UserId, "USD", Filters());

        Assert.Equal("reports.categoryReport", result.Metadata.Name);
        Assert.NotEqual("Расходы по категориям", result.Metadata.Name);
    }

    [Fact]
    public async Task GetMonthlyFinancialReport_CalculatesTotalsBalancesAndExcludesTransfers()
    {
        var incomeCategory = Category(id: 10, name: "Salary");
        var expenseCategory = Category(id: 11, name: "Groceries");
        var transferCategory = Category(id: 12, name: "Transfer", isSystem: true);
        var service = CreateService(
            categories: [incomeCategory, expenseCategory, transferCategory],
            accounts: [Account(id: 20, currency: "USD"), Account(id: 21, currency: "USD")],
            transactions:
            [
                Transaction(id: 1, accountId: 20, categoryId: incomeCategory.Id, amount: 50m, created: Start.AddDays(-1)),
                Transaction(id: 2, accountId: 20, categoryId: incomeCategory.Id, amount: 300m, created: Start.AddDays(1)),
                Transaction(id: 3, accountId: 20, categoryId: expenseCategory.Id, amount: -70m, created: Start.AddDays(2)),
                Transaction(id: 4, accountId: 20, categoryId: transferCategory.Id, amount: -100m, created: Start.AddDays(3)),
                Transaction(id: 5, accountId: 21, categoryId: transferCategory.Id, amount: 100m, created: Start.AddDays(3)),
                Transaction(id: 6, accountId: 20, categoryId: expenseCategory.Id, amount: -999m, created: End.AddDays(1))
            ],
            rates: []);

        MonthlyFinancialReport report = await service.GetMonthlyFinancialReport(UserId, 2026, 5);

        Assert.Equal("USD", report.Currency);
        Assert.Equal(300m, report.TotalIncome);
        Assert.Equal(70m, report.TotalExpenses);
        Assert.Equal(230m, report.SurplusOrDeficit);
        Assert.Equal(50m, report.OpeningBalance);
        Assert.Equal(280m, report.ClosingBalance);
        Assert.Equal(70m / 300m * 100m, report.SpentIncomePercentage);
        Assert.Single(report.IncomeCategories);
        Assert.Equal("Salary", report.IncomeCategories[0].Name);
        Assert.Single(report.ExpenseCategories);
        Assert.Equal("Groceries", report.ExpenseCategories[0].Name);
        Assert.DoesNotContain(typeof(MonthlyFinancialReport).GetProperties(), property => property.Name is "IncomeTransactions" or "ExpenseTransactions");
    }

    [Fact]
    public async Task GetMonthlyFinancialReport_UsesOnlyTheSelectedActiveAccounts()
    {
        var incomeCategory = Category(id: 10, name: "Salary");
        var expenseCategory = Category(id: 11, name: "Groceries");
        var service = CreateService(
            categories: [incomeCategory, expenseCategory],
            accounts: [Account(id: 20, currency: "USD"), Account(id: 21, currency: "USD")],
            transactions:
            [
                Transaction(id: 1, accountId: 20, categoryId: incomeCategory.Id, amount: 50m, created: Start.AddDays(-1)),
                Transaction(id: 2, accountId: 20, categoryId: incomeCategory.Id, amount: 300m, created: Start.AddDays(1)),
                Transaction(id: 3, accountId: 20, categoryId: expenseCategory.Id, amount: -70m, created: Start.AddDays(2)),
                Transaction(id: 4, accountId: 21, categoryId: incomeCategory.Id, amount: 1_000m, created: Start.AddDays(1)),
                Transaction(id: 5, accountId: 21, categoryId: expenseCategory.Id, amount: -500m, created: Start.AddDays(2))
            ],
            rates: []);

        MonthlyFinancialReport report = await service.GetMonthlyFinancialReport(UserId, 2026, 5, accountIds: [20]);

        Assert.Equal(300m, report.TotalIncome);
        Assert.Equal(70m, report.TotalExpenses);
        Assert.Equal(50m, report.OpeningBalance);
        Assert.Equal(280m, report.ClosingBalance);
        Assert.Equal([new MonthlyReportCategory("Salary", 300m)], report.IncomeCategories);
        Assert.Equal([new MonthlyReportCategory("Groceries", 70m)], report.ExpenseCategories);
    }

    [Fact]
    public async Task GetMonthlyFinancialReport_SummarizesSelectedAccountsInternalTransfersWithoutChangingCashFlowTotals()
    {
        var incomeCategory = Category(id: 10, name: "Salary");
        var expenseCategory = Category(id: 11, name: "Groceries");
        var ownTransferCategory = Category(id: 12, name: "Transfer", isSystem: true) with { SystemCode = "transfer" };
        var internalTransferCategory = Category(id: 13, name: "Internal transfer", isSystem: true) with { SystemCode = "internal-transfer" };
        var service = CreateService(
            categories: [incomeCategory, expenseCategory, ownTransferCategory, internalTransferCategory],
            accounts: [Account(id: 20, currency: "USD"), Account(id: 21, currency: "USD")],
            transactions:
            [
                Transaction(id: 1, accountId: 20, categoryId: internalTransferCategory.Id, amount: 10m, created: Start.AddDays(-1)),
                Transaction(id: 2, accountId: 20, categoryId: incomeCategory.Id, amount: 100m),
                Transaction(id: 3, accountId: 20, categoryId: expenseCategory.Id, amount: -20m),
                Transaction(id: 4, accountId: 20, categoryId: internalTransferCategory.Id, amount: 75m),
                Transaction(id: 5, accountId: 20, categoryId: internalTransferCategory.Id, amount: -30m),
                Transaction(id: 6, accountId: 20, categoryId: ownTransferCategory.Id, amount: -9m),
                Transaction(id: 7, accountId: 21, categoryId: internalTransferCategory.Id, amount: 90m)
            ],
            rates: []);

        MonthlyFinancialReport report = await service.GetMonthlyFinancialReport(UserId, 2026, 5, accountIds: [20]);

        Assert.Equal(100m, report.TotalIncome);
        Assert.Equal(20m, report.TotalExpenses);
        Assert.Equal([new MonthlyReportCategory("Salary", 100m)], report.IncomeCategories);
        Assert.Equal([new MonthlyReportCategory("Groceries", 20m)], report.ExpenseCategories);
        Assert.DoesNotContain(report.LargestExpenses, expense => expense.Amount is -30m or -9m);
        Assert.Equal(75m, report.InternalTransfers.AmountReceived);
        Assert.Equal(30m, report.InternalTransfers.AmountSent);
        Assert.Equal(45m, report.InternalTransfers.NetChange);
        Assert.Equal(2, report.InternalTransfers.TransactionCount);
        Assert.Equal(10m, report.OpeningBalance);
        Assert.Equal(126m, report.ClosingBalance);
    }

    [Fact]
    public async Task GetMonthlyFinancialReport_IncludesBothDirectionsOfBalancedTransfersInPersonalReports()
    {
        var owner = new AppUser { Id = UserId, Currency = new Currency { Key = "USD" } };
        var service = CreateService(
            categories:
            [
                Category(10, "Salary"),
                Category(11, "Internal transfer", isSystem: true) with { SystemCode = "internal-transfer" },
                Category(12, "Correction", isSystem: true) with { SystemCode = "correction" },
            ],
            accounts: [Account(20, "USD")],
            transactions:
            [
                Transaction(1, 20, 10, 50m),
                Transaction(2, 20, 11, 5m),
                Transaction(3, 20, 11, -5m),
                Transaction(4, 20, 12, 20m),
            ],
            rates: [], reportOwner: owner);

        MonthlyFinancialReport separate = await service.GetMonthlyFinancialReport(UserId, 2026, 5);
        owner.InternalTransferAccountingMode = InternalTransferAccountingMode.IncomeAndExpense;
        MonthlyFinancialReport included = await service.GetMonthlyFinancialReport(UserId, 2026, 5);
        byte[] pdf = await service.GetMonthlyFinancialReportPdf(UserId, 2026, 5);

        Assert.Equal(InternalTransferAccountingMode.IncomeAndExpense, included.InternalTransferAccountingMode);
        Assert.Equal((55m, 5m, 50m), (included.TotalIncome, included.TotalExpenses, included.SurplusOrDeficit));
        Assert.Equal(separate.OpeningBalance, included.OpeningBalance);
        Assert.Equal(separate.ClosingBalance, included.ClosingBalance);
        Assert.Equal(separate.InternalTransfers, included.InternalTransfers);
        Assert.Equal(0m, included.InternalTransfers.NetChange);
        Assert.Contains(new MonthlyReportCategory("Internal transfer", 5m), included.IncomeCategories);
        Assert.Equal(new MonthlyReportCategory("Internal transfer", 5m), Assert.Single(included.ExpenseCategories));
        Assert.Equal("Internal transfer", Assert.Single(included.LargestExpenses).Category);
        Assert.True(pdf.AsSpan().StartsWith("%PDF"u8));
    }

    [Fact]
    public async Task GetMonthlyFinancialReport_IncludesAllActiveAccountsWhenNoSelectionIsSupplied()
    {
        var incomeCategory = Category(id: 10, name: "Salary");
        var expenseCategory = Category(id: 11, name: "Groceries");
        var service = CreateService(
            categories: [incomeCategory, expenseCategory],
            accounts: [Account(id: 20, currency: "USD"), Account(id: 21, currency: "USD")],
            transactions:
            [
                Transaction(id: 1, accountId: 20, categoryId: incomeCategory.Id, amount: 50m, created: Start.AddDays(-1)),
                Transaction(id: 2, accountId: 20, categoryId: incomeCategory.Id, amount: 300m, created: Start.AddDays(1)),
                Transaction(id: 3, accountId: 20, categoryId: expenseCategory.Id, amount: -70m, created: Start.AddDays(2)),
                Transaction(id: 4, accountId: 21, categoryId: incomeCategory.Id, amount: 1_000m, created: Start.AddDays(1)),
                Transaction(id: 5, accountId: 21, categoryId: expenseCategory.Id, amount: -500m, created: Start.AddDays(2))
            ],
            rates: []);

        MonthlyFinancialReport report = await service.GetMonthlyFinancialReport(UserId, 2026, 5);

        Assert.Equal(1_300m, report.TotalIncome);
        Assert.Equal(570m, report.TotalExpenses);
        Assert.Equal(50m, report.OpeningBalance);
        Assert.Equal(780m, report.ClosingBalance);
    }

    [Fact]
    public async Task GetMonthlyFinancialReport_RejectsAccountsOutsideTheCurrentUsersActiveScope()
    {
        var service = CreateService(
            categories: [Category(id: 10, name: "Salary")],
            accounts: [Account(id: 20, currency: "USD")],
            transactions: [],
            rates: []);

        await Assert.ThrowsAsync<ValidationFailedException>(() => service.GetMonthlyFinancialReport(UserId, 2026, 5, accountIds: [999]));
    }

    [Fact]
    public async Task GetMonthlyFinancialReport_RejectsAnEmptyExplicitAccountSelection()
    {
        var service = CreateService(
            categories: [Category(id: 10, name: "Salary")],
            accounts: [Account(id: 20, currency: "USD")],
            transactions: [],
            rates: []);

        await Assert.ThrowsAsync<ValidationFailedException>(() => service.GetMonthlyFinancialReport(UserId, 2026, 5, accountIds: []));
    }

    [Fact]
    public async Task GetMonthlyFinancialReport_ReturnsTenLargestConvertedExpensesAndExcludesTransfers()
    {
        var housing = Category(id: 10, name: "Housing");
        var rent = Category(id: 11, name: "Rent", parentId: housing.Id);
        var transfer = Category(id: 12, name: "Transfer", isSystem: true);
        var service = CreateService(
            categories: [housing, rent, transfer],
            accounts: [Account(id: 20, currency: "USD"), Account(id: 21, currency: "EUR")],
            transactions:
            [
                Transaction(id: 1, accountId: 20, categoryId: rent.Id, amount: -1m),
                Transaction(id: 2, accountId: 20, categoryId: rent.Id, amount: -2m),
                Transaction(id: 3, accountId: 20, categoryId: rent.Id, amount: -3m, comment: "First tied expense"),
                Transaction(id: 4, accountId: 20, categoryId: rent.Id, amount: -4m),
                Transaction(id: 5, accountId: 20, categoryId: rent.Id, amount: -5m),
                Transaction(id: 6, accountId: 20, categoryId: rent.Id, amount: -6m),
                Transaction(id: 7, accountId: 20, categoryId: rent.Id, amount: -7m),
                Transaction(id: 8, accountId: 20, categoryId: rent.Id, amount: -8m),
                Transaction(id: 9, accountId: 20, categoryId: rent.Id, amount: -9m),
                Transaction(id: 10, accountId: 20, categoryId: rent.Id, amount: -10m),
                Transaction(id: 11, accountId: 20, categoryId: rent.Id, amount: -11m),
                Transaction(id: 12, accountId: 21, categoryId: rent.Id, amount: -30m),
                Transaction(id: 13, accountId: 20, categoryId: transfer.Id, amount: -999m),
                Transaction(id: 14, accountId: 20, categoryId: rent.Id, amount: -3m, created: Start.AddDays(3), comment: "Second tied expense")
            ],
            rates:
            [
                Rate(currencyTo: "EUR", rate: 2m, date: Start.AddDays(12)),
                Rate(currencyTo: "EUR", rate: 2m, date: ClockNow.Date)
            ]);

        MonthlyFinancialReport report = await service.GetMonthlyFinancialReport(UserId, 2026, 5);

        Assert.Equal([15m, 11m, 10m, 9m, 8m, 7m, 6m, 5m, 4m, 3m], report.LargestExpenses.Select(expense => Math.Abs(expense.Amount)));
        Assert.All(report.LargestExpenses, expense => Assert.Equal("Housing / Rent", expense.Category));
        Assert.DoesNotContain(report.LargestExpenses, expense => Math.Abs(expense.Amount) == 999m);
        Assert.Contains(report.LargestExpenses, expense => expense.Description == "First tied expense");
        Assert.DoesNotContain(report.LargestExpenses, expense => expense.Description == "Second tied expense");
    }

    [Fact]
    public async Task GetMonthlyFinancialReport_UsesFullCategoryPathsAndGroupsOnlySubThresholdTotals()
    {
        var incomeParent = Category(id: 10, name: "Income");
        var salary = Category(id: 11, name: "Salary", parentId: incomeParent.Id);
        var dividends = Category(id: 12, name: "Dividends", parentId: incomeParent.Id);
        var transport = Category(id: 20, name: "Transport");
        var maintenance = Category(id: 21, name: "Maintenance", parentId: transport.Id);
        var tolls = Category(id: 22, name: "Tolls", parentId: transport.Id);
        var groceries = Category(id: 23, name: "Groceries");
        var service = CreateService(
            categories: [incomeParent, salary, dividends, transport, maintenance, tolls, groceries],
            accounts: [Account(id: 30, currency: "USD")],
            transactions:
            [
                Transaction(id: 1, accountId: 30, categoryId: salary.Id, amount: 100m),
                Transaction(id: 2, accountId: 30, categoryId: dividends.Id, amount: 9.99m),
                Transaction(id: 3, accountId: 30, categoryId: maintenance.Id, amount: -10m),
                Transaction(id: 4, accountId: 30, categoryId: tolls.Id, amount: -9.99m),
                Transaction(id: 5, accountId: 30, categoryId: groceries.Id, amount: -4m)
            ],
            rates: []);

        MonthlyFinancialReport report = await service.GetMonthlyFinancialReport(UserId, 2026, 5);

        Assert.Collection(
            report.IncomeCategories,
            category => Assert.Equal(new MonthlyReportCategory("Income / Salary", 100m), category),
            category => Assert.Equal(new MonthlyReportCategory("Other", 9.99m), category));
        Assert.Collection(
            report.ExpenseCategories,
            category => Assert.Equal(new MonthlyReportCategory("Transport / Maintenance", 10m), category),
            category => Assert.Equal(new MonthlyReportCategory("Other", 13.99m), category));
        Assert.DoesNotContain(report.IncomeCategories, category => category.Name == "Income / Dividends");
        Assert.DoesNotContain(report.ExpenseCategories, category => category.Name is "Transport / Tolls" or "Groceries");
    }

    [Fact]
    public async Task GetMonthlyFinancialReport_KeepsAScopedOtherBucketDistinctFromAnExistingCategory()
    {
        var other = Category(id: 10, name: "Other");
        var groceries = Category(id: 11, name: "Groceries");
        var service = CreateService(
            categories: [other, groceries],
            accounts: [Account(id: 20, currency: "USD")],
            transactions:
            [
                Transaction(id: 1, accountId: 20, categoryId: other.Id, amount: -10m),
                Transaction(id: 2, accountId: 20, categoryId: groceries.Id, amount: -1m)
            ],
            rates: []);

        MonthlyFinancialReport report = await service.GetMonthlyFinancialReport(UserId, 2026, 5);

        Assert.Collection(
            report.ExpenseCategories,
            category => Assert.Equal(new MonthlyReportCategory("Other", 10m), category),
            category => Assert.Equal(new MonthlyReportCategory("Other (small categories)", 1m), category));
    }

    [Fact]
    public async Task GetMonthlyFinancialReport_UsesUnavailableSpentIncomeWhenIncomeIsZero()
    {
        var expenseCategory = Category(id: 10, name: "Utilities");
        var service = CreateService(
            categories: [expenseCategory],
            accounts: [Account(id: 20, currency: "USD")],
            transactions: [Transaction(id: 1, accountId: 20, categoryId: expenseCategory.Id, amount: -45m)],
            rates: []);

        MonthlyFinancialReport report = await service.GetMonthlyFinancialReport(UserId, 2026, 5);

        Assert.Equal(0m, report.TotalIncome);
        Assert.Equal(45m, report.TotalExpenses);
        Assert.Null(report.SpentIncomePercentage);
    }

    [Fact]
    public async Task GetMonthlyFinancialReport_UsesTodayRateForCurrentMonthClosingBalance()
    {
        var service = CreateService(
            categories: [Category(id: 10, name: "Salary")],
            accounts: [Account(id: 20, currency: "EUR")],
            transactions: [Transaction(id: 1, accountId: 20, categoryId: 10, amount: 120m, created: ClockNow.Date.AddDays(-2))],
            rates:
            [
                Rate(currencyTo: "EUR", rate: 2m, date: ClockNow.Date.AddDays(-2)),
                Rate(currencyTo: "EUR", rate: 2m, date: ClockNow.Date)
            ],
            clock: new FakeClock(ClockNow));

        MonthlyFinancialReport report = await service.GetMonthlyFinancialReport(UserId, ClockNow.Year, ClockNow.Month);

        Assert.Equal(60m, report.TotalIncome);
        Assert.Equal(60m, report.ClosingBalance);
    }

    [Fact]
    public async Task GetMonthlyFinancialReport_ThrowsWhenAnActiveForeignCurrencyRateIsUnavailable()
    {
        var service = CreateService(
            categories: [Category(id: 10, name: "Salary")],
            accounts: [Account(id: 20, currency: "EUR")],
            transactions: [Transaction(id: 1, accountId: 20, categoryId: 10, amount: 120m)],
            rates: []);

        await Assert.ThrowsAsync<ValidationFailedException>(() => service.GetMonthlyFinancialReport(UserId, 2026, 5));
    }

    [Fact]
    public async Task GetMonthlyFinancialReport_RejectsFutureMonthsBeforeCalculatingTheMonthEnd()
    {
        var service = CreateService(categories: [], accounts: [], transactions: [], rates: [], clock: new FakeClock(ClockNow));

        await Assert.ThrowsAsync<ValidationFailedException>(() => service.GetMonthlyFinancialReport(UserId, 9998, 12));
    }

    [Fact]
    public async Task GetMonthlyFinancialReport_UsesTheRequestedUserIdForEveryDataSource()
    {
        const int requestedUserId = 77;
        var uow = new Mock<IInExUnitOfWork>();
        var accountService = new Mock<IAccountService>();
        var categoryService = new Mock<ICategoryService>();
        var transactionService = new Mock<ITransactionService>();
        var exchangeRateService = new Mock<IExchangeRateService>();
        var userRepository = new Mock<IRepository<AppUser>>();

        userRepository.Setup(repository => repository.Get(
                true,
                It.IsAny<Expression<Func<AppUser, bool>>?>(),
                It.IsAny<Expression<Func<AppUser, object>>[]>()))
            .Returns(new[]
            {
                new AppUser { Id = requestedUserId, Currency = new Currency { Key = "USD", Name = "US Dollar" } }
            }.AsQueryable());
        uow.Setup(unitOfWork => unitOfWork.UserRepository).Returns(userRepository.Object);
        accountService.Setup(service => service.Get(requestedUserId, ActivityMode.ACTIVE))
            .Returns(new ListResponse<AccountResponse> { Data = [] });
        categoryService.Setup(service => service.Get(requestedUserId, ActivityMode.ALL))
            .Returns(new ListResponse<CategoryResponse> { Data = [] });
        transactionService.Setup(service => service.Get(requestedUserId, ActivityMode.ALL, It.IsAny<IDictionary<string, string>>()))
            .Returns(new ListResponse<TransactionResponse> { Data = [] });
        exchangeRateService.Setup(service => service.Get(requestedUserId, It.IsAny<DateTime>(), It.IsAny<DateTime>(), "USD", It.IsAny<CancellationToken>()))
            .ReturnsAsync(new ListResponse<ExchangeRateResponse> { Data = [] });

        var service = new ReportService(
            uow.Object,
            accountService.Object,
            categoryService.Object,
            transactionService.Object,
            exchangeRateService.Object,
            new FakeClock(ClockNow));

        await service.GetMonthlyFinancialReport(requestedUserId, 2026, 5);

        accountService.Verify(service => service.Get(requestedUserId, ActivityMode.ACTIVE), Times.Once);
        categoryService.Verify(service => service.Get(requestedUserId, ActivityMode.ALL), Times.Once);
        transactionService.Verify(service => service.Get(requestedUserId, ActivityMode.ALL, It.IsAny<IDictionary<string, string>>()), Times.Once);
        exchangeRateService.Verify(service => service.Get(requestedUserId, It.IsAny<DateTime>(), It.IsAny<DateTime>(), "USD", It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task GetMonthlyFinancialReport_IncludesExplicitlySelectedActiveLinkedUserWithoutMergingCategories()
    {
        const int linkedUserId = 84;
        var internalTransferCategory = Category(11, "Internal transfer", isSystem: true) with { SystemCode = "internal-transfer" };
        var uow = new Mock<IInExUnitOfWork>();
        var accountService = new Mock<IAccountService>();
        var categoryService = new Mock<ICategoryService>();
        var transactionService = new Mock<ITransactionService>();
        var exchangeRateService = new Mock<IExchangeRateService>();
        var userRepository = new Mock<IRepository<AppUser>>();
        var linkRepository = new Mock<IRepository<UserAccountLink>>();

        userRepository.Setup(repository => repository.Get(true, It.IsAny<Expression<Func<AppUser, bool>>?>(), It.IsAny<Expression<Func<AppUser, object>>[]>()))
            .Returns(new[]
            {
                new AppUser
                {
                    Id = UserId, Currency = new Currency { Key = "USD" },
                    InternalTransferAccountingMode = InternalTransferAccountingMode.IncomeAndExpense,
                },
                new AppUser
                {
                    Id = linkedUserId, Currency = new Currency { Key = "EUR" },
                    InternalTransferAccountingMode = InternalTransferAccountingMode.IncomeAndExpense,
                },
            }.AsQueryable());
        linkRepository.Setup(repository => repository.Get(true, It.IsAny<Expression<Func<UserAccountLink, bool>>?>(), It.IsAny<Expression<Func<UserAccountLink, object>>[]>()))
            .Returns(new[]
            {
                new UserAccountLink { MasterUserId = UserId, LinkedUserId = linkedUserId, Status = UserAccountLinkStatus.Active },
            }.AsQueryable());
        uow.SetupGet(unitOfWork => unitOfWork.UserRepository).Returns(userRepository.Object);
        uow.SetupGet(unitOfWork => unitOfWork.UserAccountLinkRepository).Returns(linkRepository.Object);

        accountService.Setup(service => service.Get(UserId, ActivityMode.ACTIVE))
            .Returns(new ListResponse<AccountResponse> { Data = [Account(20, "USD")] });
        accountService.Setup(service => service.Get(linkedUserId, ActivityMode.ACTIVE))
            .Returns(new ListResponse<AccountResponse> { Data = [Account(21, "EUR")] });
        categoryService.Setup(service => service.Get(UserId, ActivityMode.ALL))
            .Returns(new ListResponse<CategoryResponse> { Data = [Category(10, "Salary"), internalTransferCategory] });
        categoryService.Setup(service => service.Get(linkedUserId, ActivityMode.ALL))
            .Returns(new ListResponse<CategoryResponse> { Data = [Category(10, "Salary"), internalTransferCategory] });
        transactionService.Setup(service => service.Get(UserId, ActivityMode.ALL, It.IsAny<IDictionary<string, string>>()))
            .Returns(new ListResponse<TransactionResponse>
            {
                Data = [Transaction(1, 20, 10, 100m, Start.AddDays(1)), Transaction(3, 20, 11, -25m, Start.AddDays(1))]
            });
        transactionService.Setup(service => service.Get(linkedUserId, ActivityMode.ALL, It.IsAny<IDictionary<string, string>>()))
            .Returns(new ListResponse<TransactionResponse>
            {
                Data = [Transaction(2, 21, 10, 100m, Start.AddDays(1)), Transaction(4, 21, 11, 50m, Start.AddDays(1))]
            });
        exchangeRateService.Setup(service => service.Get(UserId, It.IsAny<DateTime>(), It.IsAny<DateTime>(), "USD", It.IsAny<CancellationToken>()))
            .ReturnsAsync(new ListResponse<ExchangeRateResponse> { Data = [] });
        exchangeRateService.Setup(service => service.Get(linkedUserId, It.IsAny<DateTime>(), It.IsAny<DateTime>(), "USD", It.IsAny<CancellationToken>()))
            .ReturnsAsync(new ListResponse<ExchangeRateResponse> { Data = [Rate("EUR", 2m, Start.AddDays(1)), Rate("EUR", 2m, ClockNow.Date)] });

        var service = new ReportService(uow.Object, accountService.Object, categoryService.Object, transactionService.Object, exchangeRateService.Object, new FakeClock(ClockNow));

        MonthlyFinancialReport report = await service.GetMonthlyFinancialReport(UserId, 2026, 5, linkedUserIds: [linkedUserId]);

        Assert.Equal(InternalTransferAccountingMode.Separate, report.InternalTransferAccountingMode);
        Assert.Equal(150m, report.TotalIncome);
        Assert.Equal(0m, report.TotalExpenses);
        Assert.Equal([50m, 100m], report.IncomeCategories.Select(category => category.Amount).Order().ToArray());
        Assert.Equal(2, report.IncomeCategories.Count(category => category.Name == "Salary"));
        Assert.Equal((25m, 25m), (report.InternalTransfers.AmountReceived, report.InternalTransfers.AmountSent));
    }

    [Fact]
    public async Task GetMonthlyFinancialReport_RejectsAnUnrelatedLinkedUserBeforeLoadingTheirData()
    {
        const int unrelatedUserId = 84;
        var uow = new Mock<IInExUnitOfWork>();
        var accountService = new Mock<IAccountService>();
        var userRepository = new Mock<IRepository<AppUser>>();
        var linkRepository = new Mock<IRepository<UserAccountLink>>();

        userRepository.Setup(repository => repository.Get(true, It.IsAny<Expression<Func<AppUser, bool>>?>(), It.IsAny<Expression<Func<AppUser, object>>[]>()))
            .Returns(new[] { new AppUser { Id = UserId, Currency = new Currency { Key = "USD" } } }.AsQueryable());
        linkRepository.Setup(repository => repository.Get(true, It.IsAny<Expression<Func<UserAccountLink, bool>>?>(), It.IsAny<Expression<Func<UserAccountLink, object>>[]>()))
            .Returns(Array.Empty<UserAccountLink>().AsQueryable());
        uow.SetupGet(unitOfWork => unitOfWork.UserRepository).Returns(userRepository.Object);
        uow.SetupGet(unitOfWork => unitOfWork.UserAccountLinkRepository).Returns(linkRepository.Object);
        accountService.Setup(service => service.Get(UserId, ActivityMode.ACTIVE))
            .Returns(new ListResponse<AccountResponse> { Data = [] });

        var service = new ReportService(
            uow.Object,
            accountService.Object,
            Mock.Of<ICategoryService>(),
            Mock.Of<ITransactionService>(),
            Mock.Of<IExchangeRateService>(),
            new FakeClock(ClockNow));

        await Assert.ThrowsAsync<ValidationFailedException>(() => service.GetMonthlyFinancialReport(UserId, 2026, 5, linkedUserIds: [unrelatedUserId]));
        accountService.Verify(service => service.Get(unrelatedUserId, It.IsAny<ActivityMode>()), Times.Never);
    }

    [Fact]
    public async Task GetMonthlyFinancialReportPdf_ExcludesInactiveByrHistoricalBalanceAndRetainsInactiveCategory()
    {
        var inactiveCategory = Category(id: 10, name: "Salary", isEnabled: false);
        var service = CreateService(
            categories: [inactiveCategory],
            accounts:
            [
                Account(id: 20, currency: "USD"),
                Account(id: 21, currency: "BYR", isEnabled: false)
            ],
            transactions:
            [
                Transaction(id: 1, accountId: 21, categoryId: 10, amount: 500m, created: new DateTime(2026, 4, 15)),
                Transaction(id: 2, accountId: 20, categoryId: 10, amount: 500m)
            ],
            rates: []);

        MonthlyFinancialReport report = await service.GetMonthlyFinancialReport(UserId, 2026, 5);
        byte[] pdf = await service.GetMonthlyFinancialReportPdf(UserId, 2026, 5);

        Assert.Equal(500m, report.TotalIncome);
        Assert.Equal(0m, report.OpeningBalance);
        Assert.Equal(500m, report.ClosingBalance);
        Assert.Single(report.IncomeCategories);
        Assert.Equal(inactiveCategory.Name, report.IncomeCategories[0].Name);
        Assert.True(pdf.Length > 4);
        Assert.Equal("%PDF", System.Text.Encoding.ASCII.GetString(pdf, 0, 4));
    }

    [Fact]
    public async Task GetNetWorthHistory_UsesClockForCurrentMonthWindow()
    {
        var service = CreateService(
            categories: [],
            accounts: [Account(id: 20, currency: "USD")],
            transactions: [Transaction(id: 1, accountId: 20, categoryId: 10, amount: 100m, created: new DateTime(2026, 4, 10))],
            rates: [],
            clock: new FakeClock(ClockNow));

        var result = await service.GetNetWorthHistory(UserId, 2);
        var rows = result.Data.ToList();

        Assert.Equal(["2026-04", "2026-05"], rows.Select(row => row.Month));
        Assert.Equal(new DateTime(2026, 4, 30), rows[0].MonthEnd);
        Assert.Equal(ClockNow.Date, rows[1].MonthEnd);
    }

    [Fact]
    public async Task GetNetWorthHistory_ExcludesInactiveAccounts()
    {
        var service = CreateService(
            categories: [],
            accounts: [Account(id: 20, currency: "USD", isEnabled: false)],
            transactions: [Transaction(id: 1, accountId: 20, categoryId: 10, amount: 125m, created: new DateTime(2026, 3, 12))],
            rates: [],
            clock: new FakeClock(ClockNow));

        var result = await service.GetNetWorthHistory(UserId, 3);
        var rows = result.Data.ToList();

        Assert.All(rows, row => Assert.Equal(0m, row.NetWorth));
    }

    [Fact]
    public async Task GetNetWorthHistory_ConvertsEachMonthUsingAvailableReportDate()
    {
        var service = CreateService(
            categories: [],
            accounts:
            [
                Account(id: 20, currency: "USD"),
                Account(id: 21, currency: "EUR")
            ],
            transactions:
            [
                Transaction(id: 1, accountId: 20, categoryId: 10, amount: 100m, created: new DateTime(2026, 4, 10)),
                Transaction(id: 2, accountId: 21, categoryId: 10, amount: 120m, created: new DateTime(2026, 4, 10)),
                Transaction(id: 3, accountId: 21, categoryId: 10, amount: 60m, created: new DateTime(2026, 5, 10))
            ],
            rates:
            [
                Rate(currencyTo: "EUR", rate: 2m, date: new DateTime(2026, 4, 30)),
                Rate(currencyTo: "EUR", rate: 3m, date: ClockNow.Date)
            ],
            clock: new FakeClock(ClockNow));

        var result = await service.GetNetWorthHistory(UserId, 2);
        var rows = result.Data.ToList();

        Assert.Equal(160m, rows[0].NetWorth);
        Assert.Equal(160m, rows[1].NetWorth);
    }

    [Fact]
    public async Task GetNetWorthHistory_ConvertsCurrentMonthUsingTodayRate()
    {
        var service = CreateService(
            categories: [],
            accounts: [Account(id: 20, currency: "EUR")],
            transactions: [Transaction(id: 1, accountId: 20, categoryId: 10, amount: 120m, created: new DateTime(2026, 5, 10))],
            rates:
            [
                Rate(currencyTo: "EUR", rate: 3m, date: ClockNow.Date)
            ],
            clock: new FakeClock(ClockNow));

        var result = await service.GetNetWorthHistory(UserId, 1);
        var row = Assert.Single(result.Data);

        Assert.Equal("2026-05", row.Month);
        Assert.Equal(ClockNow.Date, row.MonthEnd);
        Assert.Equal(40m, row.NetWorth);
    }

    [Fact]
    public async Task GetNetWorthHistory_RequestsRatesForBynAndRubAccountsThroughExchangeRateService()
    {
        var exchangeRateService = new Mock<IExchangeRateService>();
        var service = CreateService(
            categories: [],
            accounts:
            [
                Account(id: 20, currency: "BYN"),
                Account(id: 21, currency: "RUB")
            ],
            transactions:
            [
                Transaction(id: 1, accountId: 20, categoryId: 10, amount: 100m, created: new DateTime(2026, 5, 10)),
                Transaction(id: 2, accountId: 21, categoryId: 10, amount: 200m, created: new DateTime(2026, 5, 10))
            ],
            rates:
            [
                Rate(currencyTo: "BYN", rate: 2m, date: ClockNow.Date),
                Rate(currencyTo: "RUB", rate: 100m, date: ClockNow.Date)
            ],
            clock: new FakeClock(ClockNow),
            exchangeRateServiceOverride: exchangeRateService);

        await service.GetNetWorthHistory(UserId, 1);

        exchangeRateService.Verify(
            serviceMock => serviceMock.Get(
                UserId,
                new DateTime(2026, 4, 24),
                ClockNow.Date,
                "USD",
                It.IsAny<CancellationToken>()),
            Times.Once);
    }

    [Fact]
    public async Task GetNetWorthHistory_ReturnsZeroRowsForEmptyHistory()
    {
        var service = CreateService(
            categories: [],
            accounts: [],
            transactions: [],
            rates: [],
            clock: new FakeClock(ClockNow));

        var result = await service.GetNetWorthHistory(UserId, 2);
        var rows = result.Data.ToList();

        Assert.Equal(["2026-04", "2026-05"], rows.Select(row => row.Month));
        Assert.All(rows, row =>
        {
            Assert.Equal(0m, row.NetWorth);
            Assert.Equal("USD", row.Currency);
        });
    }

    [Fact]
    public async Task GetNetWorthHistory_RejectsActiveAccountWhenCurrencyIsMissing()
    {
        var service = CreateService(
            categories: [],
            accounts: [Account(id: 20, currency: "")],
            transactions: [Transaction(id: 1, accountId: 20, categoryId: 10, amount: 75m, created: new DateTime(2026, 5, 10))],
            rates: [],
            clock: new FakeClock(ClockNow));

        var exception = await Assert.ThrowsAsync<DomainRuleException>(() => service.GetNetWorthHistory(UserId, 1));

        Assert.Equal("incomplete-net-worth-data", exception.Rule);
    }

    [Fact]
    public async Task GetNetWorthHistory_RejectsZeroBalanceWhenAccountCurrencyIsMissing()
    {
        var service = CreateService(
            categories: [],
            accounts: [Account(id: 20, currency: "")],
            transactions: [],
            rates: [],
            clock: new FakeClock(ClockNow));

        var exception = await Assert.ThrowsAsync<DomainRuleException>(() => service.GetNetWorthHistory(UserId, 1));

        Assert.Equal("incomplete-net-worth-data", exception.Rule);
    }

    [Fact]
    public async Task GetNetWorthHistory_RejectsNonZeroBalanceWhenConversionRateIsMissing()
    {
        var service = CreateService(
            categories: [],
            accounts:
            [
                Account(id: 20, currency: "USD"),
                Account(id: 21, currency: "EUR")
            ],
            transactions:
            [
                Transaction(id: 1, accountId: 20, categoryId: 10, amount: 100m, created: new DateTime(2026, 5, 10)),
                Transaction(id: 2, accountId: 21, categoryId: 10, amount: 60m, created: new DateTime(2026, 5, 10))
            ],
            rates: [],
            clock: new FakeClock(ClockNow));

        var exception = await Assert.ThrowsAsync<DomainRuleException>(() => service.GetNetWorthHistory(UserId, 1));

        Assert.Equal("incomplete-net-worth-data", exception.Rule);
    }

    [Fact]
    public async Task GetNetWorthHistory_RejectsNonZeroBalanceWhenConversionRateIsZero()
    {
        var service = CreateService(
            categories: [],
            accounts:
            [
                Account(id: 20, currency: "USD"),
                Account(id: 21, currency: "EUR")
            ],
            transactions:
            [
                Transaction(id: 1, accountId: 20, categoryId: 10, amount: 100m, created: new DateTime(2026, 5, 10)),
                Transaction(id: 2, accountId: 21, categoryId: 10, amount: 60m, created: new DateTime(2026, 5, 10))
            ],
            rates:
            [
                Rate(currencyTo: "EUR", rate: 0m, date: ClockNow.Date)
            ],
            clock: new FakeClock(ClockNow));

        var exception = await Assert.ThrowsAsync<DomainRuleException>(() => service.GetNetWorthHistory(UserId, 1));

        Assert.Equal("incomplete-net-worth-data", exception.Rule);
    }

    [Fact]
    public async Task GetNetWorthHistory_CurrentPointForOneMonthEqualsActiveBaseCurrencyAccountTotal()
    {
        var service = CreateService(
            categories: [],
            accounts:
            [
                Account(id: 20, currency: "USD"),
                Account(id: 21, currency: "USD"),
                Account(id: 22, currency: "USD", isEnabled: false)
            ],
            transactions:
            [
                Transaction(id: 1, accountId: 20, categoryId: 10, amount: 125m, created: new DateTime(2026, 5, 10)),
                Transaction(id: 2, accountId: 21, categoryId: 10, amount: 75m, created: new DateTime(2026, 5, 12)),
                Transaction(id: 3, accountId: 22, categoryId: 10, amount: 500m, created: new DateTime(2026, 5, 12))
            ],
            rates: [],
            clock: new FakeClock(ClockNow));

        var result = await service.GetNetWorthHistory(UserId, 1);
        var point = Assert.Single(result.Data);

        Assert.Equal(200m, point.NetWorth);
        Assert.Equal(ClockNow.Date, point.MonthEnd);
    }

    [Fact]
    public async Task GetNetWorthHistory_UsesLatestValidRateWithinCarryForwardWindow()
    {
        var service = CreateService(
            categories: [],
            accounts: [Account(id: 20, currency: "EUR")],
            transactions: [Transaction(id: 1, accountId: 20, categoryId: 10, amount: 120m, created: new DateTime(2026, 5, 10))],
            rates:
            [
                Rate(currencyTo: "EUR", rate: 3m, date: ClockNow.Date.AddDays(-2)) with { Id = 1 },
                Rate(currencyTo: "EUR", rate: 2m, date: ClockNow.Date) with { Id = 2 },
                Rate(currencyTo: "EUR", rate: 3m, date: ClockNow.Date) with { Id = 3, IsTemporary = true }
            ],
            clock: new FakeClock(ClockNow));

        var result = await service.GetNetWorthHistory(UserId, 1);

        Assert.Equal(60m, Assert.Single(result.Data).NetWorth);
    }

    [Fact]
    public async Task GetNetWorthHistory_RejectsRateOutsideCarryForwardWindow()
    {
        var service = CreateService(
            categories: [],
            accounts: [Account(id: 20, currency: "EUR")],
            transactions: [Transaction(id: 1, accountId: 20, categoryId: 10, amount: 120m, created: new DateTime(2026, 5, 10))],
            rates: [Rate(currencyTo: "EUR", rate: 2m, date: ClockNow.Date.AddDays(-8))],
            clock: new FakeClock(ClockNow));

        var exception = await Assert.ThrowsAsync<DomainRuleException>(() => service.GetNetWorthHistory(UserId, 1));

        Assert.Equal("incomplete-net-worth-data", exception.Rule);
    }

    private static ReportService CreateService(
        IEnumerable<CategoryResponse> categories,
        IEnumerable<AccountResponse> accounts,
        IEnumerable<TransactionResponse> transactions,
        IEnumerable<ExchangeRateResponse> rates,
        IClock? clock = null,
        Mock<IExchangeRateService>? exchangeRateServiceOverride = null,
        AppUser? reportOwner = null)
    {
        var uow = new Mock<IInExUnitOfWork>();
        var accountService = new Mock<IAccountService>();
        var categoryService = new Mock<ICategoryService>();
        var transactionService = new Mock<ITransactionService>();
        var exchangeRateService = exchangeRateServiceOverride ?? new Mock<IExchangeRateService>();
        var userRepository = new Mock<IRepository<AppUser>>();

        userRepository
            .Setup(repository => repository.Get(
                true,
                It.IsAny<Expression<Func<AppUser, bool>>?>(),
                It.IsAny<Expression<Func<AppUser, object>>[]>()))
            .Returns(new[]
            {
                reportOwner ?? new AppUser
                {
                    Id = UserId,
                    CurrencyId = 1,
                    Currency = new Currency { Id = 1, Key = "USD", Name = "US Dollar" }
                }
            }.AsQueryable());

        uow
            .Setup(unitOfWork => unitOfWork.UserRepository)
            .Returns(userRepository.Object);

        accountService
            .Setup(service => service.Get(UserId, ActivityMode.ALL))
            .Returns(new ListResponse<AccountResponse> { Data = accounts });

        accountService
            .Setup(service => service.Get(UserId, ActivityMode.ACTIVE))
            .Returns(new ListResponse<AccountResponse> { Data = accounts.Where(account => account.IsEnabled) });

        categoryService
            .Setup(service => service.Get(UserId, ActivityMode.ALL))
            .Returns(new ListResponse<CategoryResponse> { Data = categories });

        transactionService
            .Setup(service => service.Get(UserId, ActivityMode.ALL, It.IsAny<IDictionary<string, string>>()))
            .Returns((int _, ActivityMode _, IDictionary<string, string> filters) =>
            {
                IEnumerable<TransactionResponse> filteredTransactions = transactions;
                if (filters.TryGetValue("start", out string? startValue) && DateTime.TryParse(startValue, out DateTime start))
                {
                    filteredTransactions = filteredTransactions.Where(transaction => transaction.Created >= start);
                }

                if (filters.TryGetValue("end", out string? endValue) && DateTime.TryParse(endValue, out DateTime end))
                {
                    filteredTransactions = filteredTransactions.Where(transaction => transaction.Created <= end);
                }

                return new ListResponse<TransactionResponse> { Data = filteredTransactions };
            });

        exchangeRateService
            .Setup(service => service.Get(UserId, Start, End, "USD", It.IsAny<CancellationToken>()))
            .ReturnsAsync(new ListResponse<ExchangeRateResponse> { Data = rates });

        exchangeRateService
            .Setup(service => service.Get(UserId, It.IsAny<DateTime>(), It.IsAny<DateTime>(), "USD", It.IsAny<CancellationToken>()))
            .ReturnsAsync((int _, DateTime rangeStart, DateTime rangeEnd, string _, CancellationToken _) =>
                new ListResponse<ExchangeRateResponse>
                {
                    Data = rates
                        .Where(rate => rate.Date.Date >= rangeStart.Date && rate.Date.Date <= rangeEnd.Date)
                        .ToList()
                });

        return new ReportService(
            uow.Object,
            accountService.Object,
            categoryService.Object,
            transactionService.Object,
            exchangeRateService.Object,
            clock ?? new FakeClock(ClockNow));
    }

    private static Dictionary<string, string> Filters() => new()
    {
        ["start"] = Start.ToString("yyyy-MM-dd"),
        ["end"] = End.ToString("yyyy-MM-dd")
    };

    private static CategoryResponse Category(int id, string name, bool isEnabled = true, bool isSystem = false, int? parentId = null) => new()
    {
        Id = id,
        ParentId = parentId,
        Key = name.ToLowerInvariant().Replace(" ", "-"),
        Name = name,
        IsEnabled = isEnabled,
        IsSystem = isSystem
    };

    private static AccountResponse Account(int id, string currency, bool isEnabled = true) => new()
    {
        Id = id,
        Key = $"account-{id}",
        Name = $"Account {id}",
        Currency = currency,
        IsEnabled = isEnabled
    };

    private static TransactionResponse Transaction(int id, int accountId, int categoryId, decimal amount, DateTime? created = null, string? comment = null) => new()
    {
        Id = id,
        AccountId = accountId,
        CategoryId = categoryId,
        Amount = amount,
        Created = created ?? Start.AddDays(id),
        Comment = comment,
        AccountCurrency = "USD"
    };

    private static ExchangeRateResponse Rate(string currencyTo, decimal rate, DateTime? date = null) => new()
    {
        CurrencyFrom = "USD",
        CurrencyTo = currencyTo,
        Date = date ?? Start.AddDays(1),
        Rate = rate
    };
}
