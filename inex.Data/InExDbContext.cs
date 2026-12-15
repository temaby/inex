using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using inex.Data.Configurations;
using inex.Data.Models;

namespace inex.Data;

public class InExDbContext : IdentityDbContext<AppUser, AppRole, int>
{
    public InExDbContext(DbContextOptions<InExDbContext> options) : base(options)
    {
    }

    public static readonly ILoggerFactory InExLoggerFactory = LoggerFactory.Create(builder => { builder.AddConsole(); });

    public DbSet<Account> Accounts { get; set; } = null!;
    public DbSet<Category> Categories { get; set; } = null!;
    public DbSet<FamilyReportCategory> FamilyReportCategories { get; set; } = null!;
    public DbSet<FamilyReportCategoryMapping> FamilyReportCategoryMappings { get; set; } = null!;
    public DbSet<Budget> Budgets { get; set; } = null!;
    public DbSet<BudgetCategory> BudgetCategories { get; set; } = null!;
    public DbSet<Currency> Currencies { get; set; } = null!;
    public DbSet<ExchangeRate> ExchangeRates { get; set; } = null!;
    public DbSet<RefreshToken> RefreshTokens { get; set; } = null!;
    public DbSet<Tag> Tags { get; set; } = null!;
    public DbSet<Transaction> Transactions { get; set; } = null!;
    public DbSet<TransactionTagMap> TransactionTagDetails { get; set; } = null!;
    public DbSet<UserAccountLink> UserAccountLinks { get; set; } = null!;

    public DbSet<InternalTransferRequest> InternalTransferRequests { get; set; } = null!;

    protected override void OnModelCreating(ModelBuilder builder)
    {
        base.OnModelCreating(builder); // обязательно — регистрирует Identity таблицы

        builder.ApplyConfiguration(new AccountConfiguration());
        builder.ApplyConfiguration(new CategoryConfiguration());
        builder.ApplyConfiguration(new FamilyReportCategoryConfiguration());
        builder.ApplyConfiguration(new FamilyReportCategoryMappingConfiguration());
        builder.ApplyConfiguration(new BudgetConfiguration());
        builder.ApplyConfiguration(new BudgetCategoryConfiguration());
        builder.ApplyConfiguration(new CurrencyConfiguration());
        builder.ApplyConfiguration(new ExchangeRateConfiguration());
        builder.ApplyConfiguration(new RefreshTokenConfiguration());
        builder.ApplyConfiguration(new TagConfiguration());
        builder.ApplyConfiguration(new TransactionConfiguration());
        builder.ApplyConfiguration(new TransactionTagMapConfiguration());
        builder.ApplyConfiguration(new UserConfiguration());
        builder.ApplyConfiguration(new UserAccountLinkConfiguration());
        builder.ApplyConfiguration(new InternalTransferRequestConfiguration());
    }
}
