using System.Net.Http.Json;
using inex.Data;
using inex.Data.Models;
using inex.Services.Models.Records.Base;
using inex.Services.Models.Records.FamilyReportCategory;
using inex.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace inex.Tests.Reports;

[Collection(Infrastructure.IntegrationTestCollection.Name)]
public class ReportsControllerTests : IClassFixture<InExWebApplicationFactory>
{
    private readonly InExWebApplicationFactory _factory;

    public ReportsControllerTests(InExWebApplicationFactory factory)
    {
        _factory = factory;
    }

    [Fact]
    public async Task Family_AnonymousRequestReturns401()
    {
        var response = await _factory.CreateClient().GetAsync("/api/reports/family");
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Theory]
    [InlineData("year=1&month=5")]
    [InlineData("year=9999&month=5")]
    [InlineData("year=2026&month=0")]
    [InlineData("year=2026&month=13")]
    public async Task Family_InvalidPeriodReturnsValidationProblem(string period)
    {
        var client = await CreateAuthenticatedClientAsync();
        var response = await client.GetAsync($"/api/reports/family?{period}");
        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
    }

    [Fact]
    public async Task Family_DerivesParticipantsAndIgnoresClientOwnershipFields()
    {
        var master = await CreateAuthenticatedClientAsync();
        var linked = await CreateAuthenticatedClientAsync();
        var unrelated = await CreateAuthenticatedClientAsync();
        int masterId = await GetCurrentUserIdAsync(master);
        int linkedId = await GetCurrentUserIdAsync(linked);
        int unrelatedId = await GetCurrentUserIdAsync(unrelated);
        await AddLinkAsync(masterId, linkedId, UserAccountLinkStatus.Active);
        int masterAccount = await CreateAccountAsync(master, "family-master");
        int linkedAccount = await CreateAccountAsync(linked, "family-linked");
        int unrelatedAccount = await CreateAccountAsync(unrelated, "family-unrelated");
        int masterCategory = await CreateCategoryAsync(master, "family-food");
        int linkedCategory = await CreateCategoryAsync(linked, "family-food");
        int unrelatedCategory = await CreateCategoryAsync(unrelated, "family-secret");
        DateTime today = DateTime.UtcNow.Date;
        DateTime historicalDate = today.AddMonths(-1);
        await CreateTransactionAsync(master, masterAccount, masterCategory, historicalDate, 100m);
        await CreateTransactionAsync(master, masterAccount, masterCategory, today, 20m);
        await CreateTransactionAsync(linked, linkedAccount, linkedCategory, historicalDate, -25m);
        await CreateInternalTransferAsync(linked, linkedAccount, historicalDate, 70m, "incoming");
        await EnableTransferAccountingAsync(linked);
        await CreateTransactionAsync(unrelated, unrelatedAccount, unrelatedCategory, historicalDate, 999m);
        const string configuration = "/api/family-report-categories";
        var unauthorizedMapping = new CreateFamilyReportCategoryRequest("Unrelated", FamilyReportCategoryType.Income, 0,
            true, [new(unrelatedId, unrelatedCategory, false)]);
        await AssertGenericNotFound(await master.PostAsJsonAsync(configuration, unauthorizedMapping));
        var mapped = await master.PostAsJsonAsync(configuration, new CreateFamilyReportCategoryRequest(
            "Groceries", FamilyReportCategoryType.Expense, 0, true, [new(linkedId, linkedCategory, false)]));
        Assert.Equal(HttpStatusCode.Created, mapped.StatusCode);
        int familyCategoryId = (await mapped.Content.ReadFromJsonAsync<CreatedResponse>())!.Id;

        var response = await master.GetAsync($"/api/reports/family?year={historicalDate.Year}&month={historicalDate.Month}&linkedUserId={unrelatedId}&linkedUserIds={unrelatedId}&userId={unrelatedId}&currency=EUR");

        response.EnsureSuccessStatusCode();
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("USD", body.GetProperty("currency").GetString());
        var totals = body.GetProperty("totals");
        Assert.Equal(100m, totals.GetProperty("income").GetDecimal());
        Assert.Equal(25m, totals.GetProperty("expenses").GetDecimal());
        Assert.Equal(75m, totals.GetProperty("surplus").GetDecimal());
        Assert.Equal(165m, totals.GetProperty("balance").GetDecimal());
        Assert.True(totals.GetProperty("balanceComplete").GetBoolean());
        var participants = body.GetProperty("participants").EnumerateArray().ToArray();
        Assert.Equal(new[] { masterId, linkedId }.Order(), participants.Select(item => item.GetProperty("userId").GetInt32()).Order());
        Assert.Equal(linkedId, Assert.Single(body.GetProperty("expenseCategories").EnumerateArray()).GetProperty("userId").GetInt32());
        var expenseBucket = Assert.Single(body.GetProperty("consolidatedExpenseCategories").EnumerateArray());
        Assert.Equal(familyCategoryId, expenseBucket.GetProperty("categoryId").GetInt32());
        Assert.Equal("Groceries", expenseBucket.GetProperty("name").GetString());
        Assert.Equal(25m, expenseBucket.GetProperty("amount").GetDecimal());
        var expenseParticipant = Assert.Single(expenseBucket.GetProperty("participants").EnumerateArray());
        Assert.Equal(linkedId, expenseParticipant.GetProperty("userId").GetInt32());
        Assert.Equal(25m, expenseParticipant.GetProperty("amount").GetDecimal());
        Assert.False(expenseParticipant.TryGetProperty("sourceCategories", out _));
        var incomeBucket = Assert.Single(body.GetProperty("consolidatedIncomeCategories").EnumerateArray());
        Assert.Equal(JsonValueKind.Null, incomeBucket.GetProperty("categoryId").ValueKind);
        var incomeParticipant = Assert.Single(incomeBucket.GetProperty("participants").EnumerateArray());
        Assert.Equal(masterId, incomeParticipant.GetProperty("userId").GetInt32());
        var incomeSource = Assert.Single(incomeParticipant.GetProperty("sourceCategories").EnumerateArray());
        Assert.Equal(masterCategory, incomeSource.GetProperty("categoryId").GetInt32());
        Assert.Equal(100m, incomeSource.GetProperty("amount").GetDecimal());
        Assert.Empty(body.GetProperty("missingRates").EnumerateArray());
        await AssertGenericNotFound(await linked.GetAsync("/api/reports/family"));
        await AssertGenericNotFound(await unrelated.GetAsync("/api/reports/family"));

        await using var scope = _factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<InExDbContext>();
        var link = await db.UserAccountLinks.SingleAsync(item => item.MasterUserId == masterId && item.LinkedUserId == linkedId);
        link.Status = UserAccountLinkStatus.Revoked;
        await db.SaveChangesAsync();
        await AssertGenericNotFound(await master.GetAsync("/api/reports/family"));
    }

    [Theory]
    [InlineData(UserAccountLinkStatus.Pending)]
    [InlineData(UserAccountLinkStatus.Rejected)]
    [InlineData(UserAccountLinkStatus.Revoked)]
    public async Task Family_NonActiveLinkDoesNotGrantAccess(UserAccountLinkStatus status)
    {
        var master = await CreateAuthenticatedClientAsync();
        var linked = await CreateAuthenticatedClientAsync();
        await AddLinkAsync(await GetCurrentUserIdAsync(master), await GetCurrentUserIdAsync(linked), status);
        await AssertGenericNotFound(await master.GetAsync("/api/reports/family"));
    }

    [Fact]
    public async Task CategoryReport_AuthenticatedRequestReturnsInternalTransferSummaryOutsideOrdinaryTotals()
    {
        var client = await CreateAuthenticatedClientAsync();
        int accountId = await CreateAccountAsync(client, "internal-transfer-report-account");
        int categoryId = await CreateCategoryAsync(client, "internal-transfer-report-category");
        DateTime today = DateTime.UtcNow.Date;
        await CreateTransactionAsync(client, accountId, categoryId, today, 100m);
        await CreateTransactionAsync(client, accountId, categoryId, today, -25m);
        await CreateInternalTransferAsync(client, accountId, today, 70m, "incoming");
        await CreateInternalTransferAsync(client, accountId, today, 30m, "outgoing");

        var response = await client.GetAsync($"/api/reports/category?filter=Start:{today:yyyy-MM-dd};End:{today:yyyy-MM-dd};");

        response.EnsureSuccessStatusCode();
        JsonElement metadata = (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("metadata");
        JsonElement internalTransfers = metadata.GetProperty("internalTransfers");
        Assert.Equal(100m, metadata.GetProperty("totalIncome").GetDecimal());
        Assert.Equal(25m, metadata.GetProperty("totalOutcome").GetDecimal());
        Assert.Equal(70m, internalTransfers.GetProperty("amountReceived").GetDecimal());
        Assert.Equal(30m, internalTransfers.GetProperty("amountSent").GetDecimal());
        Assert.Equal(40m, internalTransfers.GetProperty("netChange").GetDecimal());
        Assert.Equal(2, internalTransfers.GetProperty("transactionCount").GetInt32());
    }

    [Fact]
    public async Task NetWorth_AnonymousRequest_Returns401()
    {
        var client = _factory.CreateClient();

        var response = await client.GetAsync("/api/reports/net-worth?months=12");

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(61)]
    public async Task NetWorth_InvalidMonths_ReturnsValidationProblem(int months)
    {
        var client = await CreateAuthenticatedClientAsync();

        var response = await client.GetAsync($"/api/reports/net-worth?months={months}");

        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(422, body.GetProperty("status").GetInt32());
        Assert.True(body.TryGetProperty("errors", out JsonElement errors));
        Assert.True(errors.TryGetProperty("months", out _) || errors.TryGetProperty("Months", out _));
    }

    [Fact]
    public async Task NetWorth_AuthenticatedRequest_ReturnsMonthlyRows()
    {
        var client = await CreateAuthenticatedClientAsync();
        int accountId = await CreateAccountAsync(client, "net-worth-account");
        int categoryId = await CreateCategoryAsync(client, "net-worth-category");
        await CreateTransactionAsync(client, accountId, categoryId, DateTime.UtcNow.Date.AddDays(-2), 250m);

        var response = await client.GetAsync("/api/reports/net-worth?months=1");

        response.EnsureSuccessStatusCode();
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        var rows = body.GetProperty("data").EnumerateArray().ToList();

        Assert.Single(rows);
        Assert.Equal("USD", rows[0].GetProperty("currency").GetString());
        Assert.Equal(250m, rows[0].GetProperty("netWorth").GetDecimal());
        Assert.Matches(@"^\d{4}-\d{2}$", rows[0].GetProperty("month").GetString());
    }

    [Fact]
    public async Task Reports_ActiveMasterReadsLinkedDataWhileDefaultRemainsOwnScope()
    {
        var masterClient = await CreateAuthenticatedClientAsync();
        var linkedClient = await CreateAuthenticatedClientAsync();
        int masterId = await GetCurrentUserIdAsync(masterClient);
        int linkedId = await GetCurrentUserIdAsync(linkedClient);
        int masterAccountId = await CreateAccountAsync(masterClient, "master-report-account");
        int linkedAccountId = await CreateAccountAsync(linkedClient, "linked-report-account");
        int masterCategoryId = await CreateCategoryAsync(masterClient, "master-report-category");
        int linkedCategoryId = await CreateCategoryAsync(linkedClient, "linked-report-category");
        DateTime today = DateTime.UtcNow.Date;
        await CreateTransactionAsync(masterClient, masterAccountId, masterCategoryId, today, 100m);
        await CreateTransactionAsync(linkedClient, linkedAccountId, linkedCategoryId, today, 250m);
        await CreateInternalTransferAsync(masterClient, masterAccountId, today, 75m, "incoming");
        await CreateInternalTransferAsync(linkedClient, linkedAccountId, today, 70m, "incoming");
        await CreateInternalTransferAsync(linkedClient, linkedAccountId, today, 30m, "outgoing");
        await EnableTransferAccountingAsync(linkedClient);
        await AddLinkAsync(masterId, linkedId, UserAccountLinkStatus.Active);

        string filter = $"filter=Start:{today:yyyy-MM-dd};End:{today:yyyy-MM-dd};";
        var linkedCategoryResponse = await masterClient.GetAsync(
            $"/api/reports/category?{filter}&linkedUserId={linkedId}");
        var ownCategoryResponse = await masterClient.GetAsync($"/api/reports/category?{filter}");
        var linkedHistoryResponse = await masterClient.GetAsync(
            $"/api/reports/history/{today.Year}?currency=USD&linkedUserId={linkedId}");
        var linkedNetWorthResponse = await masterClient.GetAsync(
            $"/api/reports/net-worth?months=1&currency=USD&linkedUserId={linkedId}");

        linkedCategoryResponse.EnsureSuccessStatusCode();
        ownCategoryResponse.EnsureSuccessStatusCode();
        linkedHistoryResponse.EnsureSuccessStatusCode();
        linkedNetWorthResponse.EnsureSuccessStatusCode();

        JsonElement linkedCategory = await linkedCategoryResponse.Content.ReadFromJsonAsync<JsonElement>();
        JsonElement ownCategory = await ownCategoryResponse.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(250m, Assert.Single(linkedCategory.GetProperty("data").EnumerateArray()).GetProperty("value").GetDecimal());
        Assert.Equal(100m, Assert.Single(ownCategory.GetProperty("data").EnumerateArray()).GetProperty("value").GetDecimal());
        JsonElement linkedCategoryMetadata = linkedCategory.GetProperty("metadata");
        Assert.Equal(320m, linkedCategoryMetadata.GetProperty("totalIncome").GetDecimal());
        Assert.Equal(30m, linkedCategoryMetadata.GetProperty("totalOutcome").GetDecimal());
        Assert.Equal((int)InternalTransferAccountingMode.IncomeAndExpense,
            linkedCategoryMetadata.GetProperty("internalTransferAccountingMode").GetInt32());
        Assert.Equal(100m, ownCategory.GetProperty("metadata").GetProperty("totalIncome").GetDecimal());

        JsonElement history = await linkedHistoryResponse.Content.ReadFromJsonAsync<JsonElement>();
        JsonElement currentMonth = history.GetProperty("data").EnumerateArray()
            .Single(item => item.GetProperty("month").GetInt32() == today.Month);
        Assert.Equal(320m, currentMonth.GetProperty("income").GetDecimal());
        Assert.Equal(-30m, currentMonth.GetProperty("expense").GetDecimal());

        JsonElement netWorth = await linkedNetWorthResponse.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(290m, Assert.Single(netWorth.GetProperty("data").EnumerateArray())
            .GetProperty("netWorth").GetDecimal());
    }

    [Fact]
    public async Task History2024_UsesTheCachedRateAndReportsAnUnavailableArchivedRate()
    {
        using var client = await CreateAuthenticatedClientAsync();
        int userId = await GetCurrentUserIdAsync(client);
        var date = new DateTime(2024, 2, 29);
        var eur = new Currency { Key = "EUR", Name = "Euro" };
        await using var scope = _factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<InExDbContext>();
        db.Add(eur);
        db.Add(new ExchangeRate { Created = date, FromCode = "USD", ToCode = "EUR", Rate = 2m });
        await db.SaveChangesAsync();
        int accountId = await CreateAccountAsync(client, "history-2024-eur", eur.Id);
        int categoryId = await CreateCategoryAsync(client, "history-2024-category");
        await CreateTransactionAsync(client, accountId, categoryId, date, -120m);

        using var response = await client.GetAsync("/api/reports/history/2024?currency=USD");

        response.EnsureSuccessStatusCode();
        JsonElement[] months = (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("data").EnumerateArray().ToArray();
        Assert.Equal(12, months.Length);
        Assert.Equal(-60m, months[1].GetProperty("expense").GetDecimal());

        await CreateTransactionAsync(client, accountId, categoryId, date.AddDays(1), -80m);
        var account = await db.Set<Account>().SingleAsync(item => item.Id == accountId && item.UserId == userId);
        account.IsEnabled = false;
        await db.SaveChangesAsync();

        using var incomplete = await client.GetAsync("/api/reports/history/2024?currency=USD");

        Assert.Equal(HttpStatusCode.UnprocessableEntity, incomplete.StatusCode);
        Assert.Equal("incomplete-cash-flow-data", (await incomplete.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("rule").GetString());
    }

    [Theory]
    [InlineData(UserAccountLinkStatus.Pending)]
    [InlineData(UserAccountLinkStatus.Rejected)]
    [InlineData(UserAccountLinkStatus.Revoked)]
    public async Task LinkedReports_NonActiveRelationshipReturnsGenericNotFound(UserAccountLinkStatus status)
    {
        var masterClient = await CreateAuthenticatedClientAsync();
        var linkedClient = await CreateAuthenticatedClientAsync();
        int masterId = await GetCurrentUserIdAsync(masterClient);
        int linkedId = await GetCurrentUserIdAsync(linkedClient);
        await AddLinkAsync(masterId, linkedId, status);

        await ProblemDetailsAssertions.AssertNotFoundProblemAsync(await masterClient.GetAsync(
            $"/api/reports/category?linkedUserId={linkedId}"));
        await ProblemDetailsAssertions.AssertNotFoundProblemAsync(await masterClient.GetAsync(
            $"/api/reports/history/{DateTime.UtcNow.Year}?linkedUserId={linkedId}"));
        await ProblemDetailsAssertions.AssertNotFoundProblemAsync(await masterClient.GetAsync(
            $"/api/reports/net-worth?months=1&linkedUserId={linkedId}"));
        await ProblemDetailsAssertions.AssertNotFoundProblemAsync(await masterClient.GetAsync(
            $"/api/reports/monthly-pdf?linkedUserId={linkedId}"));
    }

    [Fact]
    public async Task LinkedReports_RevocationBlocksTheNextRequest()
    {
        var masterClient = await CreateAuthenticatedClientAsync();
        var linkedClient = await CreateAuthenticatedClientAsync();
        int masterId = await GetCurrentUserIdAsync(masterClient);
        int linkedId = await GetCurrentUserIdAsync(linkedClient);
        await AddLinkAsync(masterId, linkedId, UserAccountLinkStatus.Active);

        Assert.Equal(HttpStatusCode.OK, (await masterClient.GetAsync(
            $"/api/reports/category?linkedUserId={linkedId}")).StatusCode);

        await using (var scope = _factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<InExDbContext>();
            UserAccountLink link = await db.UserAccountLinks.SingleAsync(candidate =>
                candidate.MasterUserId == masterId && candidate.LinkedUserId == linkedId);
            link.Status = UserAccountLinkStatus.Revoked;
            link.RevokedAt = DateTime.UtcNow;
            await db.SaveChangesAsync();
        }

        await ProblemDetailsAssertions.AssertNotFoundProblemAsync(await masterClient.GetAsync(
            $"/api/reports/category?linkedUserId={linkedId}"));
    }

    [Fact]
    public async Task MonthlyPdf_AnonymousRequest_Returns401()
    {
        var client = _factory.CreateClient();

        var response = await client.GetAsync("/api/reports/monthly-pdf?year=2026&month=5");

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task MonthlyPdf_AuthenticatedRequest_ReturnsDownloadablePdf()
    {
        var client = await CreateAuthenticatedClientAsync();
        int accountId = await CreateAccountAsync(client, "monthly-pdf-account");
        int categoryId = await CreateCategoryAsync(client, "monthly-pdf-category");
        DateTime currentMonth = new(DateTime.UtcNow.Year, DateTime.UtcNow.Month, 1);
        await CreateTransactionAsync(client, accountId, categoryId, currentMonth.AddDays(1), 300m);
        await CreateTransactionAsync(client, accountId, categoryId, currentMonth.AddDays(2), -85m);

        var response = await client.GetAsync($"/api/reports/monthly-pdf?year={currentMonth.Year}&month={currentMonth.Month}");

        response.EnsureSuccessStatusCode();
        Assert.Equal("application/pdf", response.Content.Headers.ContentType?.MediaType);
        Assert.Contains("attachment", response.Content.Headers.ContentDisposition?.DispositionType ?? string.Empty, StringComparison.OrdinalIgnoreCase);
        byte[] content = await response.Content.ReadAsByteArrayAsync();
        Assert.True(content.Length > 4);
        Assert.Equal("%PDF", System.Text.Encoding.ASCII.GetString(content, 0, 4));
    }

    [Fact]
    public async Task MonthlyPdf_OnlyAnActiveMasterCanSelectALinkedUser()
    {
        var masterClient = await CreateAuthenticatedClientAsync();
        var linkedClient = await CreateAuthenticatedClientAsync();
        var observerClient = await CreateAuthenticatedClientAsync();
        int masterId = await GetCurrentUserIdAsync(masterClient);
        int linkedId = await GetCurrentUserIdAsync(linkedClient);
        int observerId = await GetCurrentUserIdAsync(observerClient);

        await using (var scope = _factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<InExDbContext>();
            db.UserAccountLinks.Add(new UserAccountLink
            {
                MasterUserId = masterId,
                LinkedUserId = linkedId,
                Status = UserAccountLinkStatus.Active,
                CreatedAt = DateTime.UtcNow,
                AcceptedAt = DateTime.UtcNow,
            });
            await db.SaveChangesAsync();
        }

        string period = $"year={DateTime.UtcNow.Year}&month={DateTime.UtcNow.Month}";
        var validResponse = await masterClient.GetAsync($"/api/reports/monthly-pdf?{period}&linkedUserIds={linkedId}");
        var observerResponse = await masterClient.GetAsync($"/api/reports/monthly-pdf?{period}&linkedUserIds={observerId}");
        var reverseResponse = await linkedClient.GetAsync($"/api/reports/monthly-pdf?{period}&linkedUserIds={masterId}");

        Assert.Equal(HttpStatusCode.OK, validResponse.StatusCode);
        Assert.Equal("application/pdf", validResponse.Content.Headers.ContentType?.MediaType);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, observerResponse.StatusCode);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, reverseResponse.StatusCode);
    }

    [Fact]
    public async Task MonthlyPdf_LinkedViewUsesLinkedAccountsAndRejectsMixedModes()
    {
        var masterClient = await CreateAuthenticatedClientAsync();
        var linkedClient = await CreateAuthenticatedClientAsync();
        int masterId = await GetCurrentUserIdAsync(masterClient);
        int linkedId = await GetCurrentUserIdAsync(linkedClient);
        int masterAccountId = await CreateAccountAsync(masterClient, "master-pdf-view-account");
        int linkedAccountId = await CreateAccountAsync(linkedClient, "linked-pdf-view-account");
        await AddLinkAsync(masterId, linkedId, UserAccountLinkStatus.Active);
        string period = $"year={DateTime.UtcNow.Year}&month={DateTime.UtcNow.Month}";

        var linkedAccountResponse = await masterClient.GetAsync(
            $"/api/reports/monthly-pdf?{period}&linkedUserId={linkedId}&accountIds={linkedAccountId}");
        var unavailableAccountResponse = await masterClient.GetAsync(
            $"/api/reports/monthly-pdf?{period}&linkedUserId={linkedId}&accountIds={masterAccountId}");
        var mixedModesResponse = await masterClient.GetAsync(
            $"/api/reports/monthly-pdf?{period}&linkedUserId={linkedId}&linkedUserIds={linkedId}");
        var ownAccountResponse = await masterClient.GetAsync(
            $"/api/reports/monthly-pdf?{period}&accountIds={masterAccountId}");

        Assert.Equal(HttpStatusCode.OK, linkedAccountResponse.StatusCode);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, unavailableAccountResponse.StatusCode);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, mixedModesResponse.StatusCode);
        Assert.Equal("application/problem+json", mixedModesResponse.Content.Headers.ContentType?.MediaType);
        Assert.Equal(HttpStatusCode.OK, ownAccountResponse.StatusCode);
    }

    [Theory]
    [InlineData(1)]
    [InlineData(9999)]
    public async Task MonthlyPdf_InvalidYear_ReturnsValidationProblem(int year)
    {
        var client = await CreateAuthenticatedClientAsync();

        var response = await client.GetAsync($"/api/reports/monthly-pdf?year={year}&month=5");

        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
    }

    private static async Task AssertGenericNotFound(HttpResponseMessage response)
    {
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(404, body.GetProperty("status").GetInt32());
    }

    private Task<HttpClient> CreateAuthenticatedClientAsync() =>
        _factory.CreateAuthenticatedClientAsync(
            email: $"{Guid.NewGuid()}@example.com",
            username: $"user-{Guid.NewGuid():N}");

    private static async Task<int> GetCurrentUserIdAsync(HttpClient client)
    {
        var body = await (await client.GetAsync("/api/auth/me")).Content.ReadFromJsonAsync<JsonElement>();
        return body.GetProperty("id").GetInt32();
    }

    private static async Task EnableTransferAccountingAsync(HttpClient client)
    {
        using var profile = await client.GetAsync("/api/auth/me");
        profile.EnsureSuccessStatusCode();
        JsonElement user = await profile.Content.ReadFromJsonAsync<JsonElement>();
        using var response = await client.PutAsJsonAsync("/api/auth/me", new
        {
            username = user.GetProperty("username").GetString(),
            currencyId = user.GetProperty("currencyId").GetInt32(),
            internalTransferAccountingMode = InternalTransferAccountingMode.IncomeAndExpense,
        });
        response.EnsureSuccessStatusCode();
    }

    private async Task AddLinkAsync(int masterId, int linkedId, UserAccountLinkStatus status)
    {
        await using var scope = _factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<InExDbContext>();
        db.UserAccountLinks.Add(new UserAccountLink
        {
            MasterUserId = masterId,
            LinkedUserId = linkedId,
            Status = status,
            CreatedAt = DateTime.UtcNow,
            AcceptedAt = status == UserAccountLinkStatus.Active ? DateTime.UtcNow : null,
            RevokedAt = status == UserAccountLinkStatus.Revoked ? DateTime.UtcNow : null,
        });
        await db.SaveChangesAsync();
    }

    private static async Task<int> CreateAccountAsync(HttpClient client, string key, int currencyId = 1)
    {
        var response = await client.PostAsJsonAsync("/api/accounts", new
        {
            key,
            name = key,
            currencyId,
            isEnabled = true,
        });
        response.EnsureSuccessStatusCode();

        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        return body.GetProperty("id").GetInt32();
    }

    private static async Task<int> CreateCategoryAsync(HttpClient client, string key)
    {
        var response = await client.PostAsJsonAsync("/api/categories", new
        {
            key,
            name = key,
            isEnabled = true,
            isSystem = false,
        });
        response.EnsureSuccessStatusCode();

        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        return body.GetProperty("id").GetInt32();
    }

    private static async Task CreateTransactionAsync(HttpClient client, int accountId, int categoryId, DateTime created, decimal amount)
    {
        var response = await client.PostAsJsonAsync("/api/transactions", new
        {
            accountId,
            categoryId,
            created,
            amount,
            comment = "report expense",
        });
        response.EnsureSuccessStatusCode();
    }

    private static async Task CreateInternalTransferAsync(HttpClient client, int accountId, DateTime created, decimal amount, string direction)
    {
        var response = await client.PostAsJsonAsync("/api/transactions/internal-transfer", new
        {
            accountId,
            created,
            amount,
            direction,
            comment = "household transfer",
        });
        response.EnsureSuccessStatusCode();
    }
}
