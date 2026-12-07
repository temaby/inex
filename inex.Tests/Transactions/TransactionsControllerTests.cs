using System.Net.Http.Json;
using inex.Data;
using inex.Data.Models;
using inex.Services.Models.Records.Transaction;
using inex.Services.Services;
using inex.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace inex.Tests.Transactions;

[Collection(Infrastructure.IntegrationTestCollection.Name)]
public class TransactionsControllerTests : IClassFixture<InExWebApplicationFactory>
{
    [Theory]
    [InlineData("increase", 12.34)]
    [InlineData("decrease", -12.34)]
    public async Task Correction_CreateEditDelete_PreservesOwnershipAndFinancialClassification(string direction, decimal expected)
    {
        var owner = await CreateAuthenticatedClientAsync();
        var other = await CreateAuthenticatedClientAsync();
        int accountId = await CreateAccountAsync(owner, "correction-account");
        var create = await owner.PostAsJsonAsync("/api/transactions/correction", new
        {
            accountId, created = "2026-10-22", amount = 12.34m, direction, comment = "Cash recount #audit @receipt"
        });
        create.EnsureSuccessStatusCode();
        int id = (await create.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();
        var transaction = await owner.GetFromJsonAsync<TransactionResponse>($"/api/transactions/{id}");
        Assert.NotNull(transaction);
        Assert.Equal(expected, transaction.Amount);
        var balance = await owner.GetFromJsonAsync<JsonElement>($"/api/accounts/details?ids={accountId}");
        Assert.Equal(expected, Assert.Single(balance.GetProperty("data").EnumerateArray()).GetProperty("value").GetDecimal());
        Assert.Contains("audit", transaction.Tags);
        var categories = await owner.GetFromJsonAsync<JsonElement>("/api/categories?mode=ALL");
        int categoryId = categories.GetProperty("data").EnumerateArray()
            .Single(item => item.TryGetProperty("systemCode", out var code) && code.GetString() == "correction").GetProperty("id").GetInt32();
        Assert.Equal(categoryId, transaction.CategoryId);
        var summary = await owner.GetFromJsonAsync<TransactionSummaryResponse>("/api/transactions/summary?type=correction");
        Assert.NotNull(summary);
        Assert.Equal(1, summary.TotalCount);
        Assert.Equal(1, summary.TypeCounts.Correction);
        Assert.Equal(0, summary.TypeCounts.Transfer);
        Assert.Equal(0, summary.TypeCounts.Income);
        Assert.Equal(0, summary.TypeCounts.Expense);
        Assert.Empty(summary.CurrentScope.CashFlowBuckets);
        Assert.All(summary.CurrencySummaries, item => Assert.Equal(0, item.Net));
        foreach (string type in new[] { "transfer", "income", "expense", "internalTransfer" })
        {
            var filtered = await owner.GetFromJsonAsync<JsonElement>($"/api/transactions?type={type}&pageSize=20&page=1");
            Assert.Empty(filtered.GetProperty("data").EnumerateArray());
        }
        await ProblemDetailsAssertions.AssertNotFoundProblemAsync(await other.GetAsync($"/api/transactions/{id}"));
        await ProblemDetailsAssertions.AssertNotFoundProblemAsync(await other.PutAsJsonAsync($"/api/transactions/{id}", new
        {
            id, accountId, categoryId, created = "2026-10-22", amount = 20m, comment = "attempted"
        }));
        await ProblemDetailsAssertions.AssertNotFoundProblemAsync(await other.DeleteAsync($"/api/transactions/{id}"));
        await ProblemDetailsAssertions.AssertNotFoundProblemAsync(await other.PostAsJsonAsync("/api/transactions/correction", new
        {
            accountId, created = "2026-10-22", amount = 1m, direction = "increase", comment = "attempted"
        }));
        int ordinaryCategoryId = await CreateCategoryAsync(owner, "ordinary-correction-test");
        var reassignment = await owner.PutAsJsonAsync($"/api/transactions/{id}", new
        {
            id, accountId, categoryId = ordinaryCategoryId, created = "2026-10-22", amount = 20m, comment = "attempted"
        });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, reassignment.StatusCode);
        foreach (decimal amount in new[] { 0m, decimal.MinValue, 0.001m, 10000000000m })
        {
            var invalid = await owner.PutAsJsonAsync($"/api/transactions/{id}", new
            {
                id, accountId, categoryId, created = "2026-10-22", amount, comment = "recount"
            });
            Assert.Equal(HttpStatusCode.UnprocessableEntity, invalid.StatusCode);
            Assert.Equal("application/problem+json", invalid.Content.Headers.ContentType?.MediaType);
        }
        var blank = await owner.PutAsJsonAsync($"/api/transactions/{id}", new
        {
            id, accountId, categoryId, created = "2026-10-22", amount = 20m, comment = "   "
        });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, blank.StatusCode);
        var edit = await owner.PutAsJsonAsync($"/api/transactions/{id}", new
        {
            id, accountId, categoryId, created = "2026-10-22", amount = -20m, comment = "Recount again #audit"
        });
        edit.EnsureSuccessStatusCode();
        var updated = await owner.GetFromJsonAsync<TransactionResponse>($"/api/transactions/{id}");
        Assert.Equal(-20m, updated?.Amount);
        balance = await owner.GetFromJsonAsync<JsonElement>($"/api/accounts/details?ids={accountId}");
        Assert.Equal(-20m, Assert.Single(balance.GetProperty("data").EnumerateArray()).GetProperty("value").GetDecimal());
        (await owner.DeleteAsync($"/api/transactions/{id}")).EnsureSuccessStatusCode();
        var empty = await owner.GetFromJsonAsync<TransactionSummaryResponse>("/api/transactions/summary?type=correction");
        Assert.Equal(0, empty?.TotalCount);
        balance = await owner.GetFromJsonAsync<JsonElement>($"/api/accounts/details?ids={accountId}");
        Assert.Equal(0m, Assert.Single(balance.GetProperty("data").EnumerateArray()).GetProperty("value").GetDecimal());
    }

    [Theory]
    [InlineData(0, "increase", "reason")]
    [InlineData(-1, "decrease", "reason")]
    [InlineData(1, "sideways", "reason")]
    [InlineData(1, "increase", "   ")]
    public async Task Correction_InvalidRequest_ReturnsValidationProblemWithoutPosting(decimal amount, string direction, string comment)
    {
        var client = await CreateAuthenticatedClientAsync();
        int accountId = await CreateAccountAsync(client, "invalid-correction-account");
        var response = await client.PostAsJsonAsync("/api/transactions/correction", new
        {
            accountId, created = "2026-10-22", amount, direction, comment
        });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(body.TryGetProperty("errors", out _));
        var summary = await client.GetFromJsonAsync<TransactionSummaryResponse>("/api/transactions/summary");
        Assert.Equal(0, summary?.TotalCount);
    }

    [Fact]
    public async Task Correction_AnonymousRequest_Returns401()
    {
        var response = await _factory.CreateClient().PostAsJsonAsync("/api/transactions/correction", new
        {
            accountId = 1, created = "2026-10-22", amount = 1, direction = "increase", comment = "test"
        });
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    private readonly InExWebApplicationFactory _factory;

    public TransactionsControllerTests(InExWebApplicationFactory factory)
    {
        _factory = factory;
    }

    [Fact]
    public async Task Single_OwnerTransaction_Returns200()
    {
        var client = await CreateAuthenticatedClientAsync();
        var ids = await CreateTransactionFixtureAsync(client, "owner-get");

        var response = await client.GetAsync($"/api/transactions/{ids.TransactionId}");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public async Task Single_OtherUsersTransaction_Returns404Problem()
    {
        var userA = await CreateAuthenticatedClientAsync();
        var userB = await CreateAuthenticatedClientAsync();
        var ids = await CreateTransactionFixtureAsync(userB, "other-get");

        var response = await userA.GetAsync($"/api/transactions/{ids.TransactionId}");

        await ProblemDetailsAssertions.AssertNotFoundProblemAsync(response);
    }

    [Fact]
    public async Task Update_OwnerTransaction_Returns200()
    {
        var client = await CreateAuthenticatedClientAsync();
        var ids = await CreateTransactionFixtureAsync(client, "owner-put");

        var response = await client.PutAsJsonAsync($"/api/transactions/{ids.TransactionId}", new
        {
            id         = ids.TransactionId,
            accountId  = ids.AccountId,
            categoryId = ids.CategoryId,
            created    = DateTime.UtcNow,
            amount     = 25m,
            comment    = "updated #tag",
        });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public async Task Create_DateOnlyCreated_RoundTripsWithoutCalendarDateConversion()
    {
        var client = await CreateAuthenticatedClientAsync();
        int accountId = await CreateAccountAsync(client, "date-only-account");
        int categoryId = await CreateCategoryAsync(client, "date-only-category");
        var localCalendarDate = new DateTime(2026, 3, 29);
        const string localCalendarDateInput = "2026-03-29";

        var createResponse = await client.PostAsJsonAsync("/api/transactions", new
        {
            accountId,
            categoryId,
            created = localCalendarDateInput,
            amount = 25m,
            comment = "date-only",
        });
        createResponse.EnsureSuccessStatusCode();

        var createBody = await createResponse.Content.ReadFromJsonAsync<JsonElement>();
        int transactionId = createBody.GetProperty("id").GetInt32();

        var getResponse = await client.GetAsync($"/api/transactions/{transactionId}");
        getResponse.EnsureSuccessStatusCode();

        var transaction = await getResponse.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(localCalendarDate, transaction.GetProperty("created").GetDateTime());
    }

    [Fact]
    public async Task Update_OtherUsersTransaction_Returns404Problem()
    {
        var userA = await CreateAuthenticatedClientAsync();
        var userB = await CreateAuthenticatedClientAsync();
        var ids = await CreateTransactionFixtureAsync(userB, "other-put");

        var response = await userA.PutAsJsonAsync($"/api/transactions/{ids.TransactionId}", new
        {
            id         = ids.TransactionId,
            accountId  = ids.AccountId,
            categoryId = ids.CategoryId,
            created    = DateTime.UtcNow,
            amount     = 25m,
            comment    = "attempted update",
        });

        await ProblemDetailsAssertions.AssertNotFoundProblemAsync(response);
    }

    [Fact]
    public async Task Create_WithOtherUsersAccount_Returns404Problem()
    {
        var userA = await CreateAuthenticatedClientAsync();
        var userB = await CreateAuthenticatedClientAsync();
        int accountId = await CreateAccountAsync(userB, "other-create-account");
        int categoryId = await CreateCategoryAsync(userA, "own-create-category");

        var response = await userA.PostAsJsonAsync("/api/transactions", new
        {
            accountId,
            categoryId,
            created = DateTime.UtcNow,
            amount  = 10m,
            comment = "attempted create",
        });

        await ProblemDetailsAssertions.AssertNotFoundProblemAsync(response);
    }

    [Fact]
    public async Task Create_WithOtherUsersCategory_Returns404Problem()
    {
        var userA = await CreateAuthenticatedClientAsync();
        var userB = await CreateAuthenticatedClientAsync();
        int accountId = await CreateAccountAsync(userA, "own-create-account");
        int categoryId = await CreateCategoryAsync(userB, "other-create-category");

        var response = await userA.PostAsJsonAsync("/api/transactions", new
        {
            accountId,
            categoryId,
            created = DateTime.UtcNow,
            amount  = 10m,
            comment = "attempted create",
        });

        await ProblemDetailsAssertions.AssertNotFoundProblemAsync(response);
    }

    [Fact]
    public async Task CreateTransfer_WithOtherUsersSourceAccount_Returns404Problem()
    {
        var userA = await CreateAuthenticatedClientAsync();
        var userB = await CreateAuthenticatedClientAsync();
        int otherSourceAccountId = await CreateAccountAsync(userB, "other-transfer-source-account");
        int ownDestinationAccountId = await CreateAccountAsync(userA, "own-transfer-destination-account");

        var response = await userA.PostAsJsonAsync("/api/transactions/transfer", new
        {
            accountFromId = otherSourceAccountId,
            accountToId   = ownDestinationAccountId,
            created       = DateTime.UtcNow,
            amountFrom    = 10m,
            amountTo      = 10m,
            comment       = "attempted transfer source",
        });

        await ProblemDetailsAssertions.AssertNotFoundProblemAsync(response);
    }

    [Fact]
    public async Task CreateTransfer_WithOtherUsersDestinationAccount_Returns404Problem()
    {
        var userA = await CreateAuthenticatedClientAsync();
        var userB = await CreateAuthenticatedClientAsync();
        int ownSourceAccountId = await CreateAccountAsync(userA, "own-transfer-source-account");
        int otherDestinationAccountId = await CreateAccountAsync(userB, "other-transfer-destination-account");

        var response = await userA.PostAsJsonAsync("/api/transactions/transfer", new
        {
            accountFromId = ownSourceAccountId,
            accountToId   = otherDestinationAccountId,
            created       = DateTime.UtcNow,
            amountFrom    = 10m,
            amountTo      = 10m,
            comment       = "attempted transfer destination",
        });

        await ProblemDetailsAssertions.AssertNotFoundProblemAsync(response);
    }

    [Fact]
    public async Task Summary_InternalTransferBucketsPreserveCashFlowAndAuthorizedAccountPeriodScope()
    {
        var master = await CreateAuthenticatedClientAsync();
        var linked = await CreateAuthenticatedClientAsync();
        var unrelated = await CreateAuthenticatedClientAsync();
        int masterId = await GetCurrentUserIdAsync(master);
        int linkedId = await GetCurrentUserIdAsync(linked);
        int linkedAccount = await CreateAccountAsync(linked, "transfer-summary-linked");
        int otherLinkedAccount = await CreateAccountAsync(linked, "transfer-summary-excluded");
        int foreignAccount = await CreateAccountAsync(unrelated, "transfer-summary-foreign");
        int ordinaryCategory = await CreateCategoryAsync(linked, "transfer-summary-ordinary");
        await AddUserAccountLinkAsync(masterId, linkedId, UserAccountLinkStatus.Active);

        foreach (var (client, account, amount, direction, date) in new[]
        {
            (linked, linkedAccount, 25m, "outgoing", new DateTime(2026, 10, 10)),
            (linked, linkedAccount, 25m, "incoming", new DateTime(2026, 10, 10)),
            (linked, linkedAccount, 77m, "incoming", new DateTime(2026, 9, 10)),
            (linked, otherLinkedAccount, 888m, "incoming", new DateTime(2026, 10, 10)),
            (unrelated, foreignAccount, 999m, "incoming", new DateTime(2026, 10, 10)),
        })
        {
            var created = await client.PostAsJsonAsync("/api/transactions/internal-transfer", new
            {
                accountId = account, created = date, amount, direction,
            });
            created.EnsureSuccessStatusCode();
        }
        await CreateTransactionWithAmountAndCommentAsync(linked, linkedAccount, ordinaryCategory, 100m,
            "salary", new DateTime(2026, 10, 10));
        await CreateTransactionWithAmountAndCommentAsync(linked, linkedAccount, ordinaryCategory, -30m,
            "food", new DateTime(2026, 10, 10));

        string filter = $"accountId={linkedAccount}&startDate=2026-10-01&endDate=2026-10-31T23:59:59";
        var own = await linked.GetFromJsonAsync<TransactionSummaryResponse>($"/api/transactions/summary?{filter}");
        var viewed = await master.GetFromJsonAsync<TransactionSummaryResponse>($"/api/transactions/summary?linkedUserId={linkedId}&{filter}");
        Assert.NotNull(own);
        Assert.NotNull(viewed);
        var bucket = Assert.Single(own.CurrentScope.InternalTransferBuckets);
        Assert.Equal(new DateTime(2026, 10, 10), bucket.Date);
        Assert.Equal("USD", bucket.Currency);
        Assert.Equal(25m, bucket.AmountSent);
        Assert.Equal(25m, bucket.AmountReceived);
        Assert.Equal(2, bucket.RecordCount);
        Assert.Equal(bucket, Assert.Single(viewed.CurrentScope.InternalTransferBuckets));
        var cashFlow = Assert.Single(viewed.CurrentScope.CashFlowBuckets);
        Assert.Equal(100m, cashFlow.Income);
        Assert.Equal(-30m, cashFlow.Expense);
        Assert.Equal(70m, Assert.Single(viewed.CurrencySummaries).Net);
        Assert.NotNull(viewed.PreviousScope);
        Assert.Equal(77m, Assert.Single(viewed.PreviousScope.InternalTransferBuckets).AmountReceived);

        var defaultMasterScope = await master.GetFromJsonAsync<TransactionSummaryResponse>("/api/transactions/summary");
        Assert.NotNull(defaultMasterScope);
        Assert.Empty(defaultMasterScope.CurrentScope.InternalTransferBuckets);
        await ProblemDetailsAssertions.AssertNotFoundProblemAsync(await unrelated.GetAsync(
            $"/api/transactions/summary?linkedUserId={linkedId}&{filter}"));
    }

    [Fact]
    public async Task CreateInternalTransfer_RecordsSignedUserOwnedTransactionAndExcludesCashFlowTotals()
    {
        var sender = await CreateAuthenticatedClientAsync();
        var recipient = await CreateAuthenticatedClientAsync();
        int senderAccountId = await CreateAccountAsync(sender, "internal-transfer-sender-account");
        int recipientAccountId = await CreateAccountAsync(recipient, "internal-transfer-recipient-account");

        var senderResponse = await sender.PostAsJsonAsync("/api/transactions/internal-transfer", new
        {
            accountId = senderAccountId,
            created = DateTime.UtcNow,
            amount = 25m,
            direction = "outgoing",
            comment = "sent to household",
        });
        var recipientResponse = await recipient.PostAsJsonAsync("/api/transactions/internal-transfer", new
        {
            accountId = recipientAccountId,
            created = DateTime.UtcNow,
            amount = 25m,
            direction = "incoming",
            comment = "received from household",
        });

        senderResponse.EnsureSuccessStatusCode();
        recipientResponse.EnsureSuccessStatusCode();

        var senderListResponse = await sender.GetAsync("/api/transactions?type=internalTransfer&pageSize=20&page=1");
        senderListResponse.EnsureSuccessStatusCode();
        var senderList = await senderListResponse.Content.ReadFromJsonAsync<JsonElement>();
        var senderTransaction = Assert.Single(senderList.GetProperty("data").EnumerateArray());
        Assert.Equal(senderAccountId, senderTransaction.GetProperty("accountId").GetInt32());
        Assert.Equal(-25m, senderTransaction.GetProperty("amount").GetDecimal());

        var senderSummaryResponse = await sender.GetAsync("/api/transactions/summary?type=internalTransfer");
        senderSummaryResponse.EnsureSuccessStatusCode();
        var senderSummary = await senderSummaryResponse.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(1, senderSummary.GetProperty("totalCount").GetInt32());
        Assert.Equal(1, senderSummary.GetProperty("typeCounts").GetProperty("internalTransfer").GetInt32());
        Assert.Equal(0, senderSummary.GetProperty("typeCounts").GetProperty("income").GetInt32());
        Assert.Equal(0, senderSummary.GetProperty("typeCounts").GetProperty("expense").GetInt32());
        Assert.Empty(senderSummary.GetProperty("currentScope").GetProperty("cashFlowBuckets").EnumerateArray());
        var senderCurrencySummary = Assert.Single(senderSummary.GetProperty("currencySummaries").EnumerateArray());
        Assert.Equal(0m, senderCurrencySummary.GetProperty("income").GetDecimal());
        Assert.Equal(0m, senderCurrencySummary.GetProperty("expense").GetDecimal());
        Assert.Equal(0m, senderCurrencySummary.GetProperty("net").GetDecimal());

        var recipientListResponse = await recipient.GetAsync("/api/transactions?type=internalTransfer&pageSize=20&page=1");
        recipientListResponse.EnsureSuccessStatusCode();
        var recipientList = await recipientListResponse.Content.ReadFromJsonAsync<JsonElement>();
        var recipientTransaction = Assert.Single(recipientList.GetProperty("data").EnumerateArray());
        Assert.Equal(recipientAccountId, recipientTransaction.GetProperty("accountId").GetInt32());
        Assert.Equal(25m, recipientTransaction.GetProperty("amount").GetDecimal());
    }

    [Fact]
    public async Task CreateInternalTransfer_WithOtherUsersAccount_Returns404Problem()
    {
        var userA = await CreateAuthenticatedClientAsync();
        var userB = await CreateAuthenticatedClientAsync();
        int otherAccountId = await CreateAccountAsync(userB, "other-internal-transfer-account");

        var response = await userA.PostAsJsonAsync("/api/transactions/internal-transfer", new
        {
            accountId = otherAccountId,
            created = DateTime.UtcNow,
            amount = 25m,
            direction = "outgoing",
        });

        await ProblemDetailsAssertions.AssertNotFoundProblemAsync(response);
    }

    [Fact]
    public async Task Create_WithInternalTransferCategory_Returns422()
    {
        var client = await CreateAuthenticatedClientAsync();
        int accountId = await CreateAccountAsync(client, "protected-system-category-account");
        int internalTransferCategoryId = await GetInternalTransferCategoryIdAsync(client);

        var response = await client.PostAsJsonAsync("/api/transactions", new
        {
            accountId,
            categoryId = internalTransferCategoryId,
            created = DateTime.UtcNow,
            amount = -25m,
            comment = "attempted hidden transaction",
        });

        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("system-category-transaction-create", body.GetProperty("rule").GetString());
    }

    [Fact]
    public async Task Update_WithOtherUsersAccount_Returns404Problem()
    {
        var userA = await CreateAuthenticatedClientAsync();
        var userB = await CreateAuthenticatedClientAsync();
        var ids = await CreateTransactionFixtureAsync(userA, "own-update-account");
        int otherAccountId = await CreateAccountAsync(userB, "other-update-account");

        var response = await userA.PutAsJsonAsync($"/api/transactions/{ids.TransactionId}", new
        {
            id         = ids.TransactionId,
            accountId  = otherAccountId,
            categoryId = ids.CategoryId,
            created    = DateTime.UtcNow,
            amount     = 25m,
            comment    = "attempted update",
        });

        await ProblemDetailsAssertions.AssertNotFoundProblemAsync(response);
    }

    [Fact]
    public async Task Update_WithOtherUsersCategory_Returns404Problem()
    {
        var userA = await CreateAuthenticatedClientAsync();
        var userB = await CreateAuthenticatedClientAsync();
        var ids = await CreateTransactionFixtureAsync(userA, "own-update-category");
        int otherCategoryId = await CreateCategoryAsync(userB, "other-update-category");

        var response = await userA.PutAsJsonAsync($"/api/transactions/{ids.TransactionId}", new
        {
            id         = ids.TransactionId,
            accountId  = ids.AccountId,
            categoryId = otherCategoryId,
            created    = DateTime.UtcNow,
            amount     = 25m,
            comment    = "attempted update",
        });

        await ProblemDetailsAssertions.AssertNotFoundProblemAsync(response);
    }

    [Fact]
    public async Task Delete_OwnerTransaction_Returns200()
    {
        var client = await CreateAuthenticatedClientAsync();
        var ids = await CreateTransactionFixtureAsync(client, "owner-delete");

        var response = await client.DeleteAsync($"/api/transactions/{ids.TransactionId}");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public async Task Delete_OtherUsersTransaction_Returns404Problem()
    {
        var userA = await CreateAuthenticatedClientAsync();
        var userB = await CreateAuthenticatedClientAsync();
        var ids = await CreateTransactionFixtureAsync(userB, "other-delete");

        var response = await userA.DeleteAsync($"/api/transactions/{ids.TransactionId}");

        await ProblemDetailsAssertions.AssertNotFoundProblemAsync(response);
    }

    [Fact]
    public async Task Filter_ByTag_ReturnOnlyMatchingTransactions()
    {
        var client = await CreateAuthenticatedClientAsync();
        int accountId = await CreateAccountAsync(client, "filter-tag-account");
        int categoryId = await CreateCategoryAsync(client, "filter-tag-category");
        int expectedId = await CreateTransactionWithCommentAsync(client, accountId, categoryId, "weekly shop #groceries");
        await CreateTransactionWithCommentAsync(client, accountId, categoryId, "weekly shop #other");
        await CreateTransactionWithCommentAsync(client, accountId, categoryId, "weekly shop");

        var response = await client.GetAsync("/api/transactions?tag=groceries&pageSize=20&page=1");

        response.EnsureSuccessStatusCode();
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        var data = body.GetProperty("data").EnumerateArray().ToList();
        var transaction = Assert.Single(data);
        Assert.Equal(expectedId, transaction.GetProperty("id").GetInt32());
    }

    [Fact]
    public async Task Filter_ByRef_ReturnOnlyMatchingTransactions()
    {
        var client = await CreateAuthenticatedClientAsync();
        int accountId = await CreateAccountAsync(client, "filter-ref-account");
        int categoryId = await CreateCategoryAsync(client, "filter-ref-category");
        int expectedId = await CreateTransactionWithCommentAsync(client, accountId, categoryId, "paid back @alice");
        await CreateTransactionWithCommentAsync(client, accountId, categoryId, "paid back @bob");
        await CreateTransactionWithCommentAsync(client, accountId, categoryId, "paid back");

        var response = await client.GetAsync("/api/transactions?ref=alice&pageSize=20&page=1");

        response.EnsureSuccessStatusCode();
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        var data = body.GetProperty("data").EnumerateArray().ToList();
        var transaction = Assert.Single(data);
        Assert.Equal(expectedId, transaction.GetProperty("id").GetInt32());
    }

    [Fact]
    public async Task Filter_ByTagAndRef_Combined_ReturnsOnlyMatchingTransactions()
    {
        var client = await CreateAuthenticatedClientAsync();
        int accountId = await CreateAccountAsync(client, "filter-combined-account");
        int categoryId = await CreateCategoryAsync(client, "filter-combined-category");
        await CreateTransactionWithCommentAsync(client, accountId, categoryId, "tagged only #groceries");
        await CreateTransactionWithCommentAsync(client, accountId, categoryId, "ref only @alice");
        int expectedId = await CreateTransactionWithCommentAsync(client, accountId, categoryId, "both #groceries @alice");

        var response = await client.GetAsync("/api/transactions?tag=groceries&ref=alice&pageSize=20&page=1");

        response.EnsureSuccessStatusCode();
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        var data = body.GetProperty("data").EnumerateArray().ToList();
        var transaction = Assert.Single(data);
        Assert.Equal(expectedId, transaction.GetProperty("id").GetInt32());
    }

    [Fact]
    public async Task Filter_ByTag_WithPagination_CountReflectsFilteredTotal()
    {
        var client = await CreateAuthenticatedClientAsync();
        int accountId = await CreateAccountAsync(client, "filter-pagination-account");
        int categoryId = await CreateCategoryAsync(client, "filter-pagination-category");
        await CreateTransactionWithCommentAsync(client, accountId, categoryId, "food 1 #food");
        await CreateTransactionWithCommentAsync(client, accountId, categoryId, "food 2 #food");
        await CreateTransactionWithCommentAsync(client, accountId, categoryId, "food 3 #food");
        await CreateTransactionWithCommentAsync(client, accountId, categoryId, "plain 1");
        await CreateTransactionWithCommentAsync(client, accountId, categoryId, "plain 2");

        var response = await client.GetAsync("/api/transactions?tag=food&pageSize=2&page=1");

        response.EnsureSuccessStatusCode();
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(3, body.GetProperty("metadata").GetProperty("totalItems").GetInt32());
        Assert.Equal(2, body.GetProperty("data").EnumerateArray().Count());
    }

    [Fact]
    public async Task List_WithMultipleAccountIds_ReturnsOnlyMatchingTransactions()
    {
        var client = await CreateAuthenticatedClientAsync();
        int firstAccountId = await CreateAccountAsync(client, "filter-multi-account-1");
        int secondAccountId = await CreateAccountAsync(client, "filter-multi-account-2");
        int otherAccountId = await CreateAccountAsync(client, "filter-multi-account-other");
        int categoryId = await CreateCategoryAsync(client, "filter-multi-account-category");
        int firstId = await CreateTransactionWithCommentAsync(client, firstAccountId, categoryId, "first account");
        int secondId = await CreateTransactionWithCommentAsync(client, secondAccountId, categoryId, "second account");
        await CreateTransactionWithCommentAsync(client, otherAccountId, categoryId, "other account");

        var response = await client.GetAsync($"/api/transactions?accountId={firstAccountId}&accountId={secondAccountId}&pageSize=20&page=1");

        response.EnsureSuccessStatusCode();
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        var data = body.GetProperty("data").EnumerateArray().ToList();
        Assert.Equal(2, data.Count);
        Assert.All(data, transaction => Assert.Contains(transaction.GetProperty("accountId").GetInt32(), new[] { firstAccountId, secondAccountId }));
        Assert.Contains(data, transaction => transaction.GetProperty("id").GetInt32() == firstId);
        Assert.Contains(data, transaction => transaction.GetProperty("id").GetInt32() == secondId);
    }

    [Fact]
    public async Task List_IncludesAccountCurrency()
    {
        var client = await CreateAuthenticatedClientAsync();
        var ids = await CreateTransactionFixtureAsync(client, "list-account-currency");

        var response = await client.GetAsync("/api/transactions?pageSize=20&page=1");

        response.EnsureSuccessStatusCode();
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        var transaction = Assert.Single(body.GetProperty("data").EnumerateArray(), item => item.GetProperty("id").GetInt32() == ids.TransactionId);
        Assert.Equal("USD", transaction.GetProperty("accountCurrency").GetString());
    }

    [Fact]
    public async Task List_WithUrlEncodedTag_ReturnsMatchingTransactions()
    {
        var client = await CreateAuthenticatedClientAsync();
        int accountId = await CreateAccountAsync(client, "filter-encoded-tag-account");
        int categoryId = await CreateCategoryAsync(client, "filter-encoded-tag-category");
        int expectedId = await CreateTransactionWithCommentAsync(client, accountId, categoryId, "coffee #café");
        await CreateTransactionWithCommentAsync(client, accountId, categoryId, "coffee #cafe");

        var response = await client.GetAsync("/api/transactions?tag=caf%C3%A9&pageSize=20&page=1");

        response.EnsureSuccessStatusCode();
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        var data = body.GetProperty("data").EnumerateArray().ToList();
        var transaction = Assert.Single(data);
        Assert.Equal(expectedId, transaction.GetProperty("id").GetInt32());
    }

    [Fact]
    public async Task List_WithMultipleTagFilters_ReturnsTransactionsMatchingAll()
    {
        var client = await CreateAuthenticatedClientAsync();
        int accountId = await CreateAccountAsync(client, "filter-multi-tag-account");
        int categoryId = await CreateCategoryAsync(client, "filter-multi-tag-category");
        int expectedId = await CreateTransactionWithCommentAsync(client, accountId, categoryId, "dinner #food #family");
        await CreateTransactionWithCommentAsync(client, accountId, categoryId, "dinner #food");
        await CreateTransactionWithCommentAsync(client, accountId, categoryId, "dinner #family");

        var response = await client.GetAsync("/api/transactions?tag=food&tag=family&pageSize=20&page=1");

        response.EnsureSuccessStatusCode();
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        var data = body.GetProperty("data").EnumerateArray().ToList();
        var transaction = Assert.Single(data);
        Assert.Equal(expectedId, transaction.GetProperty("id").GetInt32());
    }

    [Fact]
    public async Task Summary_WithPaginationQuery_AggregatesFullFilteredScope()
    {
        var client = await CreateAuthenticatedClientAsync();
        int accountId = await CreateAccountAsync(client, "summary-pagination-account");
        int categoryId = await CreateCategoryAsync(client, "summary-pagination-category");
        await CreateTransactionWithAmountAndCommentAsync(client, accountId, categoryId, 100m, "paycheck #month");
        await CreateTransactionWithAmountAndCommentAsync(client, accountId, categoryId, -30m, "groceries #month");
        await CreateTransactionWithAmountAndCommentAsync(client, accountId, categoryId, -20m, "transport #month");
        await CreateTransactionWithAmountAndCommentAsync(client, accountId, categoryId, 999m, "different #other");

        var response = await client.GetAsync("/api/transactions/summary?tag=month&pageSize=1&page=1");

        response.EnsureSuccessStatusCode();
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(3, body.GetProperty("totalCount").GetInt32());
        Assert.Equal(3, body.GetProperty("typeCounts").GetProperty("all").GetInt32());
        Assert.Equal(1, body.GetProperty("typeCounts").GetProperty("income").GetInt32());
        Assert.Equal(2, body.GetProperty("typeCounts").GetProperty("expense").GetInt32());
        Assert.Equal(0, body.GetProperty("typeCounts").GetProperty("transfer").GetInt32());

        var currencySummary = Assert.Single(body.GetProperty("currencySummaries").EnumerateArray());
        Assert.Equal("USD", currencySummary.GetProperty("currency").GetString());
        Assert.Equal(100m, currencySummary.GetProperty("income").GetDecimal());
        Assert.Equal(-50m, currencySummary.GetProperty("expense").GetDecimal());
        Assert.Equal(50m, currencySummary.GetProperty("net").GetDecimal());

        var currentScope = body.GetProperty("currentScope");
        Assert.Equal(3, currentScope.GetProperty("totalCount").GetInt32());
        var cashFlowBucket = Assert.Single(currentScope.GetProperty("cashFlowBuckets").EnumerateArray());
        Assert.Equal("USD", cashFlowBucket.GetProperty("currency").GetString());
        Assert.Equal(100m, cashFlowBucket.GetProperty("income").GetDecimal());
        Assert.Equal(-50m, cashFlowBucket.GetProperty("expense").GetDecimal());
        Assert.False(body.TryGetProperty("previousScope", out _));
    }

    [Fact]
    public async Task Summary_ReturnsComparableDateAndCurrencyBucketsWithAllNonDateFilters()
    {
        var client = await CreateAuthenticatedClientAsync();
        int accountId = await CreateAccountAsync(client, "comparable-summary-account");
        int categoryId = await CreateCategoryAsync(client, "comparable-summary-category");
        await CreateTransactionWithAmountAndCommentAsync(client, accountId, categoryId, 20m, "matching #period", new DateTime(2026, 3, 10, 8, 0, 0, DateTimeKind.Utc));
        await CreateTransactionWithAmountAndCommentAsync(client, accountId, categoryId, -5m, "matching #period", new DateTime(2026, 3, 20, 8, 0, 0, DateTimeKind.Utc));
        await CreateTransactionWithAmountAndCommentAsync(client, accountId, categoryId, 100m, "matching #period", new DateTime(2026, 4, 10, 8, 0, 0, DateTimeKind.Utc));
        await CreateTransactionWithAmountAndCommentAsync(client, accountId, categoryId, -30m, "matching #period", new DateTime(2026, 4, 20, 8, 0, 0, DateTimeKind.Utc));
        await CreateTransactionWithAmountAndCommentAsync(client, accountId, categoryId, 999m, "outside #other", new DateTime(2026, 3, 15, 8, 0, 0, DateTimeKind.Utc));

        var response = await client.GetAsync("/api/transactions/summary?tag=period&search=MATCHING&startDate=2026-04-01T00%3A00%3A00&endDate=2026-04-30T23%3A59%3A59");

        response.EnsureSuccessStatusCode();
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("USD", body.GetProperty("baseCurrency").GetString());
        Assert.Equal(2, body.GetProperty("currentScope").GetProperty("totalCount").GetInt32());
        Assert.Equal(2, body.GetProperty("currentScope").GetProperty("cashFlowBuckets").GetArrayLength());
        Assert.Equal("2026-04-01T00:00:00", body.GetProperty("currentScope").GetProperty("period").GetProperty("startDate").GetString());

        var previousScope = body.GetProperty("previousScope");
        Assert.Equal(2, previousScope.GetProperty("totalCount").GetInt32());
        Assert.Equal(2, previousScope.GetProperty("cashFlowBuckets").GetArrayLength());
        Assert.Equal("2026-03-01T00:00:00", previousScope.GetProperty("period").GetProperty("startDate").GetString());
        Assert.Equal("2026-03-31T23:59:59.9999999", previousScope.GetProperty("period").GetProperty("endDate").GetString());
    }

    [Fact]
    public async Task Summary_ExcludesOtherUsersTransactions()
    {
        var userA = await CreateAuthenticatedClientAsync();
        var userB = await CreateAuthenticatedClientAsync();
        int accountA = await CreateAccountAsync(userA, "summary-own-account");
        int categoryA = await CreateCategoryAsync(userA, "summary-own-category");
        int accountB = await CreateAccountAsync(userB, "summary-other-account");
        int categoryB = await CreateCategoryAsync(userB, "summary-other-category");
        await CreateTransactionWithAmountAndCommentAsync(userA, accountA, categoryA, 25m, "own #scope");
        await CreateTransactionWithAmountAndCommentAsync(userB, accountB, categoryB, 100m, "other #scope");

        var response = await userA.GetAsync("/api/transactions/summary?tag=scope");

        response.EnsureSuccessStatusCode();
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(1, body.GetProperty("totalCount").GetInt32());
        var currencySummary = Assert.Single(body.GetProperty("currencySummaries").EnumerateArray());
        Assert.Equal(25m, currencySummary.GetProperty("income").GetDecimal());
    }

    [Fact]
    public async Task LinkedRead_ActiveMasterCanListAndSummarizeLinkedTransactionsWhileDefaultStaysOwnUser()
    {
        var masterClient = await CreateAuthenticatedClientAsync();
        var linkedClient = await CreateAuthenticatedClientAsync();
        int masterId = await GetCurrentUserIdAsync(masterClient);
        int linkedId = await GetCurrentUserIdAsync(linkedClient);
        int masterAccountId = await CreateAccountAsync(masterClient, "linked-read-master-account");
        int masterCategoryId = await CreateCategoryAsync(masterClient, "linked-read-master-category");
        int linkedAccountId = await CreateAccountAsync(linkedClient, "linked-read-linked-account");
        int linkedCategoryId = await CreateCategoryAsync(linkedClient, "linked-read-linked-category");
        int masterTransactionId = await CreateTransactionWithAmountAndCommentAsync(
            masterClient, masterAccountId, masterCategoryId, 11m, "own-scope-marker");
        int linkedTransactionId = await CreateTransactionWithAmountAndCommentAsync(
            linkedClient, linkedAccountId, linkedCategoryId, 25m, "linked-scope-marker");
        await AddUserAccountLinkAsync(masterId, linkedId, UserAccountLinkStatus.Active);

        var linkedListResponse = await masterClient.GetAsync(
            $"/api/transactions?linkedUserId={linkedId}&search=linked-scope-marker&pageSize=20&page=1");
        var linkedSummaryResponse = await masterClient.GetAsync(
            $"/api/transactions/summary?linkedUserId={linkedId}&search=linked-scope-marker");
        var ownListResponse = await masterClient.GetAsync(
            "/api/transactions?search=own-scope-marker&pageSize=20&page=1");

        linkedListResponse.EnsureSuccessStatusCode();
        linkedSummaryResponse.EnsureSuccessStatusCode();
        ownListResponse.EnsureSuccessStatusCode();

        var linkedList = await linkedListResponse.Content.ReadFromJsonAsync<JsonElement>();
        var linkedTransaction = Assert.Single(linkedList.GetProperty("data").EnumerateArray());
        Assert.Equal(linkedTransactionId, linkedTransaction.GetProperty("id").GetInt32());
        Assert.Equal(1, linkedList.GetProperty("metadata").GetProperty("totalItems").GetInt32());

        var linkedSummary = await linkedSummaryResponse.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(1, linkedSummary.GetProperty("totalCount").GetInt32());
        Assert.Equal(25m, Assert.Single(linkedSummary.GetProperty("currencySummaries").EnumerateArray())
            .GetProperty("income").GetDecimal());

        var ownList = await ownListResponse.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(masterTransactionId, Assert.Single(ownList.GetProperty("data").EnumerateArray())
            .GetProperty("id").GetInt32());
    }

    [Fact]
    public async Task AnalyticalJournalUsesTheLinkedOwnersModeAcrossPeriodsAndKeepsPhysicalTypes()
    {
        var viewer = await CreateAuthenticatedClientAsync();
        var owner = await CreateAuthenticatedClientAsync();
        var unrelated = await CreateAuthenticatedClientAsync();
        int ownerId = await GetCurrentUserIdAsync(owner);
        await AddUserAccountLinkAsync(await GetCurrentUserIdAsync(viewer), ownerId, UserAccountLinkStatus.Active);
        int accountId = await CreateAccountAsync(owner, "personal-analytics");
        int regularCategoryId = await CreateCategoryAsync(owner, "personal-analytics-regular");
        int transferCategoryId = await GetInternalTransferCategoryIdAsync(owner);
        DateTime current = DateTime.UtcNow.Date.AddDays(-4);
        DateTime reference = current.AddDays(-10);

        await CreateTransactionWithAmountAndCommentAsync(owner, accountId, regularCategoryId, 5000m, "income", current);
        await CreateTransactionWithAmountAndCommentAsync(owner, accountId, regularCategoryId, -3000m, "expense", current);
        await PostTransferAsync(1000m, "incoming", current);
        await PostTransferAsync(1500m, "outgoing", current);
        await PostTransferAsync(250m, "incoming", reference);
        await PostTransferAsync(250m, "outgoing", reference);

        string filters = $"linkedUserId={ownerId}&accountId={accountId}&startDate={current:yyyy-MM-dd}&endDate={current:yyyy-MM-dd}";
        string summary = $"/api/transactions/summary?{filters}&includeCategories=true" +
            $"&referenceStartDate={reference:yyyy-MM-dd}&referenceEndDate={reference:yyyy-MM-dd}";
        JsonElement separate = await viewer.GetFromJsonAsync<JsonElement>(summary);
        Assert.Equal(0, separate.GetProperty("internalTransferAccountingMode").GetInt32());
        var legacy = Assert.Single(separate.GetProperty("currentScope").GetProperty("cashFlowBuckets").EnumerateArray());
        Assert.Equal(5000, legacy.GetProperty("income").GetDecimal());
        Assert.Equal(-3000, legacy.GetProperty("expense").GetDecimal());

        (await owner.PutAsJsonAsync("/api/auth/me", new { username = $"analytics-owner-{ownerId}", currencyId = 1, internalTransferAccountingMode = 1 }))
            .EnsureSuccessStatusCode();

        JsonElement included = await viewer.GetFromJsonAsync<JsonElement>(summary);
        Assert.Equal(1, included.GetProperty("internalTransferAccountingMode").GetInt32());
        Assert.Equal(0, (await viewer.GetFromJsonAsync<JsonElement>("/api/auth/me"))
            .GetProperty("internalTransferAccountingMode").GetInt32());
        AssertPeriod(included.GetProperty("currentScope"), 6000m, -4500m, 1000m, 1500m);
        AssertPeriod(included.GetProperty("previousScope"), 250m, -250m, 250m, 250m);
        var currentCategories = included.GetProperty("currentScope").GetProperty("categoryCashFlowBuckets").EnumerateArray();
        var system = Assert.Single(currentCategories, bucket => bucket.GetProperty("categoryId").GetInt32() == transferCategoryId);
        Assert.Equal(1000m, system.GetProperty("income").GetDecimal());
        Assert.Equal(-1500m, system.GetProperty("expense").GetDecimal());

        foreach (var (flow, total) in new[] { ("income", 6000m), ("expense", -4500m) })
        {
            var results = await viewer.GetFromJsonAsync<JsonElement>($"/api/transactions?{filters}&analyticalFlow={flow}&pageSize=20&page=1");
            var rows = results.GetProperty("data").EnumerateArray().ToArray();
            Assert.Equal(2, rows.Length);
            Assert.Equal(total, rows.Sum(item => item.GetProperty("amount").GetDecimal()));
            Assert.Contains(rows, item => item.GetProperty("categoryId").GetInt32() == transferCategoryId);
        }

        var rawIncome = await viewer.GetFromJsonAsync<JsonElement>($"/api/transactions?{filters}&type=income&pageSize=20&page=1");
        Assert.Equal(5000m, Assert.Single(rawIncome.GetProperty("data").EnumerateArray()).GetProperty("amount").GetDecimal());
        var denied = await unrelated.GetAsync($"/api/transactions?{filters}&analyticalFlow=income&pageSize=20&page=1");
        Assert.Equal(HttpStatusCode.NotFound, denied.StatusCode);

        async Task PostTransferAsync(decimal amount, string direction, DateTime created)
        {
            (await owner.PostAsJsonAsync("/api/transactions/internal-transfer", new { accountId, amount, direction, created }))
                .EnsureSuccessStatusCode();
        }

        static void AssertPeriod(JsonElement period, decimal income, decimal expense, decimal received, decimal sent)
        {
            var cashFlow = Assert.Single(period.GetProperty("analyticalCashFlowBuckets").EnumerateArray());
            var transfers = Assert.Single(period.GetProperty("internalTransferBuckets").EnumerateArray());
            Assert.Equal(income, cashFlow.GetProperty("income").GetDecimal());
            Assert.Equal(expense, cashFlow.GetProperty("expense").GetDecimal());
            Assert.Equal(received, transfers.GetProperty("amountReceived").GetDecimal());
            Assert.Equal(sent, transfers.GetProperty("amountSent").GetDecimal());
        }
    }

    [Fact]
    public async Task CategoryDrilldownSummaryAppliesTheSameEndTimeToThePreviousPeriod()
    {
        var client = await CreateAuthenticatedClientAsync();
        int accountId = await CreateAccountAsync(client, "category-drilldown-cutoff");
        int categoryId = await CreateCategoryAsync(client, "category-drilldown-cutoff");
        DateTime anchor = DateTime.UtcNow.Date.AddMonths(-2);
        DateTime currentStart = new(anchor.Year, anchor.Month, 1);
        DateTime previousEnd = currentStart.AddDays(-1);
        DateTime currentEnd = currentStart.AddMonths(1).AddDays(-1);
        await CreateTransactionWithAmountAndCommentAsync(client, accountId, categoryId, 20m, "current", currentEnd.AddHours(12));
        await CreateTransactionWithAmountAndCommentAsync(client, accountId, categoryId, 10m, "previous", previousEnd.AddHours(12));

        JsonElement summary = await client.GetFromJsonAsync<JsonElement>(
            $"/api/transactions/summary?accountId={accountId}&categoryId={categoryId}&mode=all" +
            $"&startDate={currentStart:yyyy-MM-dd}&endDate={currentEnd:yyyy-MM-dd}&matchPreviousEndTime=true");

        Assert.Equal(0, summary.GetProperty("currentScope").GetProperty("totalCount").GetInt32());
        var previous = summary.GetProperty("previousScope");
        Assert.Equal(0, previous.GetProperty("totalCount").GetInt32());
        Assert.Equal(previousEnd, previous.GetProperty("period").GetProperty("endDate").GetDateTime());
    }

    [Fact]
    public async Task LinkedRead_ActiveRelationshipDoesNotGrantDetailOrMutationAccess()
    {
        var masterClient = await CreateAuthenticatedClientAsync();
        var linkedClient = await CreateAuthenticatedClientAsync();
        int masterId = await GetCurrentUserIdAsync(masterClient);
        int linkedId = await GetCurrentUserIdAsync(linkedClient);
        var linkedTransaction = await CreateTransactionFixtureAsync(linkedClient, "linked-owner-only");
        await AddUserAccountLinkAsync(masterId, linkedId, UserAccountLinkStatus.Active);

        var detailResponse = await masterClient.GetAsync(
            $"/api/transactions/{linkedTransaction.TransactionId}");
        var updateResponse = await masterClient.PutAsJsonAsync(
            $"/api/transactions/{linkedTransaction.TransactionId}",
            new
            {
                id = linkedTransaction.TransactionId,
                accountId = linkedTransaction.AccountId,
                categoryId = linkedTransaction.CategoryId,
                created = DateTime.UtcNow,
                amount = 99m,
                comment = "attempted linked update",
            });
        var deleteResponse = await masterClient.DeleteAsync(
            $"/api/transactions/{linkedTransaction.TransactionId}");

        await ProblemDetailsAssertions.AssertNotFoundProblemAsync(detailResponse);
        await ProblemDetailsAssertions.AssertNotFoundProblemAsync(updateResponse);
        await ProblemDetailsAssertions.AssertNotFoundProblemAsync(deleteResponse);

        var ownerResponse = await linkedClient.GetAsync(
            $"/api/transactions/{linkedTransaction.TransactionId}");
        ownerResponse.EnsureSuccessStatusCode();
        var ownerTransaction = await ownerResponse.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(10m, ownerTransaction.GetProperty("amount").GetDecimal());
        Assert.Equal("initial", ownerTransaction.GetProperty("comment").GetString());
    }

    [Theory]
    [InlineData(UserAccountLinkStatus.Pending)]
    [InlineData(UserAccountLinkStatus.Rejected)]
    [InlineData(UserAccountLinkStatus.Revoked)]
    public async Task LinkedRead_NonActiveRelationshipReturnsGenericNotFound(UserAccountLinkStatus status)
    {
        var masterClient = await CreateAuthenticatedClientAsync();
        var linkedClient = await CreateAuthenticatedClientAsync();
        int masterId = await GetCurrentUserIdAsync(masterClient);
        int linkedId = await GetCurrentUserIdAsync(linkedClient);
        await AddUserAccountLinkAsync(masterId, linkedId, status);

        await AssertLinkedScopeUnavailableAsync(masterClient, linkedId);
    }

    [Fact]
    public async Task LinkedRead_RejectsReverseUnrelatedAndSiblingRelationships()
    {
        var masterClient = await CreateAuthenticatedClientAsync();
        var linkedClient = await CreateAuthenticatedClientAsync();
        var siblingClient = await CreateAuthenticatedClientAsync();
        var unrelatedClient = await CreateAuthenticatedClientAsync();
        int masterId = await GetCurrentUserIdAsync(masterClient);
        int linkedId = await GetCurrentUserIdAsync(linkedClient);
        int siblingId = await GetCurrentUserIdAsync(siblingClient);
        await AddUserAccountLinkAsync(masterId, linkedId, UserAccountLinkStatus.Active);
        await AddUserAccountLinkAsync(masterId, siblingId, UserAccountLinkStatus.Active);

        await AssertLinkedScopeUnavailableAsync(linkedClient, masterId);
        await AssertLinkedScopeUnavailableAsync(unrelatedClient, linkedId);
        await AssertLinkedScopeUnavailableAsync(linkedClient, siblingId);
    }

    [Fact]
    public async Task LinkedRead_RevocationBlocksTheNextRequest()
    {
        var masterClient = await CreateAuthenticatedClientAsync();
        var linkedClient = await CreateAuthenticatedClientAsync();
        int masterId = await GetCurrentUserIdAsync(masterClient);
        int linkedId = await GetCurrentUserIdAsync(linkedClient);
        await AddUserAccountLinkAsync(masterId, linkedId, UserAccountLinkStatus.Active);

        var activeResponse = await masterClient.GetAsync(
            $"/api/transactions?linkedUserId={linkedId}&pageSize=20&page=1");
        activeResponse.EnsureSuccessStatusCode();

        await using (var scope = _factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<InExDbContext>();
            var link = await db.UserAccountLinks.SingleAsync(candidate =>
                candidate.MasterUserId == masterId && candidate.LinkedUserId == linkedId);
            link.Status = UserAccountLinkStatus.Revoked;
            link.RevokedAt = DateTime.UtcNow;
            await db.SaveChangesAsync();
        }

        await AssertLinkedScopeUnavailableAsync(masterClient, linkedId);
    }

    [Fact]
    public async Task ListAndSummary_SearchUseTheCompleteFilteredScopeBeforePagination()
    {
        var client = await CreateAuthenticatedClientAsync();
        int accountId = await CreateAccountAsync(client, "full-scope-account");
        int categoryId = await CreateCategoryAsync(client, "full-scope-category");
        await CreateTransactionWithAmountAndCommentAsync(client, accountId, categoryId, 100m, "Selected ledger item one");
        await CreateTransactionWithAmountAndCommentAsync(client, accountId, categoryId, -40m, "Selected ledger item two");
        await CreateTransactionWithAmountAndCommentAsync(client, accountId, categoryId, 15m, "Selected ledger item three");
        await CreateTransactionWithAmountAndCommentAsync(client, accountId, categoryId, 999m, "different scope");

        var listResponse = await client.GetAsync("/api/transactions?search=SELECTED%20LEDGER&pageSize=2&page=1");
        var summaryResponse = await client.GetAsync("/api/transactions/summary?search=SELECTED%20LEDGER");

        listResponse.EnsureSuccessStatusCode();
        summaryResponse.EnsureSuccessStatusCode();

        var list = await listResponse.Content.ReadFromJsonAsync<JsonElement>();
        var summary = await summaryResponse.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(2, list.GetProperty("data").GetArrayLength());
        Assert.Equal(3, list.GetProperty("metadata").GetProperty("totalItems").GetInt32());
        Assert.Equal(3, summary.GetProperty("totalCount").GetInt32());
        Assert.Equal(2, summary.GetProperty("typeCounts").GetProperty("income").GetInt32());
        Assert.Equal(1, summary.GetProperty("typeCounts").GetProperty("expense").GetInt32());
    }

    [Fact]
    public async Task Search_IsTrimmedCaseInsensitiveAndMatchesLedgerRelations()
    {
        var client = await CreateAuthenticatedClientAsync();
        int accountId = await CreateAccountAsync(client, "needle-account");
        int parentCategoryId = await CreateCategoryAsync(client, "needle-parent");
        int categoryId = await CreateCategoryAsync(client, "needle-category", parentCategoryId);
        int commentId = await CreateTransactionWithAmountAndCommentAsync(client, accountId, categoryId, 10m, "needle-comment");
        int tagId = await CreateTransactionWithAmountAndCommentAsync(client, accountId, categoryId, 10m, "tagged #needle-tag");
        int refId = await CreateTransactionWithAmountAndCommentAsync(client, accountId, categoryId, 10m, "referenced @needle-ref");
        await UpdateTransactionCommentAsync(client, tagId, accountId, categoryId, "tag relation only");
        await UpdateTransactionCommentAsync(client, refId, accountId, categoryId, "reference relation only");

        await AssertSearchContainsAsync(client, "  NEEDLE-COMMENT  ", commentId);
        await AssertSearchContainsAsync(client, "NEEDLE-TAG", tagId);
        await AssertSearchContainsAsync(client, "NEEDLE-REF", refId);
        await AssertSearchContainsAsync(client, "NEEDLE-ACCOUNT", commentId, tagId, refId);
        await AssertSearchContainsAsync(client, "NEEDLE-CATEGORY", commentId, tagId, refId);
        await AssertSearchContainsAsync(client, "NEEDLE-PARENT", commentId, tagId, refId);
        await AssertSearchContainsAsync(client, "USD", commentId, tagId, refId);

        var whitespaceResponse = await client.GetAsync("/api/transactions?search=%20%20%20&pageSize=20&page=1");
        whitespaceResponse.EnsureSuccessStatusCode();
        var whitespaceList = await whitespaceResponse.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(3, whitespaceList.GetProperty("metadata").GetProperty("totalItems").GetInt32());
    }

    [Theory]
    [InlineData("all", 4, 1, 1, 2)]
    [InlineData("income", 1, 1, 0, 0)]
    [InlineData("expense", 1, 0, 1, 0)]
    [InlineData("transfer", 2, 0, 0, 2)]
    public async Task TypeFilter_UsesIncomeExpenseAndTransferSemantics(string type, int total, int income, int expense, int transfer)
    {
        var client = await CreateAuthenticatedClientAsync();
        int sourceAccountId = await CreateAccountAsync(client, "type-source");
        int destinationAccountId = await CreateAccountAsync(client, "type-destination");
        int categoryId = await CreateCategoryAsync(client, "type-category");
        await CreateTransactionWithAmountAndCommentAsync(client, sourceAccountId, categoryId, 10m, "income");
        await CreateTransactionWithAmountAndCommentAsync(client, sourceAccountId, categoryId, -5m, "expense");

        var transferResponse = await client.PostAsJsonAsync("/api/transactions/transfer", new
        {
            accountFromId = sourceAccountId,
            accountToId = destinationAccountId,
            created = DateTime.UtcNow,
            amountFrom = 7m,
            amountTo = 7m,
            comment = "transfer",
        });
        transferResponse.EnsureSuccessStatusCode();

        var response = await client.GetAsync($"/api/transactions/summary?type={type}");
        response.EnsureSuccessStatusCode();
        var summary = await response.Content.ReadFromJsonAsync<JsonElement>();
        var counts = summary.GetProperty("typeCounts");
        Assert.Equal(total, summary.GetProperty("totalCount").GetInt32());
        Assert.Equal(total, counts.GetProperty("all").GetInt32());
        Assert.Equal(income, counts.GetProperty("income").GetInt32());
        Assert.Equal(expense, counts.GetProperty("expense").GetInt32());
        Assert.Equal(transfer, counts.GetProperty("transfer").GetInt32());

        if (type == "all")
        {
            var viewTypeCounts = summary.GetProperty("viewTypeCounts");
            Assert.Equal(total, viewTypeCounts.GetProperty("all").GetInt32());
            Assert.Equal(income, viewTypeCounts.GetProperty("income").GetInt32());
            Assert.Equal(expense, viewTypeCounts.GetProperty("expense").GetInt32());
            Assert.Equal(transfer, viewTypeCounts.GetProperty("transfer").GetInt32());
        }
    }

    [Fact]
    public async Task Summary_WithSelectedType_ReturnsViewCountsWithoutTheTypeCriterion()
    {
        var client = await CreateAuthenticatedClientAsync();
        int sourceAccountId = await CreateAccountAsync(client, "view-count-source");
        int destinationAccountId = await CreateAccountAsync(client, "view-count-destination");
        int categoryId = await CreateCategoryAsync(client, "view-count-category");
        await CreateTransactionWithAmountAndCommentAsync(client, sourceAccountId, categoryId, 10m, "income #view-scope");
        await CreateTransactionWithAmountAndCommentAsync(client, sourceAccountId, categoryId, -5m, "expense #view-scope");

        var transferResponse = await client.PostAsJsonAsync("/api/transactions/transfer", new
        {
            accountFromId = sourceAccountId,
            accountToId = destinationAccountId,
            created = DateTime.UtcNow,
            amountFrom = 7m,
            amountTo = 7m,
            comment = "transfer #view-scope",
        });
        transferResponse.EnsureSuccessStatusCode();

        var response = await client.GetAsync("/api/transactions/summary?tag=view-scope&type=income");
        response.EnsureSuccessStatusCode();
        var summary = await response.Content.ReadFromJsonAsync<JsonElement>();

        Assert.Equal(1, summary.GetProperty("currentScope").GetProperty("totalCount").GetInt32());
        var currentTypeCounts = summary.GetProperty("currentScope").GetProperty("typeCounts");
        Assert.Equal(1, currentTypeCounts.GetProperty("all").GetInt32());
        Assert.Equal(1, currentTypeCounts.GetProperty("income").GetInt32());

        var viewTypeCounts = summary.GetProperty("viewTypeCounts");
        Assert.Equal(4, viewTypeCounts.GetProperty("all").GetInt32());
        Assert.Equal(1, viewTypeCounts.GetProperty("income").GetInt32());
        Assert.Equal(1, viewTypeCounts.GetProperty("expense").GetInt32());
        Assert.Equal(2, viewTypeCounts.GetProperty("transfer").GetInt32());
    }

    [Fact]
    public async Task Search_ExcludesOtherUsersMatchingTransactions()
    {
        var userA = await CreateAuthenticatedClientAsync();
        var userB = await CreateAuthenticatedClientAsync();
        int ownAccountId = await CreateAccountAsync(userA, "own-search-account");
        int ownCategoryId = await CreateCategoryAsync(userA, "own-search-category");
        int otherAccountId = await CreateAccountAsync(userB, "other-search-account");
        int otherCategoryId = await CreateCategoryAsync(userB, "other-search-category");
        await CreateTransactionWithAmountAndCommentAsync(userA, ownAccountId, ownCategoryId, 10m, "shared-search-term");
        await CreateTransactionWithAmountAndCommentAsync(userB, otherAccountId, otherCategoryId, 100m, "shared-search-term");

        var response = await userA.GetAsync("/api/transactions/summary?search=shared-search-term");

        response.EnsureSuccessStatusCode();
        var summary = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(1, summary.GetProperty("totalCount").GetInt32());
        Assert.Equal(10m, Assert.Single(summary.GetProperty("currencySummaries").EnumerateArray()).GetProperty("income").GetDecimal());
    }

    [Fact]
    public void ApplyFilters_ByTagAndRef_ProducesDatabaseSideSql()
    {
        var options = new DbContextOptionsBuilder<InExDbContext>()
            .UseMySql("Server=localhost;Database=inex;User=root;Password=password;", new MySqlServerVersion(new Version(8, 0, 0)))
            .Options;

        using var db = new InExDbContext(options);
        var query = TransactionService.ApplyFilters(db.Transactions, new Dictionary<string, string>
        {
            ["tags"] = "groceries",
            ["refs"] = "alice",
        });

        string sql = query.ToQueryString();

        Assert.Contains("EXISTS", sql, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("transaction_tag_map", sql, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("`key`", sql, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("tag_type", sql, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void ApplyFilters_WithTypeAndSearch_ProducesDatabaseSideSql()
    {
        var options = new DbContextOptionsBuilder<InExDbContext>()
            .UseMySql("Server=localhost;Database=inex;User=root;Password=password;", new MySqlServerVersion(new Version(8, 0, 0)))
            .Options;

        using var db = new InExDbContext(options);
        var query = TransactionService.ApplyFilters(db.Transactions, new TransactionFilterQuery
        {
            Type = "expense",
            Search = "Ledger",
        });

        string sql = query.ToQueryString();

        Assert.Contains("LOWER", sql, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("transaction_tag_map", sql, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("category", sql, StringComparison.OrdinalIgnoreCase);
    }

    private Task<HttpClient> CreateAuthenticatedClientAsync() =>
        _factory.CreateAuthenticatedClientAsync(
            email: $"{Guid.NewGuid()}@example.com",
            username: $"user-{Guid.NewGuid():N}");

    private static async Task<int> GetCurrentUserIdAsync(HttpClient client)
    {
        var response = await client.GetAsync("/api/auth/me");
        response.EnsureSuccessStatusCode();
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        return body.GetProperty("id").GetInt32();
    }

    private async Task AddUserAccountLinkAsync(
        int masterUserId,
        int linkedUserId,
        UserAccountLinkStatus status)
    {
        await using var scope = _factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<InExDbContext>();
        db.UserAccountLinks.Add(new UserAccountLink
        {
            MasterUserId = masterUserId,
            LinkedUserId = linkedUserId,
            Status = status,
            CreatedAt = DateTime.UtcNow,
            AcceptedAt = status == UserAccountLinkStatus.Active ? DateTime.UtcNow : null,
            RevokedAt = status == UserAccountLinkStatus.Revoked ? DateTime.UtcNow : null,
        });
        await db.SaveChangesAsync();
    }

    private static async Task AssertLinkedScopeUnavailableAsync(HttpClient client, int linkedUserId)
    {
        var listResponse = await client.GetAsync(
            $"/api/transactions?linkedUserId={linkedUserId}&pageSize=20&page=1");
        var summaryResponse = await client.GetAsync(
            $"/api/transactions/summary?linkedUserId={linkedUserId}");

        await ProblemDetailsAssertions.AssertNotFoundProblemAsync(listResponse);
        await ProblemDetailsAssertions.AssertNotFoundProblemAsync(summaryResponse);

        var listProblem = await listResponse.Content.ReadFromJsonAsync<JsonElement>();
        var summaryProblem = await summaryResponse.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Requested linked user is unavailable.", listProblem.GetProperty("detail").GetString());
        Assert.Equal(listProblem.GetProperty("type").GetString(), summaryProblem.GetProperty("type").GetString());
        Assert.Equal(listProblem.GetProperty("detail").GetString(), summaryProblem.GetProperty("detail").GetString());
    }

    private static async Task<TransactionFixtureIds> CreateTransactionFixtureAsync(HttpClient client, string key)
    {
        int accountId = await CreateAccountAsync(client, $"{key}-account");
        int categoryId = await CreateCategoryAsync(client, $"{key}-category");
        int transactionId = await CreateTransactionAsync(client, accountId, categoryId);

        return new TransactionFixtureIds(accountId, categoryId, transactionId);
    }

    private static async Task<int> CreateAccountAsync(HttpClient client, string key)
    {
        var response = await client.PostAsJsonAsync("/api/accounts", new
        {
            key,
            name       = key,
            currencyId = 1,
            isEnabled  = true,
        });
        response.EnsureSuccessStatusCode();

        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        return body.GetProperty("id").GetInt32();
    }

    private static async Task<int> CreateCategoryAsync(HttpClient client, string key, int? parentId = null)
    {
        var response = await client.PostAsJsonAsync("/api/categories", new
        {
            key,
            name      = key,
            parentId,
            isEnabled = true,
            isSystem  = false,
        });
        response.EnsureSuccessStatusCode();

        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        return body.GetProperty("id").GetInt32();
    }

    private static async Task<int> GetInternalTransferCategoryIdAsync(HttpClient client)
    {
        var response = await client.GetAsync("/api/categories?mode=ALL");
        response.EnsureSuccessStatusCode();

        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        JsonElement category = body.GetProperty("data").EnumerateArray()
            .Single(item => item.TryGetProperty("systemCode", out JsonElement systemCode)
                            && systemCode.GetString() == "internal-transfer");
        return category.GetProperty("id").GetInt32();
    }

    private static async Task<int> CreateTransactionAsync(HttpClient client, int accountId, int categoryId)
    {
        var response = await client.PostAsJsonAsync("/api/transactions", new
        {
            accountId,
            categoryId,
            created = DateTime.UtcNow,
            amount  = 10m,
            comment = "initial",
        });
        response.EnsureSuccessStatusCode();

        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        return body.GetProperty("id").GetInt32();
    }

    private static Task<int> CreateTransactionWithCommentAsync(HttpClient client, int accountId, int categoryId, string comment)
        => CreateTransactionWithAmountAndCommentAsync(client, accountId, categoryId, 10m, comment);

    private static async Task<int> CreateTransactionWithAmountAndCommentAsync(HttpClient client, int accountId, int categoryId, decimal amount, string comment, DateTime? created = null)
    {
        var response = await client.PostAsJsonAsync("/api/transactions", new
        {
            accountId,
            categoryId,
            created = created ?? DateTime.UtcNow,
            amount,
            comment,
        });
        response.EnsureSuccessStatusCode();

        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        return body.GetProperty("id").GetInt32();
    }

    private static async Task AssertSearchContainsAsync(HttpClient client, string search, params int[] expectedIds)
    {
        var response = await client.GetAsync($"/api/transactions?search={Uri.EscapeDataString(search)}&pageSize=20&page=1");
        response.EnsureSuccessStatusCode();

        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        var ids = body.GetProperty("data").EnumerateArray().Select(transaction => transaction.GetProperty("id").GetInt32());
        Assert.Equal(expectedIds.OrderBy(id => id), ids.OrderBy(id => id));
    }

    private static async Task UpdateTransactionCommentAsync(HttpClient client, int transactionId, int accountId, int categoryId, string comment)
    {
        var response = await client.PutAsJsonAsync($"/api/transactions/{transactionId}", new
        {
            id = transactionId,
            accountId,
            categoryId,
            created = DateTime.UtcNow,
            amount = 10m,
            comment,
        });
        response.EnsureSuccessStatusCode();
    }

    private sealed record TransactionFixtureIds(int AccountId, int CategoryId, int TransactionId);
}
