import { useEffect, useMemo, useRef } from "react";
import { useGetCategoriesQuery, type CategoryResponse } from "../../store/categories/categories-api";
import { useAppSelector } from "../../store/hooks";
import { useScopedRangeRates } from "../../store/rates/useScopedRangeRates";
import { useGetReportingCurrenciesQuery } from "../../store/report/report-api";
import { useGetTransactionsSummaryQuery, type TransactionCategoryCashFlowBucket } from "../../store/transactions/transactions-api";
import { transactionsDefaultFilter } from "../../store/transactions/transactions-slice";
import { categoryBucketNeedsRate, convertCategoryActivity, getChartCategoryBuckets } from "../Dashboard/dashboard-category-conversion";
import {
    getOverviewTransactionRange, overviewDateFormat, type OverviewComparisonPeriod, type OverviewRange,
} from "./financial-overview-period";

export function useFinancialOverviewData(selection: OverviewRange, comparison?: OverviewComparisonPeriod) {
    const user = useAppSelector((state) => state.auth.user);
    const sessionUserId = user?.id;
    const linkedUserId = useAppSelector((state) => state.linkedAccount.selectedLinkedUserId);
    const linkedCurrency = useAppSelector((state) => state.linkedAccount.linkState?.linkedAccounts.find(
        (account) => account.id === linkedUserId,
    )?.baseCurrency);
    const categoryQuery = useGetCategoriesQuery({ mode: "ALL", linkedUserId, sessionUserId }, { skip: !sessionUserId });
    const currencyQuery = useGetReportingCurrenciesQuery(undefined, { skip: linkedUserId !== null });
    const args = {
        filter: { ...transactionsDefaultFilter, range: getOverviewTransactionRange(comparison?.primary ?? selection) },
        includeCategories: true,
        linkedUserId,
        sessionUserId,
    };
    const referenceRange = comparison?.reference ? getOverviewTransactionRange(comparison.reference) : undefined;
    const comparisonKey = referenceRange
        && [sessionUserId, linkedUserId, ...args.filter.range, ...referenceRange].join(":");
    const lastComparisonKey = useRef<string>();
    const comparisonQuery = useGetTransactionsSummaryQuery({
        ...args,
        referenceRange,
    }, {
        skip: !sessionUserId || !referenceRange,
        refetchOnMountOrArgChange: Boolean(linkedUserId) || comparisonKey !== lastComparisonKey.current,
        refetchOnFocus: Boolean(linkedUserId),
    });
    useEffect(() => {
        if (comparisonKey) lastComparisonKey.current = comparisonKey;
    }, [comparisonKey]);
    // The comparison endpoint reads both periods with one accounting mode. A standalone
    // primary read lets us keep the report available when the comparison request fails.
    const primaryKey = [sessionUserId, linkedUserId, ...args.filter.range].join(":");
    const previousPrimaryKey = useRef<string>();
    const skipPrimary = !sessionUserId || Boolean(referenceRange && previousPrimaryKey.current !== primaryKey && !comparisonQuery.isError);
    const primaryQuery = useGetTransactionsSummaryQuery(args, {
        skip: skipPrimary,
        refetchOnMountOrArgChange: true,
        refetchOnFocus: Boolean(linkedUserId) && !referenceRange,
    });
    useEffect(() => {
        previousPrimaryKey.current = skipPrimary ? undefined : primaryKey;
    }, [primaryKey, skipPrimary]);
    const summaryQuery = referenceRange && !comparisonQuery.isError ? comparisonQuery : primaryQuery;
    const currency = summaryQuery.currentData?.baseCurrency ?? linkedCurrency
        ?? currencyQuery.currentData?.find(({ id }) => id === user?.currencyId)?.key.trim() ?? "";
    const primary = useOverviewPeriodConversion(summaryQuery.currentData?.currentScope.categoryCashFlowBuckets,
        categoryQuery.currentData, currency, sessionUserId, linkedUserId);
    const reference = useOverviewPeriodConversion(comparisonQuery.currentData?.previousScope?.categoryCashFlowBuckets,
        categoryQuery.currentData, currency, sessionUserId, linkedUserId);
    const summaryPending = summaryQuery.isFetching || summaryQuery.isLoading;
    const comparisonFailed = comparisonQuery.isError
        || Boolean(comparisonQuery.currentData && !comparisonQuery.currentData.previousScope);

    return {
        ...primary,
        reference: referenceRange ? {
            ...reference,
            pending: comparisonQuery.isFetching || reference.pending,
            error: comparisonFailed,
            retry: () => { void comparisonQuery.refetch(); },
        } : undefined,
        categories: categoryQuery.currentData ?? [],
        currency,
        reportOwnerId: linkedUserId ?? sessionUserId,
        scopeKey: [sessionUserId, linkedUserId ?? "self", linkedUserId == null ? user?.internalTransferAccountingMode : undefined,
            ...selection.map((date) => date.format(overviewDateFormat))].join(":"),
        pending: categoryQuery.isFetching || summaryPending || primary.pending,
        error: categoryQuery.isError || summaryQuery.isError || (!summaryPending && !currency),
        retry: () => {
            if (categoryQuery.isError) void categoryQuery.refetch();
            if (currencyQuery.isError) void currencyQuery.refetch();
            if (summaryQuery.isError) void summaryQuery.refetch();
        },
    };
}

function useOverviewPeriodConversion(
    unfilteredBuckets: TransactionCategoryCashFlowBucket[] | undefined, categories: CategoryResponse[] | undefined, currency: string,
    sessionUserId: number | undefined, linkedUserId: number | null,
) {
    const buckets = useMemo(() => getChartCategoryBuckets(unfilteredBuckets, categories), [categories, unfilteredBuckets]);
    const rateWindow = useMemo(() => {
        let first = "";
        let last = "";
        if (currency && buckets) {
            for (const bucket of buckets) {
                if (!categoryBucketNeedsRate(bucket, currency)) continue;
                const date = bucket.date.slice(0, 10);
                if (!first || date < first) first = date;
                if (!last || date > last) last = date;
            }
        }
        return { first, last };
    }, [buckets, currency]);
    // Historical windows can be long. Read the available rates without synchronizing every day in the window.
    const rates = useScopedRangeRates(Boolean(rateWindow.first), rateWindow.first, rateWindow.last,
        sessionUserId, linkedUserId, currency, true);
    const conversion = useMemo(() => convertCategoryActivity(buckets ?? [], currency, rates.items),
        [buckets, currency, rates.items]);

    return { conversion, pending: rates.loading, retryRates: rates.retry };
}
