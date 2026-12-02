import { useEffect, useMemo, useRef } from "react";
import { useGetCategoriesQuery, type CategoryResponse } from "../../store/categories/categories-api";
import { useAppSelector } from "../../store/hooks";
import { useScopedRangeRates } from "../../store/rates/useScopedRangeRates";
import { useGetReportingCurrenciesQuery } from "../../store/report/report-api";
import { useGetTransactionsQuery } from "../../store/transactions/transactions-api";
import { transactionsDefaultFilter } from "../../store/transactions/transactions-slice";
import { convertCategoryActivity, getCategoryActivity } from "../Dashboard/dashboard-category-conversion";
import { getTransactionLocalDate } from "../Transactions/transaction-ledger-utils";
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
    const currency = linkedUserId === null
        ? currencyQuery.currentData?.find(({ id }) => id === user?.currencyId)?.key.trim()
        : linkedCurrency;
    const categories = categoryQuery.currentData;
    const readsPending = categoryQuery.isFetching || currencyQuery.isFetching;
    const error = categoryQuery.isError || currencyQuery.isError || (!readsPending && !currency);
    const retryCurrency = linkedUserId === null && (currencyQuery.isError || !currency);
    const primary = useOverviewPeriodActivity(comparison?.primary ?? selection, categories, currency, sessionUserId, linkedUserId, false);
    const referenceRange = comparison?.reference;
    const reference = useOverviewPeriodActivity(referenceRange ?? undefined, categories, currency, sessionUserId, linkedUserId, true);

    return {
        ...primary,
        reference: referenceRange ? reference : undefined,
        categories: categories ?? [],
        currency: currency ?? "",
        scopeKey: [sessionUserId, linkedUserId ?? "self", ...selection.map((date) => date.format(overviewDateFormat))].join(":"),
        pending: readsPending || primary.pending,
        error: error || primary.error,
        retry: categoryQuery.isError || retryCurrency || primary.retry ? () => {
            if (categoryQuery.isError) void categoryQuery.refetch();
            if (retryCurrency) void currencyQuery.refetch();
            primary.retry?.();
        } : undefined,
    };
}

function useOverviewPeriodActivity(
    range: OverviewRange | undefined, categories: CategoryResponse[] | undefined, currency: string | undefined,
    sessionUserId: number | undefined, linkedUserId: number | null, reuseOnToggle: boolean,
) {
    const transactionRange = range && getOverviewTransactionRange(range);
    const requestKey = transactionRange && [sessionUserId, linkedUserId, ...transactionRange].join(":");
    const lastSubscription = useRef<string>();
    const transactionsQuery = useGetTransactionsQuery({
        page: 0,
        pageSize: 0,
        filter: transactionRange ? { ...transactionsDefaultFilter, range: transactionRange } : transactionsDefaultFilter,
        linkedUserId,
        sessionUserId,
    }, {
        skip: !sessionUserId || !transactionRange,
        // A report revisit must refresh active-account and category membership. A checkbox
        // toggle within the same visit can reuse the most recent scoped reference read.
        refetchOnMountOrArgChange: !reuseOnToggle || lastSubscription.current !== requestKey,
    });
    useEffect(() => {
        if (requestKey) lastSubscription.current = requestKey;
    }, [requestKey]);
    const transactions = transactionsQuery.currentData?.data;

    const activity = useMemo(() => categories && transactions ? getCategoryActivity(categories, transactions) : [],
        [categories, transactions]);
    const rateWindow = useMemo(() => {
        let first = "";
        let last = "";
        if (currency) {
            for (const transaction of activity) {
                if (transaction.amount === 0 || transaction.accountCurrency === currency) continue;
                const date = getTransactionLocalDate(transaction.created);
                if (!first || date < first) first = date;
                if (date > last) last = date;
            }
        }
        return { first, last };
    }, [activity, currency]);
    // Historical windows can be long. Read the available rates without synchronizing every day in the window.
    const rates = useScopedRangeRates(!transactionsQuery.isError && Boolean(rateWindow.first), rateWindow.first, rateWindow.last,
        sessionUserId, linkedUserId, currency ?? "", true);
    const conversion = useMemo(() => convertCategoryActivity(activity, currency ?? "", rates.items),
        [activity, currency, rates.items]);

    return {
        conversion,
        pending: transactionsQuery.isFetching || rates.loading,
        error: transactionsQuery.isError,
        retryRates: rates.retry,
        retry: transactionsQuery.isError ? () => { void transactionsQuery.refetch(); } : undefined,
    };
}
