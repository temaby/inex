using inex.Data.Models;

namespace inex.Services.Models.Records.Report;

public record MonthlyHistoryResponse
{
    public int Month { get; init; }
    public string MonthName { get; init; } = null!;
    public decimal Income { get; init; }
    public decimal Expense { get; init; }
    public InternalTransferAccountingMode InternalTransferAccountingMode { get; init; }
    public DateTime? PeriodEnd { get; init; }
    public decimal Savings => Income + Expense;
}
