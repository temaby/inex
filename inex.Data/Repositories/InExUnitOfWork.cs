using Microsoft.EntityFrameworkCore;
using inex.Data.Models;
using inex.Data.Repositories.Base;

namespace inex.Data.Repositories;

public sealed partial class InExUnitOfWork : UnitOfWork, IInExUnitOfWork
{
    #region Constructors

    public InExUnitOfWork(InExDbContext db)
    {
        _db = db;
    }

    #endregion Constructors

    #region Public Interface

    #region Properties

    public IEditableRepository<InternalTransferRequest> InternalTransferRequestRepository =>
        _requests ??= new EditableRepository<InternalTransferRequest>((InExDbContext)_db);
    private IEditableRepository<InternalTransferRequest>? _requests;

    // Serializable read locks protect original link/account terms and pending guards
    // against concurrent decisions, revocation, and account deletion.
    public async Task<IAtomicScope> BeginAtomicAsync(CancellationToken ct) =>
        new AtomicScope(_db.Database.IsRelational()
            ? await _db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable, ct)
            : null);

    private sealed class AtomicScope(Microsoft.EntityFrameworkCore.Storage.IDbContextTransaction? transaction) : IAtomicScope
    {
        public Task CommitAsync(CancellationToken ct) => transaction?.CommitAsync(ct) ?? Task.CompletedTask;
        public ValueTask DisposeAsync() => transaction?.DisposeAsync() ?? ValueTask.CompletedTask;
    }

    public IRepository<Currency> CurrencyRepository => _currencyRepository ?? (_currencyRepository = new Repository<Currency>((InExDbContext)_db));
    public IRepository<AppUser> UserRepository => _userRepository ?? (_userRepository = new Repository<AppUser>((InExDbContext)_db));
    public IRepository<UserAccountLink> UserAccountLinkRepository => _userAccountLinkRepository ?? (_userAccountLinkRepository = new Repository<UserAccountLink>((InExDbContext)_db));
    public IEditableRepository<Category> CategoryRepository => _categoryRepository ?? (_categoryRepository = new EditableRepository<Category>((InExDbContext)_db));
    public IEditableRepository<FamilyReportCategory> FamilyReportCategoryRepository =>
        _familyReportCategoryRepository ??= new EditableRepository<FamilyReportCategory>((InExDbContext)_db);
    public IEditableRepository<FamilyReportCategoryMapping> FamilyReportCategoryMappingRepository =>
        _familyReportCategoryMappingRepository ??= new EditableRepository<FamilyReportCategoryMapping>((InExDbContext)_db);
    public IEditableRepository<Budget> BudgetRepository => _budgetRepository ?? (_budgetRepository = new BudgetRepository((InExDbContext)_db));
    public IEditableRepository<Account> AccountRepository => _accountRepository ?? (_accountRepository = new EditableRepository<Account>((InExDbContext)_db));
    public IEditableRepository<Tag> TagRepository => _tagRepository ?? (_tagRepository = new EditableRepository<Tag>((InExDbContext)_db));
    public IEditableRepository<Transaction> TransactionRepository => _transactionRepository ?? (_transactionRepository = new TransactionRepository((InExDbContext)_db));
    public IEditableRepository<ExchangeRate> ExchangeRateRepository => _exchangeRateRepository ?? (_exchangeRateRepository = new EditableRepository<ExchangeRate>((InExDbContext)_db));
    public IEditableRepository<BudgetCategory> BudgetCategoryRepository => _budgetCategoryRepository ?? (_budgetCategoryRepository = new EditableRepository<BudgetCategory>((InExDbContext)_db));

    #endregion Properties

    public override void Dispose(bool disposing)
    {
    }

    #endregion Public Interface

    #region Private Fields

    private IRepository<Currency>? _currencyRepository;
    private IRepository<AppUser>? _userRepository;
    private IRepository<UserAccountLink>? _userAccountLinkRepository;
    private IEditableRepository<Category>? _categoryRepository;
    private IEditableRepository<FamilyReportCategory>? _familyReportCategoryRepository;
    private IEditableRepository<FamilyReportCategoryMapping>? _familyReportCategoryMappingRepository;
    private IEditableRepository<Budget>? _budgetRepository;
    private IEditableRepository<Account>? _accountRepository;
    private IEditableRepository<Tag>? _tagRepository;
    private IEditableRepository<Transaction>? _transactionRepository;
    private IEditableRepository<ExchangeRate>? _exchangeRateRepository;
    private IEditableRepository<BudgetCategory>? _budgetCategoryRepository;

    #endregion Private Fields
}
