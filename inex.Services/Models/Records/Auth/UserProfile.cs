using inex.Data.Models;

namespace inex.Services.Models.Records.Auth;

public record UserProfile(int Id, string Username, string Email, int CurrencyId, string? LanguageCode,
    InternalTransferAccountingMode InternalTransferAccountingMode);
