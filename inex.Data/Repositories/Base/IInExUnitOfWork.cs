using inex.Data.Models;

namespace inex.Data.Repositories.Base;

public interface IInExUnitOfWork : IUnitOfWork
{
    IEditableRepository<InternalTransferRequest> InternalTransferRequestRepository { get; }
    Task<IAtomicScope> BeginAtomicAsync(CancellationToken ct);
    IRepository<Currency> CurrencyRepository { get; }
    IRepository<AppUser> UserRepository { get; }
    IRepository<UserAccountLink> UserAccountLinkRepository { get; }
    IEditableRepository<Category> CategoryRepository { get; }
    IEditableRepository<FamilyReportCategory> FamilyReportCategoryRepository { get; }
    IEditableRepository<FamilyReportCategoryMapping> FamilyReportCategoryMappingRepository { get; }
    IEditableRepository<Budget> BudgetRepository { get; }
    IEditableRepository<Account> AccountRepository { get; }
    IEditableRepository<Tag> TagRepository { get; }
    IEditableRepository<Transaction> TransactionRepository { get; }
    IEditableRepository<ExchangeRate> ExchangeRateRepository { get; }
    IEditableRepository<BudgetCategory> BudgetCategoryRepository { get; }
}
