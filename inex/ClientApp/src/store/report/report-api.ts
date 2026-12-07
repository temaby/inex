import { createApi } from "@reduxjs/toolkit/query/react";
import type { AnyAction, ThunkDispatch } from "@reduxjs/toolkit";

import { ReportCategoryDetails } from "../../model/Report/ReportCategoryDetails";
import axiosBaseQuery from "../axiosBaseQuery";
import type { FamilyStatistics } from "../../model/Report/FamilyStatistics";

export interface FamilyStatisticsParams {
  year: number;
  month: number;
  sessionUserId: number;
  membershipKey: string;
}

export interface CategoryReportParams {
  startDate: string;
  endDate: string;
  currency: string;
  linkedUserId?: number | null;
  sessionUserId?: number;
}

export interface InternalTransferSummary {
  amountReceived: number;
  amountSent: number;
  netChange: number;
  transactionCount: number;
}

export interface CategoryReportResponse {
  data: ReportCategoryDetails[];
  metadata: {
    name: string;
    currency: string;
    internalTransfers: InternalTransferSummary;
    internalTransferAccountingMode?: 0 | 1;
    internalTransferCategoryId?: number | null;
    start?: string;
    end?: string;
  };
}

export interface HistoryReportParams {
  year: number;
  currency: string;
  linkedUserId?: number | null;
  sessionUserId?: number;
}

export interface HistoryReportItem {
  month: number;
  monthName: string;
  income: number;
  expense: number;
  savings: number;
  internalTransferAccountingMode?: 0 | 1;
  periodEnd?: string | null;
}

export interface HistoryReportResponse {
  data: HistoryReportItem[];
}

export const personalReportOwnerTagId = (ownerId: number) => `owner:${ownerId}`;

export const reportApi = createApi({
  reducerPath: "reportApi",
  baseQuery: axiosBaseQuery,
  tagTypes: ["CategoryReport", "HistoryReport"],
  endpoints: (builder) => ({
    getReportingCurrencies: builder.query<Array<{ id: number; key: string }>, void>({
      query: () => ({ url: "/currencies" }),
    }),
    getFamilyStatistics: builder.query<FamilyStatistics, FamilyStatisticsParams>({
      query: ({ year, month }) => ({ url: "/reports/family", params: { year, month } }),
      keepUnusedDataFor: 0,
    }),
    getCategoryReport: builder.query<CategoryReportResponse, CategoryReportParams>({
      query: ({ startDate, endDate, currency, linkedUserId }) => ({
        url: `/reports/category?filter=Start:${startDate};End:${endDate};`,
        params: { currency, linkedUserId: linkedUserId ?? undefined },
      }),
      providesTags: (result, error, { startDate, endDate, currency, linkedUserId, sessionUserId }) => {
        const ownerId = linkedUserId ?? sessionUserId;
        return [
          { type: "CategoryReport", id: `${linkedUserId ?? "self"}:${startDate}_${endDate}-${currency}` },
          ...(ownerId === undefined ? [] : [{ type: "CategoryReport" as const, id: personalReportOwnerTagId(ownerId) }]),
        ];
      },
    }),
    getHistoryReport: builder.query<HistoryReportResponse, HistoryReportParams>({
      query: ({ year, currency, linkedUserId }) => ({
        url: `/reports/history/${year}`,
        params: { currency, linkedUserId: linkedUserId ?? undefined },
      }),
      providesTags: (result, error, { year, currency, linkedUserId, sessionUserId }) => {
        const ownerId = linkedUserId ?? sessionUserId;
        return [
          { type: "HistoryReport", id: `${linkedUserId ?? "self"}:${year}-${currency}` },
          ...(ownerId === undefined ? [] : [{ type: "HistoryReport" as const, id: personalReportOwnerTagId(ownerId) }]),
        ];
      },
    }),
  }),
});

export function invalidatePersonalReportAnalytics(dispatch: ThunkDispatch<unknown, unknown, AnyAction>, ownerId: number) {
  const id = personalReportOwnerTagId(ownerId);
  dispatch(reportApi.util.invalidateTags([{ type: "CategoryReport", id }, { type: "HistoryReport", id }]));
}

export const {
  useGetCategoryReportQuery, useGetHistoryReportQuery, useGetFamilyStatisticsQuery, useGetReportingCurrenciesQuery,
} = reportApi;
