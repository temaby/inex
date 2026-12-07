using System.Collections.Generic;
using inex.Data.Models;

namespace inex.Services.Models.Records.Transaction;

public record TransactionTypeCounts
{
    public int Correction { get; init; }
    public int All { get; init; }
    public int Income { get; init; }
    public int Expense { get; init; }
    public int Transfer { get; init; }
    public int InternalTransfer { get; init; }
}

public record TransactionCurrencySummary
{
    public string Currency { get; init; } = string.Empty;
    public decimal Income { get; init; }
    public decimal Expense { get; init; }
    public decimal Net { get; init; }
}

public record TransactionSummaryPeriod
{
    public DateTime StartDate { get; init; }
    public DateTime EndDate { get; init; }
}

public record TransactionCashFlowBucket
{
    public DateTime Date { get; init; }
    public string Currency { get; init; } = string.Empty;
    public decimal Income { get; init; }
    public decimal Expense { get; init; }
    public int RecordCount { get; init; }
}

public record TransactionInternalTransferBucket
{
    public DateTime Date { get; init; }
    public string Currency { get; init; } = string.Empty;
    public decimal AmountReceived { get; init; }
    public decimal AmountSent { get; init; }
    public int RecordCount { get; init; }
    public int ReceivedCount { get; init; }
    public int SentCount { get; init; }
}

public record TransactionAnalyticalTypeCounts(int Income, int Expense);

public record TransactionCategoryCashFlowBucket : TransactionCashFlowBucket
{
    public int CategoryId { get; init; }
}

public record TransactionSummaryScope
{
    public int TotalCount { get; init; }
    public TransactionTypeCounts TypeCounts { get; init; } = new();
    public TransactionSummaryPeriod? Period { get; init; }
    public IEnumerable<TransactionCashFlowBucket> CashFlowBuckets { get; init; } = new List<TransactionCashFlowBucket>();
    public IEnumerable<TransactionCashFlowBucket>? AnalyticalCashFlowBuckets { get; init; }
    public TransactionAnalyticalTypeCounts? AnalyticalTypeCounts { get; init; }
    public IEnumerable<TransactionCategoryCashFlowBucket>? CategoryCashFlowBuckets { get; init; }
    public IEnumerable<TransactionInternalTransferBucket> InternalTransferBuckets { get; init; } = new List<TransactionInternalTransferBucket>();
}

public record TransactionSummaryResponse
{
    public InternalTransferAccountingMode InternalTransferAccountingMode { get; init; }
    public int TotalCount { get; init; }
    public TransactionTypeCounts TypeCounts { get; init; } = new();
    public TransactionTypeCounts ViewTypeCounts { get; init; } = new();
    public IEnumerable<TransactionCurrencySummary> CurrencySummaries { get; init; } = new List<TransactionCurrencySummary>();
    public string BaseCurrency { get; init; } = string.Empty;
    public TransactionSummaryScope CurrentScope { get; init; } = new();
    public TransactionSummaryScope? PreviousScope { get; init; }
}
