import type { AnyAction, ThunkDispatch } from "@reduxjs/toolkit";
import { createApi } from "@reduxjs/toolkit/query/react";
import dayjs from "dayjs";

import { TransactionResponse } from "../../model/Transaction/TransactionResponse";
import axiosBaseQuery from "../axiosBaseQuery";
import { accountsApi } from "../accounts/accounts-api";
import { budgetReportApi } from "../budgetReport/budgetReport-api";
import { reportApi } from "../report/report-api";
import { normalizeTransactionFilter, type NormalizedTransactionFilter, type TransactionFilter } from "./transactions-slice";

export type TransactionFilterParams = TransactionFilter;

export interface CommentSuggestionsArgs {
  userId: number;
  type: "tag" | "ref";
  query: string;
}
export interface CommentSuggestionsResponse { suggestions: string[] }

export interface GetTransactionsArgs {
  pageSize: number;
  page: number;
  filter: TransactionFilterParams;
  linkedUserId?: number | null;
  sessionUserId?: number;
}

export type GetTransactionsSummaryArgs = TransactionFilterParams | {
  filter: TransactionFilterParams;
  linkedUserId?: number | null;
  sessionUserId?: number;
  includeCategories?: boolean;
  referenceRange?: number[];
};

export interface TransactionsPagedResult {
  data: TransactionResponse[];
  metadata: { totalItems: number };
}

export interface TransactionTypeCounts {
  all: number;
  income: number;
  expense: number;
  transfer: number;
  internalTransfer: number;
  correction: number;
}

export interface TransactionCurrencySummary {
  currency: string;
  income: number;
  expense: number;
  net: number;
}

export interface TransactionSummaryPeriod {
  startDate: string;
  endDate: string;
}

export interface TransactionCashFlowBucket {
  date: string;
  currency: string;
  income: number;
  expense: number;
  recordCount: number;
}

export interface TransactionCategoryCashFlowBucket extends TransactionCashFlowBucket {
  categoryId: number;
}

export interface TransactionInternalTransferBucket {
  date: string;
  currency: string;
  amountReceived: number;
  amountSent: number;
  recordCount: number;
}

export interface TransactionSummaryScope {
  totalCount: number;
  typeCounts: TransactionTypeCounts;
  period: TransactionSummaryPeriod | null;
  cashFlowBuckets: TransactionCashFlowBucket[];
  analyticalCashFlowBuckets?: TransactionCashFlowBucket[];
  analyticalTypeCounts?: { income: number; expense: number };
  categoryCashFlowBuckets?: TransactionCategoryCashFlowBucket[];
  internalTransferBuckets?: TransactionInternalTransferBucket[];
}

export interface TransactionSummaryResult {
  totalCount: number;
  typeCounts: TransactionTypeCounts;
  viewTypeCounts: TransactionTypeCounts;
  currencySummaries: TransactionCurrencySummary[];
  baseCurrency: string;
  internalTransferAccountingMode?: 0 | 1;
  currentScope: TransactionSummaryScope;
  previousScope: TransactionSummaryScope | null;
}

export const normalizeTransactionFilterParams = (
  filter: TransactionFilterParams | undefined,
): NormalizedTransactionFilter => normalizeTransactionFilter(filter ?? {});

export const formatTransactionFilterDateTime = (timestamp: number): string =>
  dayjs.unix(timestamp).format("YYYY-MM-DDTHH:mm:ss");

export interface CreateTransactionArgs {
  accountId: number;
  categoryId: number;
  amount: number;
  comment: string;
  created: string;
}

export interface CreateTransferArgs {
  accountFromId: number;
  accountToId: number;
  amountFrom: number;
  amountTo: number;
  comment: string;
  created: string;
}

export interface CreateInternalTransferArgs {
  accountId: number;
  amount: number;
  comment: string;
  created: string;
  direction: "outgoing" | "incoming";
}

export interface InternalTransferRequestResponse {
  id: number; masterUserId: number; linkedUserId: number; masterUsername: string; linkedUsername: string;
  status: "Pending" | "Accepted" | "Rejected" | "Cancelled";
  masterValue: number; currency: string; operationDate: string; comment: string | null;
  masterTransactionId: number | null; linkedTransactionId: number | null;
  requestedAt: string; decidedAt: string | null; decidedBy: number | null; canAccept: boolean;
}
export interface InternalTransferRequestPage {
  data: InternalTransferRequestResponse[]; totalItems: number; totalPending: number; page: number; pageSize: number;
}

export interface UpdateTransactionArgs {
  id: number;
  accountId: number;
  categoryId: number;
  amount: number;
  comment: string;
  created: string;
}

function appendTransactionFilters(
  params: URLSearchParams,
  filter: TransactionFilterParams,
): void {
  const normalizedFilter = normalizeTransactionFilterParams(filter);

  normalizedFilter.accountIds.forEach((id) => params.append("accountId", String(id)));
  normalizedFilter.categoryIds.forEach((id) => params.append("categoryId", String(id)));
  normalizedFilter.tags.forEach((tag) => params.append("tag", tag));
  normalizedFilter.refs.forEach((ref) => params.append("ref", ref));
  if (normalizedFilter.range.length === 2 && normalizedFilter.range[0] > 0) {
    params.set("startDate", formatTransactionFilterDateTime(normalizedFilter.range[0]));
  }
  if (normalizedFilter.range.length === 2 && normalizedFilter.range[1] > 0) {
    const end = dayjs.unix(normalizedFilter.range[1]);
    let endDate = formatTransactionFilterDateTime(normalizedFilter.range[1]);
    if (normalizedFilter.reportEndAtStartOfDay) {
      endDate = end.startOf("day").format("YYYY-MM-DDTHH:mm:ss");
    } else if (normalizedFilter.ratePolicy === "history" && end.isSame(end.endOf("day"), "second")) {
      endDate += ".9999999";
    }
    params.set("endDate", endDate);
  }

  if (normalizedFilter.type !== "all") {
    params.set("type", normalizedFilter.type);
  }
  if (normalizedFilter.analyticalFlow) params.set("analyticalFlow", normalizedFilter.analyticalFlow);

  if (normalizedFilter.search) {
    params.set("search", normalizedFilter.search);
  }
}

function buildTransactionFilterParams(
  filter: TransactionFilterParams,
  linkedUserId?: number | null,
): URLSearchParams {
  const params = new URLSearchParams();
  params.set("mode", filter.activityMode ?? "active");
  if (linkedUserId != null) params.set("linkedUserId", String(linkedUserId));
  appendTransactionFilters(params, filter);
  if (filter.reportEndAtStartOfDay) params.set("matchPreviousEndTime", "true");
  return params;
}

function buildTransactionParams(
  pageSize: number,
  page: number,
  filter: TransactionFilterParams,
  linkedUserId?: number | null,
): URLSearchParams {
  const params = new URLSearchParams();
  params.set("mode", filter.activityMode ?? "active");
  params.set("pageSize", String(pageSize));
  params.set("page", String(page));
  if (linkedUserId != null) params.set("linkedUserId", String(linkedUserId));
  appendTransactionFilters(params, filter);
  return params;
}

function normalizeTransactionSummaryArgs(args: GetTransactionsSummaryArgs) {
  return "filter" in args
    ? {
      filter: args.filter,
      linkedUserId: args.linkedUserId ?? null,
      sessionUserId: args.sessionUserId,
      includeCategories: args.includeCategories === true,
      referenceRange: normalizeTransactionFilter({ range: args.referenceRange }).range,
    }
    : { filter: args, linkedUserId: null, sessionUserId: undefined, includeCategories: false, referenceRange: [] };
}

const personalTransactionAnalyticsTag = (ownerId: number) => ({
  type: "Transaction" as const,
  id: `PERSONAL_ANALYTICS:${ownerId}`,
});

const invalidateTransactionDependents = async (
  queryFulfilled: Promise<unknown>,
  dispatch: ThunkDispatch<unknown, unknown, AnyAction>,
) => {
  await queryFulfilled;
  invalidateTransactionDependentCaches(dispatch);
};

const invalidateTransactionDependentCaches = (dispatch: ThunkDispatch<unknown, unknown, AnyAction>) => {
  dispatch(transactionsApi.util.invalidateTags([{ type: "Transaction", id: "COMMENTS" }]));
  dispatch(accountsApi.util.invalidateTags([{ type: "Account", id: "SUMMARY" }]));
  dispatch(budgetReportApi.util.invalidateTags(["BudgetReport"]));
  dispatch(reportApi.util.invalidateTags(["CategoryReport", "HistoryReport"]));
};

export const refreshObservedInternalTransferPostings = (dispatch: ThunkDispatch<unknown, unknown, AnyAction>) => {
  dispatch(transactionsApi.util.invalidateTags([{ type: "Transaction", id: "LIST" }]));
  invalidateTransactionDependentCaches(dispatch);
};

export const transactionsApi = createApi({
  reducerPath: "transactionsApi",
  baseQuery: axiosBaseQuery,
  tagTypes: ["Transaction"],
  endpoints: (builder) => ({
    getCommentSuggestions: builder.query<CommentSuggestionsResponse, CommentSuggestionsArgs>({
      async queryFn(args, api, _options, baseQuery) {
        const currentUser = () => (api.getState() as { auth?: { user?: { id: number } | null } }).auth?.user?.id;
        const obsolete = () => ({ error: { status: 499, data: "comment_suggestions.obsolete" } });
        if (currentUser() !== args.userId) return obsolete();
        const result = await baseQuery({ url: "/transactions/comment-suggestions", params: {
          type: args.type, query: args.query.trim().toLowerCase(),
        } });
        if (currentUser() !== args.userId) return obsolete();
        if (result.error) return { error: result.error };
        return { data: result.data as CommentSuggestionsResponse };
      },
      serializeQueryArgs: ({ endpointName, queryArgs }) => typeof queryArgs === "object" && queryArgs !== null
        ? { ...queryArgs, query: queryArgs.query.trim().toLowerCase() } : { endpointName },
      keepUnusedDataFor: 60,
      providesTags: [{ type: "Transaction", id: "COMMENTS" }],
    }),
    getInternalTransferRequests: builder.query<InternalTransferRequestPage, { userId: number; page: number }>({
      query: ({ page }) => ({ url: `/internal-transfer-requests?page=${page}&pageSize=10` }),
      providesTags: [{ type: "Transaction", id: "REQUESTS" }],
    }),
    createLinkedInternalTransfer: builder.mutation<InternalTransferRequestResponse, CreateInternalTransferArgs & { linkedUserId: number; submissionKey: string }>({
      query: (body) => ({ url: "/internal-transfer-requests", method: "post", data: body }),
      invalidatesTags: [{ type: "Transaction", id: "LIST" }, { type: "Transaction", id: "REQUESTS" }],
      onQueryStarted: async (_, { dispatch, queryFulfilled }) => {
        await invalidateTransactionDependents(queryFulfilled, dispatch);
      },
    }),
    decideInternalTransfer: builder.mutation<InternalTransferRequestResponse, { id: number; decision: "accept" | "reject" | "cancel"; accountId?: number }>({
      query: ({ id, decision, accountId }) => ({ url: `/internal-transfer-requests/${id}/${decision}`, method: "post", data: accountId ? { accountId } : {} }),
      invalidatesTags: [{ type: "Transaction", id: "LIST" }, { type: "Transaction", id: "REQUESTS" }],
      onQueryStarted: async (_, { dispatch, queryFulfilled }) => {
        await invalidateTransactionDependents(queryFulfilled, dispatch);
      },
    }),
    getTransactions: builder.query<TransactionsPagedResult, GetTransactionsArgs>({
      query: ({ pageSize, page, filter, linkedUserId }) => ({
        url: `/transactions?${buildTransactionParams(pageSize, page, filter, linkedUserId).toString()}`,
      }),
      providesTags: (_, __, { filter, linkedUserId, sessionUserId }) => {
        const ownerId = linkedUserId ?? sessionUserId;
        return [
          { type: "Transaction", id: "LIST" },
          ...(filter.analyticalFlow && ownerId !== undefined ? [personalTransactionAnalyticsTag(ownerId)] : []),
        ];
      },
      serializeQueryArgs: ({ endpointName, queryArgs }) => typeof queryArgs === "object" && queryArgs !== null
        ? {
            endpointName,
            pageSize: queryArgs.pageSize,
            page: queryArgs.page,
            filter: normalizeTransactionFilterParams(queryArgs.filter),
            linkedUserId: queryArgs.linkedUserId ?? null,
            sessionUserId: queryArgs.sessionUserId,
          }
        : { endpointName },
    }),
    getTransactionsSummary: builder.query<TransactionSummaryResult, GetTransactionsSummaryArgs>({
      query: (args) => {
        const { filter, linkedUserId, includeCategories, referenceRange } = normalizeTransactionSummaryArgs(args);
        const params = buildTransactionFilterParams(filter, linkedUserId);
        if (includeCategories) params.set("includeCategories", "true");
        if (referenceRange.length === 2) {
          params.set("referenceStartDate", formatTransactionFilterDateTime(referenceRange[0]));
          params.set("referenceEndDate", formatTransactionFilterDateTime(referenceRange[1]));
        }
        return {
          url: `/transactions/summary?${params.toString()}`,
        };
      },
      providesTags: (_, __, args) => {
        const { linkedUserId, sessionUserId } = normalizeTransactionSummaryArgs(args);
        const ownerId = linkedUserId ?? sessionUserId;
        return [
          { type: "Transaction", id: "LIST" },
          ...(ownerId !== undefined ? [personalTransactionAnalyticsTag(ownerId)] : []),
        ];
      },
      serializeQueryArgs: ({ endpointName, queryArgs }) => {
        if (typeof queryArgs !== "object" || queryArgs === null) return { endpointName };
        const { filter, linkedUserId, sessionUserId, includeCategories, referenceRange } = normalizeTransactionSummaryArgs(queryArgs);
        return {
          endpointName,
          filter: normalizeTransactionFilterParams(filter),
          linkedUserId,
          sessionUserId,
          includeCategories,
          referenceRange,
        };
      },
    }),
    createTransaction: builder.mutation<void, CreateTransactionArgs>({
      query: (body) => ({ url: "/transactions", method: "post", data: body }),
      invalidatesTags: [{ type: "Transaction", id: "LIST" }],
      onQueryStarted: async (_, { dispatch, queryFulfilled }) => {
        await invalidateTransactionDependents(queryFulfilled, dispatch);
      },
    }),
    createTransfer: builder.mutation<void, CreateTransferArgs>({
      query: (body) => ({
        url: "/transactions/transfer",
        method: "post",
        data: body,
      }),
      invalidatesTags: [{ type: "Transaction", id: "LIST" }],
      onQueryStarted: async (_, { dispatch, queryFulfilled }) => {
        await invalidateTransactionDependents(queryFulfilled, dispatch);
      },
    }),
    createCorrection: builder.mutation<void, Omit<CreateInternalTransferArgs, "direction"> & { direction: "increase" | "decrease" }>({
      query: (body) => ({ url: "/transactions/correction", method: "post", data: body }),
      invalidatesTags: [{ type: "Transaction", id: "LIST" }],
      onQueryStarted: async (_, { dispatch, queryFulfilled }) => {
        await invalidateTransactionDependents(queryFulfilled, dispatch);
      },
    }),
    createInternalTransfer: builder.mutation<void, CreateInternalTransferArgs>({
      query: (body) => ({
        url: "/transactions/internal-transfer",
        method: "post",
        data: body,
      }),
      invalidatesTags: [{ type: "Transaction", id: "LIST" }],
      onQueryStarted: async (_, { dispatch, queryFulfilled }) => {
        await invalidateTransactionDependents(queryFulfilled, dispatch);
      },
    }),
    updateTransaction: builder.mutation<void, UpdateTransactionArgs>({
      query: ({ id, ...body }) => ({
        url: `/transactions/${id}`,
        method: "put",
        data: { id, ...body },
      }),
      invalidatesTags: [{ type: "Transaction", id: "LIST" }],
      onQueryStarted: async (_, { dispatch, queryFulfilled }) => {
        await invalidateTransactionDependents(queryFulfilled, dispatch);
      },
    }),
    deleteTransaction: builder.mutation<void, number>({
      query: (id) => ({ url: `/transactions/${id}`, method: "delete" }),
      invalidatesTags: [{ type: "Transaction", id: "LIST" }],
      onQueryStarted: async (_, { dispatch, queryFulfilled }) => {
        await invalidateTransactionDependents(queryFulfilled, dispatch);
      },
    }),
  }),
});

export const invalidatePersonalTransactionAnalytics = (dispatch: ThunkDispatch<unknown, unknown, AnyAction>, ownerId: number) =>
  dispatch(transactionsApi.util.invalidateTags([personalTransactionAnalyticsTag(ownerId)]));

export const {
  useGetCommentSuggestionsQuery,
  useGetInternalTransferRequestsQuery,
  useCreateLinkedInternalTransferMutation,
  useDecideInternalTransferMutation,
  useGetTransactionsQuery,
  useGetTransactionsSummaryQuery,
  useCreateTransactionMutation,
  useCreateTransferMutation,
  useCreateInternalTransferMutation,
  useCreateCorrectionMutation,
  useUpdateTransactionMutation,
  useDeleteTransactionMutation,
} = transactionsApi;
