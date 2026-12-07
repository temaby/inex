using Microsoft.AspNetCore.Identity;

namespace inex.Data.Models;

public class AppUser : IdentityUser<int>
{
    /// <summary>EUR is currency id=1; user can update via profile.</summary>
    public const int DefaultCurrencyId = 1;

    public int CurrencyId { get; set; }

    /// <summary>BCP-47 language tag stored by the user, e.g. "en" or "ru". Null means browser default.</summary>
    public string? LanguageCode { get; set; }

    public InternalTransferAccountingMode InternalTransferAccountingMode { get; set; }

    public Currency Currency { get; set; } = null!;
    public ICollection<Account> Accounts { get; } = new List<Account>();
    public ICollection<Category> Categories { get; } = new List<Category>();
    public ICollection<Budget> Budgets { get; } = new List<Budget>();
    public ICollection<Tag> Tags { get; } = new List<Tag>();
    public ICollection<Transaction> Transactions { get; } = new List<Transaction>();
    public ICollection<RefreshToken> RefreshTokens { get; } = new List<RefreshToken>();
    public ICollection<UserAccountLink> MasterAccountLinks { get; } = new List<UserAccountLink>();
    public ICollection<UserAccountLink> LinkedAccountLinks { get; } = new List<UserAccountLink>();
}
