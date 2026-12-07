import { configureStore } from "@reduxjs/toolkit";
import { waitFor } from "@testing-library/react";
import type { AxiosError, AxiosRequestConfig, AxiosResponse } from "axios";
import dayjs from "dayjs";
import { vi } from "vitest";

import apiClient from "../../../utils/apiClient";
import linkedAccountSlice, { linkedAccountActions } from "../../linkedAccount/linked-account-slice";
import {
  transactionsApi,
  invalidatePersonalTransactionAnalytics,
  refreshObservedInternalTransferPostings,
  normalizeTransactionFilterParams,
  type GetTransactionsArgs,
  type TransactionSummaryResult,
  type TransactionsPagedResult,
} from "../transactions-api";

vi.mock("../../../utils/apiClient", () => ({
  default: vi.fn(),
}));

const mockApiClient = vi.mocked(apiClient);

const emptyFilter = {
  accountIds: [],
  categoryIds: [],
  tags: [],
  refs: [],
  range: [],
};

const args: GetTransactionsArgs = {
  pageSize: 25,
  page: 1,
  filter: emptyFilter,
};

const fixture: TransactionsPagedResult = {
  data: [
    {
      id: 1,
      accountId: 2,
      categoryId: 3,
      amount: -42,
      comment: "Lunch",
      created: "2026-06-02",
      tags: ["food"],
      refs: [],
      accountCurrency: "USD",
    },
  ],
  metadata: { totalItems: 1 },
};

const updatedFixture: TransactionsPagedResult = {
  data: [
    ...fixture.data,
    {
      id: 2,
      accountId: 2,
      categoryId: 3,
      amount: -12,
      comment: "Coffee",
      created: "2026-06-02",
      tags: [],
      refs: [],
      accountCurrency: "USD",
    },
  ],
  metadata: { totalItems: 2 },
};

const summaryFixture: TransactionSummaryResult = {
  totalCount: 2,
  typeCounts: {
    all: 2,
    income: 1,
    expense: 1,
    transfer: 0,
    internalTransfer: 0, correction: 0,
  },
  viewTypeCounts: {
    all: 2,
    income: 1,
    expense: 1,
    transfer: 0,
    internalTransfer: 0, correction: 0,
  },
  currencySummaries: [
    {
      currency: "USD",
      income: 100,
      expense: -42,
      net: 58,
    },
  ],
  baseCurrency: "USD",
  currentScope: {
    totalCount: 2,
    typeCounts: { all: 2, income: 1, expense: 1, transfer: 0, internalTransfer: 0, correction: 0 },
    period: { startDate: "2026-06-01T00:00:00", endDate: "2026-06-30T23:59:59" },
    cashFlowBuckets: [
      { date: "2026-06-05T00:00:00", currency: "USD", income: 100, expense: -42, recordCount: 2 },
    ],
  },
  previousScope: null,
};

function createTestStore() {
  return configureStore({
    reducer: {
      linkedAccount: linkedAccountSlice.reducer,
      [transactionsApi.reducerPath]: transactionsApi.reducer,
    },
    middleware: (getDefaultMiddleware) =>
      getDefaultMiddleware().concat(transactionsApi.middleware),
  });
}

function axiosResponse<T>(data: T): Pick<AxiosResponse<T>, "data"> {
  return { data };
}

describe("transactionsApi", () => {
  beforeEach(() => {
    mockApiClient.mockReset();
  });

  it("normalizes an omitted filter without throwing so the ledger request can start", () => {
    expect(normalizeTransactionFilterParams(undefined)).toEqual({
      ...emptyFilter,
      type: "all",
      search: "",
    });
  });

  it("posts a correction through the authenticated client without a category or recipient", async () => {
    const store = createTestStore();
    mockApiClient.mockResolvedValue(axiosResponse(undefined));
    const body = { accountId: 2, amount: 25, comment: "Cash recount", created: "2026-10-22", direction: "decrease" as const };
    await store.dispatch(transactionsApi.endpoints.createCorrection.initiate(body));
    expect(mockApiClient).toHaveBeenCalledWith(expect.objectContaining({ url: "/transactions/correction", method: "post", data: body }));
  });

  it("posts an internal transfer with its explicit direction", async () => {
    const store = createTestStore();
    mockApiClient.mockResolvedValue(axiosResponse(undefined));

    await store.dispatch(
      transactionsApi.endpoints.createInternalTransfer.initiate({
        accountId: 2,
        amount: 25,
        comment: "Sent to household",
        created: "2026-06-02",
        direction: "outgoing",
      }),
    );

    expect(mockApiClient).toHaveBeenCalledWith({
      url: "/transactions/internal-transfer",
      method: "post",
      data: {
        accountId: 2,
        amount: 25,
        comment: "Sent to household",
        created: "2026-06-02",
        direction: "outgoing",
      },
      params: undefined,
      signal: expect.any(AbortSignal),
    });
  });

  it("getTransactions: successful fetch caches result", async () => {
    const store = createTestStore();
    mockApiClient.mockResolvedValue(axiosResponse(fixture));

    const result = await store.dispatch(transactionsApi.endpoints.getTransactions.initiate(args));
    const cached = transactionsApi.endpoints.getTransactions.select(args)(store.getState());

    expect(result.data?.data).toEqual(fixture.data);
    expect(cached.data).toEqual(fixture);
    expect(mockApiClient).toHaveBeenCalledTimes(1);
    expect(mockApiClient).toHaveBeenCalledWith({
      url: "/transactions?mode=active&pageSize=25&page=1",
      method: "get",
      data: undefined,
      params: undefined,
      signal: expect.any(AbortSignal),
    });
  });

  it("scopes linked list and summary requests and keeps their caches separate from self-view", async () => {
    const store = createTestStore();
    mockApiClient.mockResolvedValue(axiosResponse(fixture));
    const linkedArgs = { ...args, linkedUserId: 2 };

    await store.dispatch(transactionsApi.endpoints.getTransactions.initiate(args));
    await store.dispatch(transactionsApi.endpoints.getTransactions.initiate(linkedArgs));
    await store.dispatch(transactionsApi.endpoints.getTransactionsSummary.initiate({
      filter: emptyFilter,
      linkedUserId: 2,
    }));

    expect(mockApiClient).toHaveBeenNthCalledWith(2, expect.objectContaining({
      url: "/transactions?mode=active&pageSize=25&page=1&linkedUserId=2",
    }));
    expect(mockApiClient).toHaveBeenNthCalledWith(3, expect.objectContaining({
      url: "/transactions/summary?mode=active&linkedUserId=2",
    }));
    expect(transactionsApi.endpoints.getTransactions.select(args)(store.getState()).data).toEqual(fixture);
    expect(transactionsApi.endpoints.getTransactions.select(linkedArgs)(store.getState()).data).toEqual(fixture);
  });

  it("clears the selected linked workspace when a scoped transaction read is revoked", async () => {
    const store = createTestStore();
    store.dispatch(linkedAccountActions.beginLoading(1));
    store.dispatch(linkedAccountActions.setLinkState({
      userId: 1,
      linkState: {
        state: "master",
        masterAccount: null,
        linkedAccounts: [{ id: 2, username: "linked", email: null, baseCurrency: "PLN" }],
      },
    }));
    store.dispatch(linkedAccountActions.selectLinkedUser(2));
    mockApiClient.mockRejectedValue({
      response: { status: 404, data: { message: "Not found" } },
      message: "Not found",
    } as AxiosError);

    await store.dispatch(transactionsApi.endpoints.getTransactions.initiate({ ...args, linkedUserId: 2 }));

    expect(store.getState().linkedAccount.selectedLinkedUserId).toBeNull();
    expect(store.getState().linkedAccount.unavailable).toBe(true);
  });

  it("serializes transaction range filters with times so final-day activity is included", async () => {
    const store = createTestStore();
    mockApiClient.mockResolvedValue(axiosResponse(fixture));

    await store.dispatch(
      transactionsApi.endpoints.getTransactions.initiate({
        pageSize: 25,
        page: 1,
        filter: {
          ...emptyFilter,
          range: [
            dayjs("2026-06-01T00:00:00").unix(),
            dayjs("2026-06-30T23:59:59").unix(),
          ],
        },
      }),
    );

    expect(mockApiClient).toHaveBeenCalledWith({
      url: "/transactions?mode=active&pageSize=25&page=1&startDate=2026-06-01T00%3A00%3A00&endDate=2026-06-30T23%3A59%3A59",
      method: "get",
      data: undefined,
      params: undefined,
      signal: expect.any(AbortSignal),
    });
  });

  it("getTransactionsSummary: serializes the same filters without pagination", async () => {
    const store = createTestStore();
    mockApiClient.mockResolvedValue(axiosResponse(summaryFixture));

    await store.dispatch(
      transactionsApi.endpoints.getTransactionsSummary.initiate({
        accountIds: [10],
        categoryIds: [20],
        tags: ["food"],
        refs: ["alice"],
        range: [
          dayjs("2026-06-01T00:00:00").unix(),
          dayjs("2026-06-30T23:59:59").unix(),
        ],
      }),
    );

    expect(mockApiClient).toHaveBeenCalledWith({
      url: "/transactions/summary?mode=active&accountId=10&categoryId=20&tag=food&ref=alice&startDate=2026-06-01T00%3A00%3A00&endDate=2026-06-30T23%3A59%3A59",
      method: "get",
      data: undefined,
      params: undefined,
      signal: expect.any(AbortSignal),
    });
  });

  it("serializes normalized Type and Search for both list and summary", async () => {
    const store = createTestStore();
    mockApiClient.mockResolvedValue(axiosResponse(fixture));
    const filter = { ...emptyFilter, type: "expense" as const, search: "  groceries  " };

    await store.dispatch(transactionsApi.endpoints.getTransactions.initiate({ pageSize: 25, page: 1, filter }));
    await store.dispatch(transactionsApi.endpoints.getTransactionsSummary.initiate(filter));

    expect(mockApiClient).toHaveBeenNthCalledWith(1, expect.objectContaining({
      url: "/transactions?mode=active&pageSize=25&page=1&type=expense&search=groceries",
    }));
    expect(mockApiClient).toHaveBeenNthCalledWith(2, expect.objectContaining({
      url: "/transactions/summary?mode=active&type=expense&search=groceries",
    }));
  });

  it("keeps analytical direction and a report's cutoff identical for the list and summary", async () => {
    const store = createTestStore();
    mockApiClient.mockResolvedValue(axiosResponse(fixture));
    const filter = {
      ...emptyFilter,
      analyticalFlow: "expense" as const,
      activityMode: "all" as const,
      accountIds: [9],
      categoryIds: [7],
      range: [dayjs("2026-06-01").unix(), dayjs("2026-06-30").endOf("day").unix()],
      reportEndAtStartOfDay: true,
      reportCurrency: "EUR",
      reportOwnerId: 2,
    };

    await store.dispatch(transactionsApi.endpoints.getTransactions.initiate({ ...args, filter, linkedUserId: 2, sessionUserId: 1 }));
    await store.dispatch(transactionsApi.endpoints.getTransactionsSummary.initiate({
      filter, linkedUserId: 2, sessionUserId: 1, includeCategories: true,
      referenceRange: [dayjs("2026-05-01").unix(), dayjs("2026-05-31").endOf("day").unix()],
    }));

    const calls = mockApiClient.mock.calls.map(([request]) => new URL((request as AxiosRequestConfig).url!, "https://example.test").searchParams);
    for (const params of calls) {
      expect(Object.fromEntries(params)).toMatchObject({
        mode: "all", linkedUserId: "2", accountId: "9", categoryId: "7",
        startDate: "2026-06-01T00:00:00", endDate: "2026-06-30T00:00:00", analyticalFlow: "expense",
      });
      expect(params.has("type")).toBe(false);
      expect(params.has("reportCurrency")).toBe(false);
    }
    expect(Object.fromEntries(calls[1])).toMatchObject({
      includeCategories: "true", referenceStartDate: "2026-05-01T00:00:00", referenceEndDate: "2026-05-31T23:59:59",
    });
  });

  it("refreshes the owner's analytical journal entries and summary without invalidating physical lists or another owner", async () => {
    const store = createTestStore();
    mockApiClient.mockResolvedValue(axiosResponse(fixture));
    const ownAnalytical = { ...args, sessionUserId: 1, filter: { ...emptyFilter, analyticalFlow: "income" as const } };
    const ownSummary = { filter: emptyFilter, sessionUserId: 1 };
    const physical = { ...args, sessionUserId: 1 };
    const linkedSummary = { ...ownSummary, linkedUserId: 2 };

    const subscriptions = [
      store.dispatch(transactionsApi.endpoints.getTransactions.initiate(ownAnalytical)),
      store.dispatch(transactionsApi.endpoints.getTransactionsSummary.initiate(ownSummary)),
      store.dispatch(transactionsApi.endpoints.getTransactions.initiate(physical)),
      store.dispatch(transactionsApi.endpoints.getTransactionsSummary.initiate(linkedSummary)),
    ];
    await Promise.all(subscriptions);
    mockApiClient.mockClear();

    invalidatePersonalTransactionAnalytics(store.dispatch, 1);

    await waitFor(() => expect(mockApiClient).toHaveBeenCalledTimes(2));
    expect(mockApiClient).toHaveBeenCalledWith(expect.objectContaining({ url: expect.stringContaining("analyticalFlow=income") }));
    expect(mockApiClient).toHaveBeenCalledWith(expect.objectContaining({ url: "/transactions/summary?mode=active" }));
    subscriptions.forEach(subscription => subscription.unsubscribe());
  });

  it("omits blank Search and the all Type from transaction query parameters", async () => {
    const store = createTestStore();
    mockApiClient.mockResolvedValue(axiosResponse(fixture));

    await store.dispatch(transactionsApi.endpoints.getTransactions.initiate({
      pageSize: 25,
      page: 1,
      filter: { ...emptyFilter, type: "all", search: "   " },
    }));

    expect(mockApiClient).toHaveBeenCalledWith(expect.objectContaining({
      url: "/transactions?mode=active&pageSize=25&page=1",
    }));
  });

  it("shares a cache entry for equivalent normalized Type and Search filters", async () => {
    const store = createTestStore();
    mockApiClient.mockResolvedValue(axiosResponse(fixture));
    const firstArgs = {
      pageSize: 25,
      page: 1,
      filter: { ...emptyFilter, type: "expense" as const, search: "  groceries  " },
    };
    const equivalentArgs = {
      pageSize: 25,
      page: 1,
      filter: { ...emptyFilter, type: "expense" as const, search: "groceries" },
    };

    await store.dispatch(transactionsApi.endpoints.getTransactions.initiate(firstArgs));
    await store.dispatch(transactionsApi.endpoints.getTransactions.initiate(equivalentArgs));

    expect(mockApiClient).toHaveBeenCalledTimes(1);
    expect(transactionsApi.endpoints.getTransactions.select(equivalentArgs)(store.getState()).data).toEqual(fixture);
  });

  it("cache invalidation on mutation triggers refetch", async () => {
    const store = createTestStore();
    mockApiClient.mockImplementation(async (config) => {
      const request = config as AxiosRequestConfig;
      if (request.method === "post") {
        return axiosResponse(undefined);
      }

      const listResponse = mockApiClient.mock.calls.length >= 3 ? updatedFixture : fixture;
      return axiosResponse(listResponse);
    });

    store.dispatch(transactionsApi.endpoints.getTransactions.initiate(args));

    await waitFor(() => {
      expect(transactionsApi.endpoints.getTransactions.select(args)(store.getState()).data).toEqual(fixture);
    });

    await store.dispatch(
      transactionsApi.endpoints.createTransaction.initiate({
        accountId: 2,
        categoryId: 3,
        amount: -12,
        comment: "Coffee",
        created: "2026-06-02",
      }),
    );

    await waitFor(() => {
      expect(mockApiClient).toHaveBeenCalledTimes(3);
      expect(transactionsApi.endpoints.getTransactions.select(args)(store.getState()).data).toEqual(updatedFixture);
    });
  });

  it("cache invalidation on transaction update refreshes the subscribed ledger query", async () => {
    const store = createTestStore();
    mockApiClient.mockImplementation(async (config) => {
      const request = config as AxiosRequestConfig;
      if (request.method === "put") {
        return axiosResponse(undefined);
      }

      const listResponse = mockApiClient.mock.calls.length >= 3 ? updatedFixture : fixture;
      return axiosResponse(listResponse);
    });

    store.dispatch(transactionsApi.endpoints.getTransactions.initiate(args));

    await waitFor(() => {
      expect(transactionsApi.endpoints.getTransactions.select(args)(store.getState()).data).toEqual(fixture);
    });

    await store.dispatch(
      transactionsApi.endpoints.updateTransaction.initiate({
        id: 1,
        accountId: 2,
        categoryId: 3,
        amount: -52,
        comment: "Updated lunch",
        created: "2026-06-02",
      }),
    );

    await waitFor(() => {
      expect(mockApiClient).toHaveBeenCalledTimes(3);
      expect(transactionsApi.endpoints.getTransactions.select(args)(store.getState()).data).toEqual(updatedFixture);
    });
  });

  it("cache invalidation on mutation refreshes subscribed summary data", async () => {
    const store = createTestStore();
    const updatedSummary: TransactionSummaryResult = {
      ...summaryFixture,
      totalCount: 3,
      typeCounts: { ...summaryFixture.typeCounts, all: 3, expense: 2 },
      currencySummaries: [
        { currency: "USD", income: 100, expense: -54, net: 46 },
      ],
    };
    mockApiClient.mockImplementation(async (config) => {
      const request = config as AxiosRequestConfig;
      if (request.method === "post") {
        return axiosResponse(undefined);
      }

      const summaryResponse = mockApiClient.mock.calls.length >= 3 ? updatedSummary : summaryFixture;
      return axiosResponse(summaryResponse);
    });

    store.dispatch(transactionsApi.endpoints.getTransactionsSummary.initiate(emptyFilter));

    await waitFor(() => {
      expect(transactionsApi.endpoints.getTransactionsSummary.select(emptyFilter)(store.getState()).data).toEqual(summaryFixture);
    });

    await store.dispatch(
      transactionsApi.endpoints.createTransaction.initiate({
        accountId: 2,
        categoryId: 3,
        amount: -12,
        comment: "Coffee",
        created: "2026-06-02",
      }),
    );

    await waitFor(() => {
      expect(mockApiClient).toHaveBeenCalledTimes(3);
      expect(transactionsApi.endpoints.getTransactionsSummary.select(emptyFilter)(store.getState()).data).toEqual(updatedSummary);
    });
  });

  it("API error propagates to isError state", async () => {
    const store = createTestStore();
    const error = {
      response: { status: 500, data: { message: "Server error" } },
      message: "Server error",
    } as AxiosError;
    mockApiClient.mockRejectedValue(error);

    await store.dispatch(transactionsApi.endpoints.getTransactions.initiate(args));
    const cached = transactionsApi.endpoints.getTransactions.select(args)(store.getState());

    expect(cached.isError).toBe(true);
    expect(cached.error).toMatchObject({ status: 500 });
  });
  it("uses additive request endpoints without linked workspace mutation parameters", async () => {
    const store = createTestStore(); mockApiClient.mockResolvedValue(axiosResponse({}));
    const body = { accountId: 2, amount: 20, comment: "Original", created: "2026-10-01", direction: "outgoing" as const, linkedUserId: 3, submissionKey: "30337e48-6031-400d-8561-bcfb9f1839b7" };
    await store.dispatch(transactionsApi.endpoints.createLinkedInternalTransfer.initiate(body));
    expect(mockApiClient).toHaveBeenLastCalledWith(expect.objectContaining({ url: "/internal-transfer-requests", method: "post", data: body }));
    await store.dispatch(transactionsApi.endpoints.decideInternalTransfer.initiate({ id: 10, decision: "accept", accountId: 2 }));
    expect(mockApiClient).toHaveBeenLastCalledWith(expect.objectContaining({ url: "/internal-transfer-requests/10/accept", method: "post", data: { accountId: 2 } }));
    await store.dispatch(transactionsApi.endpoints.getInternalTransferRequests.initiate({ userId: 1, page: 2 }));
    expect(mockApiClient).toHaveBeenLastCalledWith(expect.objectContaining({ url: "/internal-transfer-requests?page=2&pageSize=10" }));
  });

  it("does not expose another authenticated user's cached request page", async () => {
    const store = createTestStore();
    const firstArgs = { userId: 1, page: 1 }; const secondArgs = { userId: 2, page: 1 };
    mockApiClient.mockResolvedValueOnce(axiosResponse({ data: [{ id: 10, comment: "Private original" }], totalItems: 1, totalPending: 1, page: 1, pageSize: 10 }));
    await store.dispatch(transactionsApi.endpoints.getInternalTransferRequests.initiate(firstArgs));
    expect(transactionsApi.endpoints.getInternalTransferRequests.select(firstArgs)(store.getState()).data?.data[0].comment).toBe("Private original");
    let resolveNext: (value: Pick<AxiosResponse, "data">) => void = () => {};
    mockApiClient.mockImplementationOnce(() => new Promise(resolve => { resolveNext = resolve; }));
    const next = store.dispatch(transactionsApi.endpoints.getInternalTransferRequests.initiate(secondArgs));
    expect(transactionsApi.endpoints.getInternalTransferRequests.select(secondArgs)(store.getState()).data).toBeUndefined();
    resolveNext(axiosResponse({ data: [], totalItems: 0, totalPending: 0, page: 1, pageSize: 10 })); await next;
    expect(transactionsApi.endpoints.getInternalTransferRequests.select(secondArgs)(store.getState()).data?.data).toEqual([]);
    expect(mockApiClient.mock.calls.map(call => (call[0] as unknown as AxiosRequestConfig).url)).toEqual(["/internal-transfer-requests?page=1&pageSize=10", "/internal-transfer-requests?page=1&pageSize=10"]);
  });
  it("refreshes booked ledger and all dependent caches for an observed remote posting", async () => {
    const store = createTestStore(); mockApiClient.mockResolvedValueOnce(axiosResponse(fixture));
    await store.dispatch(transactionsApi.endpoints.getTransactions.initiate(args));
    mockApiClient.mockResolvedValue(axiosResponse(updatedFixture));
    const dispatch = vi.spyOn(store, "dispatch"); refreshObservedInternalTransferPostings(store.dispatch);
    await waitFor(() => expect(transactionsApi.endpoints.getTransactions.select(args)(store.getState()).data).toEqual(updatedFixture));
    expect(dispatch.mock.calls.map(call => typeof call[0] === "object" && call[0] !== null && "type" in call[0] ? call[0].type : undefined)).toEqual(expect.arrayContaining([
      "transactionsApi/invalidateTags", "accountsApi/invalidateTags", "budgetReportApi/invalidateTags", "reportApi/invalidateTags",
    ]));
  });

});
