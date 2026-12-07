using inex.Services.Models.Records.Data;
using inex.Services.Models.Records.ExchangeRate;
using System;
using System.Threading.Tasks;

namespace inex.Services.Services.Base;

public interface IExchangeRateService
{
    Task<ListResponse<ExchangeRateResponse>> Get(int userId, DateTime date, string baseCurrency = "", CancellationToken ct = default);
    Task<ListResponse<ExchangeRateResponse>> Get(int userId, DateTime start, DateTime end, string baseCurrency = "", CancellationToken ct = default);
    Task<ListResponse<ExchangeRateResponse>> GetCached(int userId, DateTime start, DateTime end, string baseCurrency = "", CancellationToken ct = default);
    Task<ListResponse<ExchangeRateResponse>> GetCachedForCategoryReport(int userId, DateTime start, DateTime end,
        string baseCurrency, CancellationToken ct = default);
    Task<ListResponse<ExchangeRateResponse>> GetForDates(int userId, IReadOnlyCollection<(DateTime Date, string Currency)> requiredRates, string baseCurrency, CancellationToken ct = default);
}
