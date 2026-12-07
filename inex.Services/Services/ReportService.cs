using inex.Data.Repositories.Base;
using inex.Data.Models;
using inex.Services.Helpers;
using inex.Services.Models.Mappers;
using inex.Services.Models.Enums;
using inex.Services.Models.Records.Account;
using inex.Services.Models.Records.Category;
using inex.Services.Models.Records.Data;
using inex.Services.Models.Records.ExchangeRate;
using inex.Services.Models.Records.Transaction;
using inex.Services.Models.Records.Report;
using inex.Services.Infrastructure.Time;
using inex.Services.Exceptions;
using inex.Services.Reports;
using inex.Services.Services.Base;
using QuestPDF.Fluent;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;

namespace inex.Services.Services;

public partial class ReportService : Service, IReportService
{
    private const int MaxNetWorthRateCarryForwardDays = 7;

    #region Constructors

    public ReportService(IInExUnitOfWork uowInEx, IAccountService accountService, ICategoryService categoryService, ITransactionService transactionService, IExchangeRateService exchangeRateService, IClock clock) : base(uowInEx)
    {
        _accountService = accountService;
        _categoryService = categoryService;
        _transactionService = transactionService;
        _exchangeRateService = exchangeRateService;
        _clock = clock;
    }

    #endregion Constructors

    #region Public Interface

    public async Task<ListResponse<MonthlyHistoryResponse>> GetMonthlyHistory(int userId, int year, string currency, CancellationToken ct = default)
    {
        var start = new DateTime(year, 1, 1, 0, 0, 0, DateTimeKind.Utc);
        var end = new DateTime(year, 12, 31, 0, 0, 0, DateTimeKind.Utc);
        DateTime today = _clock.UtcNow.Date;
        DateTime lastActivityDate = end < today ? end : today;
        InternalTransferAccountingMode accountingMode = GetInternalTransferAccountingMode(userId);
        if (string.IsNullOrEmpty(currency))
        {
            currency = GetUserBaseCurrency(userId);
        }

        var filters = new Dictionary<string, string>
        {
            ["start"] = start.ToString("yyyy-MM-dd"),
            ["end"] = lastActivityDate.AddTicks(TimeSpan.TicksPerDay - 1).ToString("yyyy-MM-dd HH:mm:ss.fffffff")
        };
        var accounts = _accountService.Get(userId, ActivityMode.ALL).Data.ToDictionary(account => account.Id);
        var systemCategories = _categoryService.Get(userId, ActivityMode.ALL).Data
            .Where(category => category.IsSystem).ToDictionary(category => category.Id);
        var transactions = _transactionService.Get(userId, ActivityMode.ALL, filters).Data
            .Where(transaction => !systemCategories.TryGetValue(transaction.CategoryId, out CategoryResponse? category)
                || PersonalCashFlow.Includes(category.IsSystem, category.SystemCode, transaction.Amount, accountingMode))
            .Select(transaction => (Transaction: transaction, Currency: accounts.GetValueOrDefault(transaction.AccountId)?.Currency ?? currency))
            .ToList();

        var requiredRates = transactions
            .Where(item => item.Transaction.Amount != 0 && !string.Equals(item.Currency, currency, StringComparison.OrdinalIgnoreCase))
            .Select(item => (Date: item.Transaction.Created.Date, item.Currency))
            .ToArray();
        var rateMap = new Dictionary<(string, DateTime), decimal>(StringTupleDateComparer.Instance);
        if (requiredRates.Length > 0)
        {
            var rates = await _exchangeRateService.GetForDates(userId, requiredRates, currency, ct);
            foreach (var rate in rates.Data.Where(rate => rate.Rate > 0))
            {
                rateMap.TryAdd((rate.CurrencyTo, rate.Date.Date), rate.Rate);
            }
        }

        var transactionsByMonth = transactions.ToLookup(item => item.Transaction.Created.Month);
        var result = new List<MonthlyHistoryResponse>();

        for (int month = 1; month <= 12; month++)
        {
            DateTime monthStart = new(year, month, 1, 0, 0, 0, DateTimeKind.Utc);
            DateTime monthEnd = monthStart.AddDays(DateTime.DaysInMonth(year, month) - 1);
            decimal income = 0;
            decimal expense = 0;

            foreach (var (transaction, accountCurrency) in transactionsByMonth[month])
            {
                decimal amount = transaction.Amount;
                if (amount != 0 && !string.Equals(accountCurrency, currency, StringComparison.OrdinalIgnoreCase))
                {
                    if (!rateMap.TryGetValue((accountCurrency, transaction.Created.Date), out decimal rate))
                    {
                        throw new DomainRuleException("incomplete-cash-flow-data",
                            $"A {accountCurrency} exchange rate is unavailable for {transaction.Created:yyyy-MM-dd}.");
                    }

                    amount /= rate;
                }

                if (amount > 0) income += amount;
                else expense += amount;
            }

            result.Add(new MonthlyHistoryResponse
            {
                Month = month,
                MonthName = monthStart.ToString("MMM"),
                Income = income,
                Expense = expense,
                InternalTransferAccountingMode = accountingMode,
                PeriodEnd = monthStart <= lastActivityDate
                    ? (monthEnd < lastActivityDate ? monthEnd : lastActivityDate).AddTicks(TimeSpan.TicksPerDay - 1)
                    : null
            });
        }

        return new ListResponse<MonthlyHistoryResponse> { Data = result };
    }

    public async Task<PagedResponse<CategorySummary, CategoryReportMetadata>> GetCategoriesReportData(int userId, string currency, IDictionary<string, string> filters, CancellationToken ct = default)
    {
        DateTime start = FilterHelper.GetDateTimeFromFilter(filters, nameof(ReportMetadata.Start), new DateTime(2014, 01, 01));
        DateTime end = FilterHelper.GetDateTimeFromFilter(filters, nameof(ReportMetadata.End), new DateTime(2014, 01, 01));
        InternalTransferAccountingMode accountingMode = GetInternalTransferAccountingMode(userId);

        IEnumerable<ExchangeRateResponse> rates = (await _exchangeRateService.Get(userId, start, end, currency, ct)).Data;
        var rateMap = new Dictionary<(string, DateTime), ExchangeRateResponse>();
        foreach (var r in rates) rateMap.TryAdd((r.CurrencyTo, r.Date.Date), r);

        var accounts = _accountService.Get(userId, ActivityMode.ALL).Data.ToDictionary(a => a.Id);
        var allCategories = _categoryService.Get(userId, ActivityMode.ALL).Data.ToList();
        var categoriesById = allCategories.ToDictionary(category => category.Id);
        var categories = allCategories.Where(i => !i.IsSystem).ToList();
        IEnumerable<TransactionResponse> transactions = _transactionService.Get(userId, ActivityMode.ALL, filters).Data;

        var categoryValues = new Dictionary<int, decimal>();
        decimal totalIncome = 0;
        decimal totalOutcome = 0;
        decimal internalTransferReceived = 0;
        decimal internalTransferSent = 0;
        decimal internalTransferNetChange = 0;
        int internalTransferCount = 0;

        foreach (TransactionResponse transaction in transactions)
        {
            if (!accounts.TryGetValue(transaction.AccountId, out var account)
                || !categoriesById.TryGetValue(transaction.CategoryId, out CategoryResponse? category))
            {
                continue;
            }

            var transactionCurrency = account.Currency ?? transaction.AccountCurrency;
            decimal amount = transaction.Amount;
            if (!string.Equals(transactionCurrency, currency, StringComparison.InvariantCultureIgnoreCase)
                && rateMap.TryGetValue((transactionCurrency, transaction.Created.Date), out ExchangeRateResponse? rate)
                && rate.Rate != 0)
            {
                amount = transaction.Amount / rate.Rate;
            }

            if (IsInternalTransfer(category))
            {
                internalTransferCount++;
                internalTransferNetChange += amount;
                if (amount > 0)
                {
                    internalTransferReceived += amount;
                }
                else
                {
                    internalTransferSent += Math.Abs(amount);
                }
            }

            if (PersonalCashFlow.Includes(category.IsSystem, category.SystemCode, transaction.Amount, accountingMode))
            {
                if (amount > 0)
                {
                    totalIncome += amount;
                }
                else
                {
                    totalOutcome += Math.Abs(amount);
                }
            }

            if (!category.IsSystem)
            {
                categoryValues[transaction.CategoryId] = categoryValues.GetValueOrDefault(transaction.CategoryId) + amount;
            }
        }

        return new PagedResponse<CategorySummary, CategoryReportMetadata>
        {
            Metadata = new CategoryReportMetadata
            {
                Name = "reports.categoryReport",
                Currency = currency,
                Start = start,
                End = end,
                TotalIncome = totalIncome,
                TotalOutcome = totalOutcome,
                InternalTransferAccountingMode = accountingMode,
                InternalTransferCategoryId = allCategories.FirstOrDefault(IsInternalTransfer)?.Id,
                InternalTransfers = new InternalTransferSummary
                {
                    AmountReceived = internalTransferReceived,
                    AmountSent = internalTransferSent,
                    NetChange = internalTransferNetChange,
                    TransactionCount = internalTransferCount
                }
            },
            Data = categories
                .Select(CategoryMapper.ToSummary)
                .Select(i => i with { Value = categoryValues.GetValueOrDefault(i.Id) })
                .Where(i => i.Value != 0)
        };
    }

    public async Task<ListResponse<NetWorthHistoryPointResponse>> GetNetWorthHistory(int userId, int months, string currency = "", CancellationToken ct = default)
    {
        int monthCount = Math.Clamp(months, 1, 60);
        string baseCurrency = string.IsNullOrWhiteSpace(currency)
            ? GetUserBaseCurrency(userId)
            : currency;

        DateTime today = _clock.UtcNow.Date;
        DateTime currentMonth = new(today.Year, today.Month, 1);
        DateTime startMonth = currentMonth.AddMonths(-(monthCount - 1));
        DateTime startDate = startMonth.AddDays(-MaxNetWorthRateCarryForwardDays);
        DateTime endDate = today;

        var pointDates = Enumerable
            .Range(0, monthCount)
            .Select(offset =>
            {
                DateTime month = startMonth.AddMonths(offset);
                return month == currentMonth ? today : GetMonthEnd(month);
            })
            .ToList();

        var rates = (await _exchangeRateService.Get(userId, startDate, endDate, baseCurrency, ct)).Data;
        var accounts = _accountService.Get(userId, ActivityMode.ACTIVE).Data.ToDictionary(account => account.Id);
        var filters = new Dictionary<string, string>
        {
            { "end", endDate.AddDays(1).AddTicks(-1).ToString("yyyy-MM-dd HH:mm:ss.fffffff") }
        };
        var transactions = _transactionService.Get(userId, ActivityMode.ALL, filters).Data.ToList();
        var balancesByAccount = accounts.Keys.ToDictionary(accountId => accountId, _ => 0m);
        var orderedTransactions = transactions
            .Where(transaction => accounts.ContainsKey(transaction.AccountId))
            .OrderBy(transaction => transaction.Created)
            .ToList();

        int transactionIndex = 0;
        var points = new List<NetWorthHistoryPointResponse>();

        foreach (DateTime pointDate in pointDates)
        {
            DateTime inclusivePointDate = pointDate.AddDays(1).AddTicks(-1);
            while (transactionIndex < orderedTransactions.Count && orderedTransactions[transactionIndex].Created <= inclusivePointDate)
            {
                TransactionResponse transaction = orderedTransactions[transactionIndex];
                balancesByAccount[transaction.AccountId] += transaction.Amount;
                transactionIndex++;
            }

            decimal netWorth = 0;
            foreach ((int accountId, decimal balance) in balancesByAccount)
            {
                var account = accounts[accountId];
                if (string.IsNullOrWhiteSpace(account.Currency))
                {
                    throw new DomainRuleException(
                        "incomplete-net-worth-data",
                        $"Account {account.Id} has no currency for the net-worth calculation.");
                }

                if (balance == 0)
                {
                    continue;
                }

                if (!TryConvertToBaseCurrency(balance, account.Currency, baseCurrency, pointDate, today, rates, out decimal convertedBalance))
                {
                    throw new DomainRuleException(
                        "incomplete-net-worth-data",
                        $"A valid {account.Currency} exchange rate is unavailable for {pointDate:yyyy-MM-dd}.");
                }

                netWorth += convertedBalance;
            }

            points.Add(new NetWorthHistoryPointResponse
            {
                Month = pointDate.ToString("yyyy-MM"),
                MonthEnd = pointDate,
                NetWorth = netWorth,
                Currency = baseCurrency
            });
        }

        return new ListResponse<NetWorthHistoryPointResponse> { Data = points };
    }

    public async Task<MonthlyFinancialReport> GetMonthlyFinancialReport(int userId, int? year = null, int? month = null, CancellationToken ct = default, IReadOnlyCollection<int>? accountIds = null, IReadOnlyCollection<int>? linkedUserIds = null)
    {
        DateTime currentDate = _clock.UtcNow.Date;
        int reportYear = year ?? currentDate.Year;
        int reportMonth = month ?? currentDate.Month;
        DateTime monthStart = new(reportYear, reportMonth, 1);
        if (monthStart > new DateTime(currentDate.Year, currentDate.Month, 1))
        {
            throw new ValidationFailedException("A monthly financial report cannot be generated for a future month.");
        }
        DateTime monthEnd = monthStart.AddMonths(1).AddTicks(-1);
        string currency = GetUserBaseCurrency(userId);

        var activeAccounts = _accountService.Get(userId, ActivityMode.ACTIVE).Data.ToDictionary(account => account.Id);
        var selectedMasterAccounts = activeAccounts;
        if (accountIds is not null)
        {
            int[] requestedAccountIds = accountIds.Distinct().ToArray();
            if (requestedAccountIds.Length == 0 || requestedAccountIds.Any(accountId => !activeAccounts.ContainsKey(accountId)))
            {
                throw new ValidationFailedException("One or more selected accounts are unavailable.");
            }

            selectedMasterAccounts = requestedAccountIds.ToDictionary(accountId => accountId, accountId => activeAccounts[accountId]);
        }

        int[] requestedLinkedUserIds = linkedUserIds?.Distinct().ToArray() ?? [];
        if (requestedLinkedUserIds.Length > 0)
        {
            int[] activeLinkedUserIds = DbInEx.UserAccountLinkRepository
                .Get(true)
                .Where(link => link.MasterUserId == userId
                    && link.Status == UserAccountLinkStatus.Active
                    && requestedLinkedUserIds.Contains(link.LinkedUserId))
                .Select(link => link.LinkedUserId)
                .ToArray();

            if (activeLinkedUserIds.Length != requestedLinkedUserIds.Length)
            {
                throw new ValidationFailedException("One or more selected linked users are unavailable.");
            }
        }
        InternalTransferAccountingMode accountingMode = requestedLinkedUserIds.Length == 0
            ? GetInternalTransferAccountingMode(userId)
            : InternalTransferAccountingMode.Separate;

        var filters = new Dictionary<string, string>
        {
            ["end"] = monthEnd.ToString("yyyy-MM-dd HH:mm:ss.fffffff")
        };

        var participants = new[] { userId }.Concat(requestedLinkedUserIds).ToArray();
        var accounts = new Dictionary<int, AccountResponse>();
        var categoriesByUser = new Dictionary<int, IReadOnlyDictionary<int, CategoryResponse>>();
        var transactions = new List<(int UserId, TransactionResponse Transaction)>();
        var rates = new List<ExchangeRateResponse>();

        foreach (int participantId in participants)
        {
            var participantAccounts = participantId == userId
                ? selectedMasterAccounts
                : _accountService.Get(participantId, ActivityMode.ACTIVE).Data.ToDictionary(account => account.Id);
            foreach ((int accountId, AccountResponse account) in participantAccounts)
            {
                accounts.Add(accountId, account);
            }

            var participantCategories = _categoryService.Get(participantId, ActivityMode.ALL).Data.ToDictionary(category => category.Id);
            categoriesByUser.Add(participantId, participantCategories);

            transactions.AddRange(_transactionService
                .Get(participantId, ActivityMode.ALL, filters)
                .Data
                .Where(transaction => participantAccounts.ContainsKey(transaction.AccountId))
                .Select(transaction => (participantId, transaction)));
            rates.AddRange((await _exchangeRateService.Get(participantId, monthStart.AddDays(-1), monthEnd, currency, ct)).Data);
        }

        var rateMap = new Dictionary<(string, DateTime), ExchangeRateResponse>(StringTupleDateComparer.Instance);
        foreach (ExchangeRateResponse rate in rates)
        {
            rateMap.TryAdd((rate.CurrencyTo, rate.Date.Date), rate);
        }

        decimal ConvertAmount(decimal amount, int accountId, DateTime date)
        {
            if (amount == 0)
            {
                return 0;
            }

            string accountCurrency = accounts[accountId].Currency;
            if (string.Equals(accountCurrency, currency, StringComparison.InvariantCultureIgnoreCase))
            {
                return amount;
            }

            if (!rateMap.TryGetValue((accountCurrency, date.Date), out ExchangeRateResponse? rate) || rate.Rate == 0)
            {
                throw new ValidationFailedException($"A {accountCurrency} exchange rate is unavailable for {date:yyyy-MM-dd}.");
            }

            return amount / rate.Rate;
        }

        var reportTransactions = new List<MonthlyReportTransaction>();
        decimal internalTransferReceived = 0;
        decimal internalTransferSent = 0;
        int internalTransferCount = 0;
        foreach (var (participantId, transaction) in transactions)
        {
            if (transaction.Created < monthStart || transaction.Created > monthEnd
                || !categoriesByUser[participantId].TryGetValue(transaction.CategoryId, out CategoryResponse? category))
            {
                continue;
            }

            bool isInternalTransfer = IsInternalTransfer(category);
            bool includeInCashFlow = PersonalCashFlow.Includes(category.IsSystem, category.SystemCode, transaction.Amount, accountingMode);
            if (!isInternalTransfer && !includeInCashFlow)
            {
                continue;
            }

            decimal amount = ConvertAmount(transaction.Amount, transaction.AccountId, transaction.Created);
            if (isInternalTransfer)
            {
                internalTransferCount++;
                internalTransferReceived += Math.Max(0, amount);
                internalTransferSent += Math.Max(0, -amount);
            }

            if (includeInCashFlow)
            {
                reportTransactions.Add(new MonthlyReportTransaction(
                    transaction.Id,
                    participantId,
                    transaction.CategoryId,
                    transaction.Created,
                    BuildCategoryPath(category, categoriesByUser[participantId]),
                    transaction.Comment,
                    amount,
                    isInternalTransfer));
            }
        }

        decimal totalIncome = reportTransactions.Where(transaction => transaction.Amount > 0).Sum(transaction => transaction.Amount);
        decimal totalExpenses = Math.Abs(reportTransactions.Where(transaction => transaction.Amount < 0).Sum(transaction => transaction.Amount));

        var incomeCategories = BuildCategorySummaries(reportTransactions, transaction => transaction.Amount > 0);
        var expenseCategories = BuildCategorySummaries(reportTransactions, transaction => transaction.Amount < 0);

        var openingBalances = accounts.Keys.ToDictionary(accountId => accountId, _ => 0m);
        var closingBalances = accounts.Keys.ToDictionary(accountId => accountId, _ => 0m);
        foreach ((_, TransactionResponse transaction) in transactions)
        {
            if (transaction.Created < monthStart)
            {
                openingBalances[transaction.AccountId] += transaction.Amount;
            }

            closingBalances[transaction.AccountId] += transaction.Amount;
        }

        decimal openingBalance = openingBalances.Sum(balance => ConvertAmount(balance.Value, balance.Key, monthStart.AddDays(-1)));
        DateTime closingBalanceDate = monthEnd.Date > currentDate ? currentDate : monthEnd.Date;
        decimal closingBalance = closingBalances.Sum(balance => ConvertAmount(balance.Value, balance.Key, closingBalanceDate));

        return new MonthlyFinancialReport
        {
            Year = reportYear,
            Month = reportMonth,
            Currency = currency,
            TotalIncome = totalIncome,
            TotalExpenses = totalExpenses,
            OpeningBalance = openingBalance,
            ClosingBalance = closingBalance,
            IncomeCategories = incomeCategories,
            ExpenseCategories = expenseCategories,
            InternalTransferAccountingMode = accountingMode,
            InternalTransfers = new InternalTransferSummary
            {
                AmountReceived = internalTransferReceived,
                AmountSent = internalTransferSent,
                NetChange = internalTransferReceived - internalTransferSent,
                TransactionCount = internalTransferCount
            },
            LargestExpenses = reportTransactions
                .Where(transaction => transaction.Amount < 0)
                .OrderBy(transaction => transaction.Amount)
                .ThenBy(transaction => transaction.Date)
                .ThenBy(transaction => transaction.Id)
                .Take(10)
                .Select(transaction => new inex.Services.Models.Records.Report.MonthlyReportExpense(
                    transaction.Date,
                    transaction.Category,
                    transaction.Description,
                    transaction.Amount))
                .ToList()
        };
    }

    public async Task<byte[]> GetMonthlyFinancialReportPdf(int userId, int? year = null, int? month = null, CancellationToken ct = default, IReadOnlyCollection<int>? accountIds = null, IReadOnlyCollection<int>? linkedUserIds = null)
    {
        MonthlyFinancialReport report = await GetMonthlyFinancialReport(userId, year, month, ct, accountIds, linkedUserIds);
        return new MonthlyFinancialReportDocument(report).GeneratePdf();
    }

    #endregion Public Interface

    #region Private Methods

    private string GetUserBaseCurrency(int userId)
    {
        return DbInEx.UserRepository
            .Get(true, null, i => i.Currency)
            .First(i => i.Id == userId)
            .Currency
            .Key;
    }

    private InternalTransferAccountingMode GetInternalTransferAccountingMode(int userId) => DbInEx.UserRepository
        .Get(true)
        .Where(user => user.Id == userId)
        .Select(user => user.InternalTransferAccountingMode)
        .Single();

    private static DateTime GetMonthEnd(DateTime month)
    {
        return new DateTime(month.Year, month.Month, 1).AddMonths(1).AddDays(-1);
    }

    private static IReadOnlyList<MonthlyReportCategory> BuildCategorySummaries(
        IEnumerable<MonthlyReportTransaction> transactions,
        Func<MonthlyReportTransaction, bool> includeTransaction)
    {
        const decimal otherCategoryThreshold = 10m;
        var categoryTotals = transactions
            .Where(includeTransaction)
            .GroupBy(transaction => (transaction.UserId, transaction.CategoryId, transaction.IsInternalTransfer))
            .Select(group => (
                Category: new MonthlyReportCategory(group.First().Category, Math.Abs(group.Sum(transaction => transaction.Amount))),
                group.Key.IsInternalTransfer))
            .ToList();

        decimal otherTotal = categoryTotals
            .Where(item => item.Category.Amount < otherCategoryThreshold && !item.IsInternalTransfer)
            .Sum(item => item.Category.Amount);
        var summaries = categoryTotals
            .Where(item => item.Category.Amount >= otherCategoryThreshold || item.IsInternalTransfer)
            .Select(item => item.Category)
            .OrderByDescending(category => category.Amount)
            .ThenBy(category => category.Name, StringComparer.InvariantCulture)
            .ToList();
        if (otherTotal > 0)
        {
            string otherCategoryName = summaries.Any(category => category.Name == "Other")
                ? "Other (small categories)"
                : "Other";
            summaries.Add(new MonthlyReportCategory(otherCategoryName, otherTotal));
        }

        return summaries;
    }

    private static bool IsInternalTransfer(CategoryResponse category) =>
        PersonalCashFlow.IsInternalTransfer(category.IsSystem, category.SystemCode);

    private static string BuildCategoryPath(
        CategoryResponse category,
        IReadOnlyDictionary<int, CategoryResponse> categories)
    {
        var categoryNames = new Stack<string>();
        var visitedCategoryIds = new HashSet<int>();
        CategoryResponse? currentCategory = category;

        while (currentCategory is not null && visitedCategoryIds.Add(currentCategory.Id))
        {
            categoryNames.Push(currentCategory.Name);
            currentCategory = currentCategory.ParentId is int parentId && categories.TryGetValue(parentId, out CategoryResponse? parentCategory)
                ? parentCategory
                : null;
        }

        return string.Join(" / ", categoryNames);
    }

    private static bool TryConvertToBaseCurrency(
        decimal amount,
        string accountCurrency,
        string baseCurrency,
        DateTime date,
        DateTime today,
        IEnumerable<ExchangeRateResponse> rates,
        out decimal convertedAmount)
    {
        convertedAmount = amount;

        if (string.Equals(accountCurrency, baseCurrency, StringComparison.InvariantCultureIgnoreCase))
        {
            return true;
        }

        ExchangeRateResponse? rate = rates
            .Where(candidate =>
                string.Equals(candidate.CurrencyTo, accountCurrency, StringComparison.InvariantCultureIgnoreCase)
                && string.Equals(candidate.CurrencyFrom, baseCurrency, StringComparison.InvariantCultureIgnoreCase)
                && candidate.Rate > 0
                && candidate.Date.Date <= date.Date
                && candidate.Date.Date >= date.Date.AddDays(-MaxNetWorthRateCarryForwardDays)
                && (!candidate.IsTemporary || (
                    candidate.Date.Date == today
                    && rates.Any(source =>
                        !source.IsTemporary
                        && string.Equals(source.CurrencyTo, candidate.CurrencyTo, StringComparison.InvariantCultureIgnoreCase)
                        && string.Equals(source.CurrencyFrom, candidate.CurrencyFrom, StringComparison.InvariantCultureIgnoreCase)
                        && source.Rate == candidate.Rate
                        && source.Date.Date < candidate.Date.Date
                        && source.Date.Date >= candidate.Date.Date.AddDays(-MaxNetWorthRateCarryForwardDays)))))
            .OrderByDescending(candidate => candidate.Date.Date)
            .ThenBy(candidate => candidate.IsTemporary)
            .ThenByDescending(candidate => candidate.Id)
            .FirstOrDefault();

        if (rate is null)
        {
            convertedAmount = 0;
            return false;
        }

        convertedAmount = amount / rate.Rate;
        return true;
    }

    #endregion Private Methods

    #region Private Fields

    private IAccountService _accountService;
    private ICategoryService _categoryService;
    private ITransactionService _transactionService;
    private IExchangeRateService _exchangeRateService;
    private IClock _clock;

    private record MonthlyReportTransaction(
        int Id, int UserId, int CategoryId, DateTime Date, string Category, string? Description, decimal Amount, bool IsInternalTransfer);

    private sealed class StringTupleDateComparer : IEqualityComparer<(string, DateTime)>
    {
        public static readonly StringTupleDateComparer Instance = new();

        public bool Equals((string, DateTime) x, (string, DateTime) y) =>
            string.Equals(x.Item1, y.Item1, StringComparison.InvariantCultureIgnoreCase) && x.Item2 == y.Item2;

        public int GetHashCode((string, DateTime) item) =>
            HashCode.Combine(StringComparer.InvariantCultureIgnoreCase.GetHashCode(item.Item1), item.Item2);
    }

    #endregion Private Fields
}
