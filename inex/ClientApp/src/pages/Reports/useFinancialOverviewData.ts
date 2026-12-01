import { useMemo } from "react";
import { useGetCategoriesQuery } from "../../store/categories/categories-api";
import { useAppSelector } from "../../store/hooks";
import { useScopedRangeRates } from "../../store/rates/useScopedRangeRates";
import { useGetReportingCurrenciesQuery } from "../../store/report/report-api";
import { useGetTransactionsQuery } from "../../store/transactions/transactions-api";
import { transactionsDefaultFilter } from "../../store/transactions/transactions-slice";
import { convertCategoryActivity, getCategoryActivity } from "../Dashboard/dashboard-category-conversion";
import { getTransactionLocalDate } from "../Transactions/transaction-ledger-utils";
import { getOverviewTransactionRange, overviewDateFormat, type OverviewRange } from "./financial-overview-period";

export function useFinancialOverviewData(range: OverviewRange) {
    const [start, end] = range;
    const user = useAppSelector((state) => state.auth.user);
    const sessionUserId = user?.id;
    const linkedUserId = useAppSelector((state) => state.linkedAccount.selectedLinkedUserId);
    const linkedCurrency = useAppSelector((state) => state.linkedAccount.linkState?.linkedAccounts.find(
        (account) => account.id === linkedUserId,
    )?.baseCurrency);
    const categoryQuery = useGetCategoriesQuery({ mode: "ALL", linkedUserId, sessionUserId }, { skip: !sessionUserId });
    const currencyQuery = useGetReportingCurrenciesQuery(undefined, { skip: linkedUserId !== null });
    const transactionsQuery = useGetTransactionsQuery({
        page: 0,
        pageSize: 0,
        filter: { ...transactionsDefaultFilter, range: getOverviewTransactionRange(range) },
        linkedUserId,
        sessionUserId,
    }, { skip: !sessionUserId, refetchOnMountOrArgChange: true });
    const currency = linkedUserId === null
        ? currencyQuery.currentData?.find(({ id }) => id === user?.currencyId)?.key.trim()
        : linkedCurrency;
    const categories = categoryQuery.currentData;
    const transactions = transactionsQuery.currentData?.data;
    const readsPending = categoryQuery.isFetching || currencyQuery.isFetching || transactionsQuery.isFetching;
    const error = categoryQuery.isError || currencyQuery.isError || transactionsQuery.isError || (!readsPending && !currency);
    const retryCurrency = linkedUserId === null && (currencyQuery.isError || !currency);
    const canRetry = categoryQuery.isError || transactionsQuery.isError || retryCurrency;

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
    const rates = useScopedRangeRates(!error && Boolean(rateWindow.first), rateWindow.first, rateWindow.last,
        sessionUserId, linkedUserId, currency ?? "", true);
    const conversion = useMemo(() => convertCategoryActivity(activity, currency ?? "", rates.items),
        [activity, currency, rates.items]);

    return {
        conversion,
        categories: categories ?? [],
        currency: currency ?? "",
        scopeKey: `${sessionUserId}:${linkedUserId ?? "self"}:${start.format(overviewDateFormat)}:${end.format(overviewDateFormat)}`,
        pending: readsPending || rates.loading,
        error,
        retryRates: rates.retry,
        retry: canRetry ? () => {
            if (categoryQuery.isError) void categoryQuery.refetch();
            if (transactionsQuery.isError) void transactionsQuery.refetch();
            if (retryCurrency) void currencyQuery.refetch();
        } : undefined,
    };
}
