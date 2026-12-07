using inex.Data.Models;
using inex.Services.Models.Records.Data;

namespace inex.Services.Models.Records.Report;

public record CategoryReportMetadata : ReportMetadata
{
    public InternalTransferAccountingMode InternalTransferAccountingMode { get; init; }
    public int? InternalTransferCategoryId { get; init; }
    public InternalTransferSummary InternalTransfers { get; init; } = new();
}
