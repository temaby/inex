using inex.Data.Models;

namespace inex.Services.Models.Records.Auth;

public record UpdateProfileRequest
{
    public string Username { get; init; } = string.Empty;
    public int CurrencyId { get; init; }
    public string? LanguageCode { get; init; }
    public InternalTransferAccountingMode? InternalTransferAccountingMode { get; init; }
}
