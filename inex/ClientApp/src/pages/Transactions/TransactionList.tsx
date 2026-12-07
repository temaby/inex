import * as React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Pagination } from "antd";
import dayjs from "dayjs";
import { Inbox, Plus, RotateCw } from "lucide-react";

import type { AccountResponse } from "../../store/accounts/accounts-api";
import type { CategoryResponse } from "../../store/categories/categories-api";
import { useAppDispatch, useAppSelector } from "../../store/hooks";
import type { TransactionResponse } from "../../model/Transaction/TransactionResponse";
import { transactionsApi, useGetTransactionsQuery, type TransactionsPagedResult } from "../../store/transactions/transactions-api";
import type { NormalizedTransactionFilter } from "../../store/transactions/transactions-slice";
import { EmptyState, FilterEmpty, InExButton, Num, type MoneyKind } from "../../components/primitives";
import { transactionsActions } from "../../store/transactions/transactions-slice";
import TransactionEditForm from "./TransactionEditForm";
import {
    appendSequentialPage,
    createProgressivePageAccumulator,
    getProgressivePageDisplay,
    getBaseCurrencyEquivalent,
    getCategoryPathLabel,
    getFriendlyTransactionDayLabel,
    getTransactionLocalDate,
    getTransactionKind,
    getTransactionNavigationMode,
    type ExchangeRateLike,
} from "./transaction-ledger-utils";

export interface TransactionListCount {
    visible: number;
    total: number;
}

interface TransactionListProps {
    accounts: AccountResponse[];
    baseCurrency: string;
    categories: CategoryResponse[];
    cachedExchangeRates: ExchangeRateLike[];
    dataOwnerId: number | undefined;
    filter: NormalizedTransactionFilter;
    linkedUserId?: number | null;
    onAddTransaction: () => void;
    onClearFilters: () => void;
    onInitialLoadingChange: (loading: boolean) => void;
    onCountChange: (count: TransactionListCount | null) => void;
    periodLabel: string;
    readOnly?: boolean;
    refreshToken: number;
}

interface TransactionDateGroup {
    dateKey: string;
    label: string;
    items: TransactionResponse[];
}

const emptyTransactions: TransactionResponse[] = [];

const groupTransactions = (transactions: TransactionResponse[], dayLabels: { today: string; yesterday: string }): TransactionDateGroup[] => {
    const groups = new Map<string, TransactionDateGroup>();
    for (const transaction of transactions) {
        const dateKey = getTransactionLocalDate(transaction.created);
        const group = groups.get(dateKey) ?? {
            dateKey,
            label: getFriendlyTransactionDayLabel(transaction.created, dayLabels),
            items: [],
        };
        group.items.push(transaction);
        groups.set(dateKey, group);
    }
    return Array.from(groups.values()).sort((left, right) => right.dateKey.localeCompare(left.dateKey));
};

const TransactionList = ({ accounts, baseCurrency, cachedExchangeRates, categories, dataOwnerId, filter, linkedUserId, onAddTransaction, onClearFilters, onCountChange, onInitialLoadingChange, periodLabel, readOnly = false, refreshToken }: TransactionListProps) => {
    const { t, i18n } = useTranslation();
    const locale = i18n.resolvedLanguage ?? i18n.language;
    const dispatch = useAppDispatch();
    const formError = useAppSelector(state => state.transactions.error);
    const sessionUserId = useAppSelector(state => state.auth?.user?.id) ?? undefined;
    const [pagination, setPagination] = useState({ current: 1, size: 20 });
    const [requestedProgressivePage, setRequestedProgressivePage] = useState(1);
    const [editSession, setEditSession] = useState<{ record: TransactionResponse; description: string; open: boolean } | null>(null);
    const [focusTargetId, setFocusTargetId] = useState<number | null | undefined>(undefined);
    const [restoredFocusId, setRestoredFocusId] = useState<number | null>(null);
    const initialFailureRef = useRef<HTMLDivElement>(null);
    const navigationMode = getTransactionNavigationMode(filter.range);
    const requestKey = useMemo(
        () => JSON.stringify({ dataOwnerId, filter, pageSize: pagination.size, navigationMode }),
        [dataOwnerId, filter, pagination.size, navigationMode],
    );
    const [progressivePages, setProgressivePages] = useState(() => createProgressivePageAccumulator<TransactionResponse>(requestKey));
    const loadMoreSentinel = useRef<HTMLDivElement | null>(null);
    const handledRefreshToken = useRef(refreshToken);

    useEffect(() => {
        setPagination(previous => ({ ...previous, current: 1 }));
        setRequestedProgressivePage(1);
        setProgressivePages(createProgressivePageAccumulator<TransactionResponse>(requestKey));
    }, [requestKey]);

    const requestedPage = navigationMode === "progressive" ? requestedProgressivePage : pagination.current;
    const refetchLinkedAnalytics = linkedUserId != null && (filter.analyticalFlow !== undefined || filter.reportOwnerId !== undefined);
    const query = useGetTransactionsQuery(
        { pageSize: pagination.size, page: requestedPage, filter, linkedUserId, sessionUserId },
        { refetchOnMountOrArgChange: refetchLinkedAnalytics, refetchOnFocus: refetchLinkedAnalytics },
    );
    const linkedReadDenied = linkedUserId != null && query.error && "status" in query.error
        && (query.error.status === 401 || query.error.status === 403 || query.error.status === 404);
    const currentPageData = linkedReadDenied ? undefined : query.currentData;

    useEffect(() => {
        if (navigationMode !== "progressive" || !currentPageData) return;
        setProgressivePages((current) => appendSequentialPage(
            current,
            requestKey,
            requestedPage,
            currentPageData.metadata.totalItems,
            currentPageData.data,
        ));
    }, [currentPageData, navigationMode, requestKey, requestedPage]);

    const progressiveDisplay = getProgressivePageDisplay(progressivePages, requestKey, currentPageData && {
        total: currentPageData.metadata.totalItems,
        items: currentPageData.data,
    });
    const transactions = linkedReadDenied ? emptyTransactions
        : navigationMode === "progressive" ? progressiveDisplay.items : currentPageData?.data ?? emptyTransactions;
    const total = linkedReadDenied ? 0
        : navigationMode === "progressive" ? progressiveDisplay.total : currentPageData?.metadata.totalItems ?? 0;
    const hasRows = transactions.length > 0;
    const isCurrentDataLoading = query.isLoading || (query.isFetching && currentPageData === undefined);
    const hasNextPage = navigationMode === "progressive" && progressivePages.items.length < progressivePages.total;
    const canRequestMore = hasNextPage && !query.isFetching && progressivePages.nextPage === requestedProgressivePage + 1;

    const loadMore = useCallback(() => {
        if (canRequestMore) setRequestedProgressivePage(progressivePages.nextPage);
    }, [canRequestMore, progressivePages.nextPage]);

    useEffect(() => {
        const sentinel = loadMoreSentinel.current;
        if (!sentinel || !canRequestMore || typeof IntersectionObserver === "undefined") return undefined;
        const observer = new IntersectionObserver((entries) => {
            if (entries.some((entry) => entry.isIntersecting)) loadMore();
        }, { rootMargin: "240px" });
        observer.observe(sentinel);
        return () => observer.disconnect();
    }, [canRequestMore, loadMore]);

    const accountsById = useMemo(() => new Map(accounts.map(account => [account.id, account])), [accounts]);
    const categoriesById = useMemo(() => new Map(categories.map(category => [category.id, category])), [categories]);
    const groups = useMemo(() => groupTransactions(transactions, {
        today: t("transactions.day.today"),
        yesterday: t("transactions.day.yesterday"),
    }), [t, transactions]);

    const hasKnownCount = hasRows || (!isCurrentDataLoading && !query.isError && currentPageData !== undefined);
    useEffect(() => {
        onCountChange(hasKnownCount ? { visible: transactions.length, total } : null);
    }, [hasKnownCount, onCountChange, total, transactions.length]);
    useEffect(() => onInitialLoadingChange(isCurrentDataLoading && !hasRows), [hasRows, isCurrentDataLoading, onInitialLoadingChange]);
    useEffect(() => {
        if (query.isError && !hasRows) {
            initialFailureRef.current?.scrollIntoView?.({ block: "center" });
        }
    }, [hasRows, query.isError]);

    const closeEditDrawer = useCallback(() => {
        setEditSession(current => current && { ...current, open: false });
    }, []);

    useEffect(() => {
        setEditSession(null);
    }, [dataOwnerId]);

    const restoreLedgerFocusAfterMutation = useCallback((updatedTransactionId: number | null) => {
        closeEditDrawer();
        const queueFocus = (refreshedPage?: TransactionsPagedResult) => {
            const visibleUpdatedRow = updatedTransactionId !== null && refreshedPage?.data.some((transaction) => transaction.id === updatedTransactionId);
            setFocusTargetId(visibleUpdatedRow ? updatedTransactionId : null);
        };
        if (navigationMode === "progressive") {
            setRequestedProgressivePage(1);
            setProgressivePages(createProgressivePageAccumulator<TransactionResponse>(requestKey));
            void dispatch(transactionsApi.endpoints.getTransactions.initiate({ pageSize: pagination.size, page: 1, filter, linkedUserId, sessionUserId }, { forceRefetch: true })).unwrap()
                .then(queueFocus)
                .catch(() => queueFocus());
            return;
        }

        void query.refetch().unwrap()
            .then(queueFocus)
            .catch(() => queueFocus());
    }, [closeEditDrawer, dispatch, filter, linkedUserId, navigationMode, pagination.size, query, requestKey, sessionUserId]);

    useEffect(() => {
        if (handledRefreshToken.current === refreshToken) return;

        handledRefreshToken.current = refreshToken;
        if (navigationMode === "progressive") {
            setRequestedProgressivePage(1);
            setProgressivePages(createProgressivePageAccumulator<TransactionResponse>(requestKey));
            void dispatch(transactionsApi.endpoints.getTransactions.initiate(
                { pageSize: pagination.size, page: 1, filter, linkedUserId, sessionUserId },
                { forceRefetch: true, subscribe: false },
            ));
            return;
        }

        void query.refetch();
    }, [dispatch, filter, linkedUserId, navigationMode, pagination.size, query, refreshToken, requestKey, sessionUserId]);

    useEffect(() => {
        if (focusTargetId === undefined) return undefined;

        const timeoutId = window.setTimeout(() => {
            const editedRow = focusTargetId === null
                ? null
                : document.querySelector<HTMLElement>(`[data-transaction-id="${focusTargetId}"]`);
            (editedRow ?? document.getElementById("transactions-ledger-heading"))?.focus();
            setRestoredFocusId(editedRow ? focusTargetId : null);
            setFocusTargetId(undefined);
        }, 350);

        return () => window.clearTimeout(timeoutId);
    }, [focusTargetId, transactions]);

    const paginationChangedHandler = (page: number, size: number) => {
        setPagination(previous => ({ current: previous.size === size ? page : 1, size }));
        window.scrollTo({ top: 0, behavior: "smooth" });
    };

    const serverFilterActive = filter.accountIds.length > 0 || filter.categoryIds.length > 0
        || filter.tags.length > 0 || filter.refs.length > 0 || filter.type !== "all"
        || filter.analyticalFlow !== undefined || filter.search !== "";

    if (isCurrentDataLoading && !hasRows) {
        return <div className="transactions-loading" aria-label={t("transactions.loading.initial")}>{Array.from({ length: 6 }).map((_, index) => <div className="transactions-skeleton-row" key={index}><span /><span /><span /></div>)}</div>;
    }

    if (query.isError && !hasRows) {
        return <div className="transactions-load-failure" ref={initialFailureRef}><Alert action={<InExButton icon={<RotateCw size={14} />} kind="ghost" onClick={() => query.refetch()} size="sm">{t("transactions.error.retry")}</InExButton>} message={t("transactions.error.loadFailure")} showIcon type="error" /><div className="transactions-error-detail">{String(query.error ?? "")}</div></div>;
    }

    if (!isCurrentDataLoading && transactions.length === 0 && serverFilterActive) {
        return <div className="transactions-empty-wrap"><FilterEmpty description={t("transactions.emptyDescription")} onClear={onClearFilters} title={t("transactions.noMatch")} /></div>;
    }

    if (!isCurrentDataLoading && transactions.length === 0) {
        return <div className="transactions-empty-wrap"><EmptyState actions={readOnly ? undefined : <InExButton icon={<Plus size={15} />} kind="primary" onClick={onAddTransaction} size="md">{t("transactions.add")}</InExButton>} iconNode={<Inbox size={28} />} description={t("transactions.emptyDescription")} title={t("transactions.empty")} /></div>;
    }

    return <>
        {query.isFetching && hasRows && <div className="transactions-refreshing" role="status"><RotateCw aria-hidden="true" size={14} />{t("transactions.loading.refreshing")}</div>}
        {query.isError && hasRows && <Alert action={<InExButton icon={<RotateCw size={14} />} kind="ghost" onClick={() => query.refetch()} size="sm">{t("transactions.error.retry")}</InExButton>} className="transactions-inline-error" message={t("transactions.error.partialFailure")} showIcon type="error" />}
        <div className="transactions-ledger-head"><div>{t("transactions.description")}</div><div>{t("transactions.account")}</div><div>{t("transactions.amount")}</div></div>
        {groups.map(group => <section className="transactions-day-group" key={group.dateKey}>
            <header className="transactions-day-header">
                <div className="transactions-day-header__date">
                    <time dateTime={group.dateKey} title={dayjs(group.dateKey).locale(locale).format("D MMMM YYYY")}>{group.label}</time>
                    <span>&middot; {t("transactions.itemCount", { count: group.items.length })}</span>
                </div>
            </header>
            {group.items.map(transaction => {
                const account = accountsById.get(transaction.accountId);
                const category = categoriesById.get(transaction.categoryId);
                const kind = getTransactionKind(transaction, category);
                const amountKind: MoneyKind = kind === "transfer" || kind === "internalTransfer" || kind === "correction" ? "transfer" : kind;
                const cleanComment = transaction.comment?.replace(/#\S+/g, "").replace(/@\S+/g, "").trim();
                const movementLabel = amountKind === "transfer" ? t(`transactions.${kind}`) : undefined;
                const title = cleanComment || movementLabel || category?.name || t("transactions.uncategorized");
                const categoryLabel = movementLabel === title ? undefined : movementLabel ?? getCategoryPathLabel(category, categoriesById);
                const currency = account?.currency ?? transaction.accountCurrency;
                const baseEquivalent = getBaseCurrencyEquivalent(transaction.amount, currency, transaction.created, baseCurrency, cachedExchangeRates);
                const openEdit = () => {
                    if (readOnly) return;
                    setRestoredFocusId(null);
                    dispatch(transactionsActions.setError({ error: null }));
                    setEditSession({ record: transaction, description: title, open: true });
                };
                const interactiveProps: React.HTMLAttributes<HTMLDivElement> = readOnly ? {} : {
                    onClick: openEdit,
                    onKeyDown: (event: React.KeyboardEvent<HTMLDivElement>) => {
                        if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openEdit(); }
                    },
                    role: "button",
                    tabIndex: 0,
                };
                return <div className={`transactions-ledger-row transactions-ledger-row--${kind}${readOnly ? " transactions-ledger-row--read-only" : ""}${restoredFocusId === transaction.id ? " transactions-ledger-row--restored-focus" : ""}`} data-transaction-id={transaction.id} key={transaction.id} onBlur={() => setRestoredFocusId(null)} {...interactiveProps}>
                    <div className="transactions-row-title">{title}</div>
                    {(categoryLabel || transaction.tags.length > 0 || transaction.refs.length > 0) && (
                        <div className="transactions-row-meta">
                            {categoryLabel && <span className="transactions-category-path">{categoryLabel}</span>}
                            {transaction.tags.map(tag => <span className="transactions-row-token" key={`tag-${tag}`}>#{tag}</span>)}
                            {transaction.refs.map(ref => <span className="transactions-row-token" key={`ref-${ref}`}>@{ref}</span>)}
                        </div>
                    )}
                    <div className="transactions-row-account">{account?.name ?? t("transactions.unknownAccount")}</div>
                    <div className="transactions-row-amount">
                        <Num currency={currency} currencySize="sm" fractionDigits="currency" kind={amountKind} locale={locale} signage="signed" value={transaction.amount} />
                    </div>
                    {baseEquivalent && (
                        <div className="transactions-row-amount-equivalent">
                            <span aria-hidden="true">≈</span>
                            <Num accessibleLabel={t("transactions.amountEquivalent")} currency={baseEquivalent.currency} currencySize="sm" fractionDigits="currency" kind={amountKind} locale={locale} muted signage="signed" value={baseEquivalent.value} />
                        </div>
                    )}
                </div>;
            })}
        </section>)}
        <div className="transactions-pagination"><div>{t("transactions.paginationSummary", { visible: transactions.length, total, period: periodLabel })}</div>{navigationMode === "progressive" ? <div ref={loadMoreSentinel}><InExButton disabled={!hasNextPage || query.isFetching} kind="default" onClick={loadMore}>{query.isFetching ? t("transactions.loading.refreshing") : t("transactions.loadMore")}</InExButton></div> : <Pagination current={pagination.current} onChange={paginationChangedHandler} pageSize={pagination.size} pageSizeOptions={[20, 50, 100]} showSizeChanger total={total} />}</div>
        {!readOnly && editSession && (
            <TransactionEditForm
                accounts={accounts}
                afterOpenChange={open => {
                    if (!open) setEditSession(current => current?.open ? current : null);
                }}
                categories={categories}
                formError={formError}
                onClose={closeEditDrawer}
                onMutationSuccess={restoreLedgerFocusAfterMutation}
                open={editSession.open}
                record={editSession.record}
                subtitle={t("transactions.editDrawerContext", {
                    description: editSession.description,
                    date: new Intl.DateTimeFormat(locale, { dateStyle: "long" })
                        .format(dayjs(getTransactionLocalDate(editSession.record.created)).toDate()),
                })}
            />
        )}
    </>;
};

export default TransactionList;
