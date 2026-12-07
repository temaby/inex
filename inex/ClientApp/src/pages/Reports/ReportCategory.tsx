import { useEffect, useId, useMemo, useState } from "react";
import type { ComponentPropsWithoutRef } from "react";
import { Select, Spin, Switch, Table } from "antd";
import type { ColumnsType } from "antd/es/table";
import { ChevronDown, ChevronRight } from "lucide-react";
import dayjs from "dayjs";
import { useTranslation } from "react-i18next";
import { useNavigate, useOutletContext } from "react-router-dom";
import { getCategoryReport } from "../../model/Report/ReportCategoryDetails";
import type { CategoryReportNode } from "../../model/Report/ReportCategoryDetails";
import { reportActions } from "../../store/report/report-slice";
import { useGetCategoriesQuery } from "../../store/categories/categories-api";
import { useGetCategoryReportQuery } from "../../store/report/report-api";
import { useAppDispatch, useAppSelector } from "../../store/hooks";
import { transactionsDefaultFilter } from "../../store/transactions/transactions-slice";
import { createFixedAmountFormatter } from "../../utils/formatAmount";
import type { ReportsHubContext } from "../Reports";
import { buildTransactionFilterSearch } from "../Transactions/transaction-filter-url";
import ReportAccessibleSummary from "./ReportAccessibleSummary";
import ReportSummaryMetrics, { ReportSummaryAmount } from "./ReportSummaryMetrics";
import { getCategoryReportSections } from "./category-report-view";
import type { CategorySection, CategorySort } from "./category-report-view";
import "./reports.css";
import "./category-report.css";

const categoryTableComponents = {
    table: (props: ComponentPropsWithoutRef<"table">) => <table {...props} role="table" />,
    body: {
        wrapper: (props: ComponentPropsWithoutRef<"tbody">) => <tbody {...props} role="rowgroup" />,
        cell: ({ children, ...props }: ComponentPropsWithoutRef<"td">) => (
            <td {...props} role="cell"><div>{children}</div></td>
        ),
    },
};

type CategoryTableRow = {
    key: string;
    section: CategorySection;
    category?: CategoryReportNode;
    parentKey?: string;
    children?: CategoryTableRow[];
};

const categorySections: CategorySection[] = ["income", "expense"];

const toCategoryRows = (categories: CategoryReportNode[], section: CategorySection, parentKey: string): CategoryTableRow[] =>
    categories.map((category) => {
        const key = `${section}-category-${category.id}`;
        return { key, section, category, parentKey, children: toCategoryRows(category.children, section, key) };
    });

const hideSectionCell = (row: CategoryTableRow) => ({ colSpan: row.category ? 1 : 0 });

const getContributingCategoryIds = (category: CategoryReportNode): number[] =>
    [category.id, ...category.children.flatMap(getContributingCategoryIds)];

const ReportCategory = () => {
    const { t, i18n } = useTranslation();
    const locale = i18n.resolvedLanguage ?? i18n.language;
    const dispatch = useAppDispatch();
    const navigate = useNavigate();
    const { reportMonth: currentDate } = useOutletContext<ReportsHubContext>();
    const sessionUserId = useAppSelector(state => state.auth?.user?.id);
    const selectedLinkedUserId = useAppSelector(state => state.linkedAccount.selectedLinkedUserId);
    const selectedLinkedAccount = useAppSelector(state => state.linkedAccount.linkState?.linkedAccounts.find(
        (account) => account.id === state.linkedAccount.selectedLinkedUserId,
    ));
    const [expandedRows, setExpandedRows] = useState<Record<string, string>>({});
    const [openSections, setOpenSections] = useState({ income: true, expense: true });
    const [showEmpty, setShowEmpty] = useState(false);
    const [sort, setSort] = useState<CategorySort>("amount");
    const controlsId = useId();

    const startDate = currentDate.isValid() ? currentDate.startOf("month").format("YYYY-MM-DD") : "";
    const endDate = currentDate.isValid() ? currentDate.endOf("month").format("YYYY-MM-DD") : "";
    const requestedCurrency = selectedLinkedAccount?.baseCurrency ?? "USD";
    const { currentData: allCategories = [] } = useGetCategoriesQuery(
        selectedLinkedUserId === null
            ? "ALL"
            : { mode: "ALL", linkedUserId: selectedLinkedUserId },
    );
    const { currentData: reportResponse, isFetching: isLoading } = useGetCategoryReportQuery(
        {
            startDate,
            endDate,
            currency: requestedCurrency,
            linkedUserId: selectedLinkedUserId,
            sessionUserId,
        },
        { skip: !currentDate.isValid(), refetchOnMountOrArgChange: Boolean(selectedLinkedUserId), refetchOnFocus: Boolean(selectedLinkedUserId) },
    );
    const currency = reportResponse?.metadata.currency ?? "";
    const internalTransfers = reportResponse?.metadata.internalTransfers;
    const internalTransferId = reportResponse?.metadata.internalTransferCategoryId;
    const transfersIncluded = reportResponse?.metadata.internalTransferAccountingMode === 1;
    const report = useMemo(() => {
        if (!reportResponse) return [];
        const ordinaryCategories = getCategoryReport(allCategories, reportResponse.data);
        if (!transfersIncluded || !internalTransferId || !internalTransfers) return ordinaryCategories;

        const transferRows = [
            { name: t("reports.internalTransfersIncomingBreakdown"), value: internalTransfers.amountReceived },
            { name: t("reports.internalTransfersOutgoingBreakdown"), value: -internalTransfers.amountSent },
        ];
        return [...ordinaryCategories, ...transferRows.filter(({ value }) => value !== 0).map(({ name, value }) => ({
            id: internalTransferId,
            key: "internal-transfer",
            name,
            description: "",
            isSystem: true,
            children: [],
            value,
            directValue: value,
            hasActivity: true,
        }))];
    }, [allCategories, internalTransferId, internalTransfers, reportResponse, t, transfersIncluded]);
    const sections = useMemo(
        () => getCategoryReportSections(report, showEmpty, sort, locale),
        [report, showEmpty, sort, locale],
    );

    useEffect(() => {
        setExpandedRows({});
    }, [startDate, endDate, selectedLinkedUserId]);

    useEffect(() => {
        if (!reportResponse || selectedLinkedUserId !== null) return;

        dispatch(reportActions.setDetails({
            title: reportResponse.metadata.name,
            items: reportResponse.data,
            currency: reportResponse.metadata.currency,
        }));
    }, [dispatch, reportResponse, selectedLinkedUserId]);

    const openTransactions = (item: CategoryReportNode, section: CategorySection) => {
        const metadata = reportResponse?.metadata;
        if (!metadata || !currentDate.isValid()) return;
        const start = dayjs(metadata.start?.slice(0, 10) ?? startDate);
        const end = dayjs(metadata.end?.slice(0, 10) ?? endDate);
        navigate(`/transactions${buildTransactionFilterSearch({
            ...transactionsDefaultFilter,
            range: [start.startOf("day").unix(), end.endOf("day").unix()],
            categoryIds: getContributingCategoryIds(item),
            analyticalFlow: item.isSystem ? section : undefined,
            activityMode: "all",
            reportCurrency: currency,
            ratePolicy: "category",
            reportEndAtStartOfDay: true,
            reportOwnerId: selectedLinkedUserId ?? sessionUserId,
        })}`);
    };

    const totals = useMemo(() => {
        return report.reduce(
            (acc, item) => {
                if (item.value > 0) {
                    acc.totalIncome += item.value;
                } else {
                    acc.totalExpenses += item.value;
                }
                return acc;
            },
            { totalIncome: 0, totalExpenses: 0 },
        );
    }, [report]);
    const totalBalance = totals.totalIncome + totals.totalExpenses;

    const formatters = useMemo(() => {
        const minorDigits = currency
            ? new Intl.NumberFormat(locale, { style: "currency", currency }).resolvedOptions().minimumFractionDigits ?? 2
            : 2;
        return {
            minorDigits,
            amount: createFixedAmountFormatter(locale, minorDigits),
            signedAmount: createFixedAmountFormatter(locale, minorDigits, "exceptZero"),
            share: new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 }),
        };
    }, [currency, locale]);
    const normalizeAmount = (value: number) => Math.abs(value) < 0.5 / 10 ** formatters.minorDigits ? 0 : value;
    const renderAmount = (amount: string) => <>{amount}{currency && <> <small>{currency}</small></>}</>;
    const renderMoney = (value: number) => renderAmount(formatters.amount.format(normalizeAmount(value)));
    const getShare = (value: number) => {
        const total = value > 0 ? totals.totalIncome : Math.abs(totals.totalExpenses);
        return total === 0 ? 0 : Math.abs(value) / total;
    };
    const getTone = (value: number) => value > 0 ? "income" : value < 0 ? "expense" : "neutral";

    const sectionLabels = { income: t("reports.income"), expense: t("reports.expenses") };
    const rows = categorySections.flatMap((section) => [
        { key: section, section },
        ...(openSections[section] ? toCategoryRows(sections[section].categories, section, section) : []),
    ]);

    const reportColumns: ColumnsType<CategoryTableRow> = [
        {
            title: t("reports.category"),
            key: "name",
            className: "category-report__name",
            width: "34%",
            onCell: ({ category }) => ({ colSpan: category ? 1 : 4 }),
            render: (_, { category, section }) => {
                if (category) {
                    return (
                        <button type="button" className="reports-link-button" onClick={() => openTransactions(category, section)}>
                            {category.name}
                        </button>
                    );
                }
                const expanded = openSections[section];
                return (
                    <button
                        type="button"
                        className="category-report__section-toggle"
                        data-tone={section}
                        aria-expanded={expanded}
                        onClick={() => setOpenSections((current) => ({ ...current, [section]: !current[section] }))}
                    >
                        {expanded ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
                        <span>{sectionLabels[section]}</span>
                        <span className="category-report__section-amount">
                            {renderMoney(section === "expense" ? Math.abs(sections[section].value) : sections[section].value)}
                        </span>
                    </button>
                );
            },
        },
        {
            title: t("reports.distribution"),
            key: "distribution",
            className: "category-report__distribution",
            onCell: hideSectionCell,
            render: (_, { category }) => category && (
                <div className="category-report__track" aria-hidden="true">
                    <div data-tone={getTone(category.value)} style={{ width: `${Math.min(1, getShare(category.value)) * 100}%` }} />
                </div>
            ),
        },
        {
            title: t("reports.share"),
            key: "share",
            className: "category-report__share",
            width: "12%",
            onCell: hideSectionCell,
            render: (_, { category }) => category && formatters.share.format(getShare(category.value)),
        },
        {
            title: t("reports.amount"),
            key: "value",
            className: "category-report__amount",
            width: "28%",
            onCell: hideSectionCell,
            render: (_, { category, section }) => category && (
                <span data-tone={category.value !== 0 && section === "expense" ? "expense" : getTone(category.value)}>
                    {renderMoney(section === "expense" ? Math.abs(category.value) : category.value)}
                </span>
            ),
        },
    ];

    const summary = [
        { key: "income", label: t("reports.income"), amount: formatters.amount.format(totals.totalIncome), tone: "income" },
        { key: "expense", label: t("reports.expenses"), amount: formatters.amount.format(Math.abs(totals.totalExpenses)), tone: "expense" },
        {
            key: "balance",
            label: t("reports.netCashFlow"),
            amount: formatters.signedAmount.format(normalizeAmount(totalBalance)),
            tone: getTone(normalizeAmount(totalBalance)),
            highlight: true,
        },
    ].map(({ amount, ...metric }) => ({
        ...metric,
        value: <ReportSummaryAmount amount={amount} currency={currency} />,
        amountWidth: amount.length * 0.62,
    }));

    const transferMetrics = internalTransfers && [
        { key: "received", label: t("reports.internalTransfersReceived"), value: renderMoney(internalTransfers.amountReceived) },
        { key: "sent", label: t("reports.internalTransfersSent"), value: renderMoney(-internalTransfers.amountSent) },
        { key: "net", label: t("reports.internalTransfersNetChange"), value: renderMoney(internalTransfers.netChange) },
        { key: "count", label: t("reports.internalTransfersCount"), value: internalTransfers.transactionCount },
    ];

    const summaryRows = report.filter((item) => item.hasActivity).map((item) => ({
        key: `${item.id}:${item.value < 0 ? "expense" : "income"}`,
        label: item.name,
        value: renderMoney(item.value),
        detail: item.value > 0 ? t("reports.income") : t("reports.expense"),
    }));

    return (
        <div className="reports-workspace category-report">
            <section className="report-summary" aria-label={t("reports.summaryTitle")}>
                <ReportSummaryMetrics metrics={summary} />
            </section>

            <section className="report-panel category-report__panel">
                <div className="category-report__controls">
                    <label className="category-report__control" htmlFor={`${controlsId}-empty`}>
                        <Switch id={`${controlsId}-empty`} size="small" checked={showEmpty} onChange={setShowEmpty} />
                        {t("reports.showEmptyCategories")}
                    </label>
                    <div className="category-report__control">
                        <label htmlFor={`${controlsId}-sort`}>{t("reports.categorySort")}</label>
                        <Select<CategorySort>
                            id={`${controlsId}-sort`}
                            size="small"
                            value={sort}
                            onChange={setSort}
                            options={[
                                { value: "amount", label: t("reports.categorySortAmount") },
                                { value: "name", label: t("reports.categorySortName") },
                                { value: "default", label: t("reports.categorySortDefault") },
                            ]}
                        />
                    </div>
                </div>
                <Spin spinning={isLoading}>
                    <div className="report-table-wrap">
                        <Table
                            className="report-table"
                            rowKey="key"
                            rowClassName={(record) => record.category ? "category-report__category-row" : "category-report__section-row"}
                            columns={reportColumns}
                            components={categoryTableComponents}
                            onRow={() => ({ role: "row" })}
                            expandable={{
                                indentSize: 12,
                                expandIcon: ({ expanded, record, onExpand }) => {
                                    if (!record.category) return null;
                                    if (!record.children?.length) return <span className="category-report__toggle-spacer" aria-hidden="true" />;
                                    return (
                                        <button
                                            type="button"
                                            className="category-report__toggle"
                                            aria-expanded={expanded}
                                            aria-label={t(expanded ? "reports.collapseCategory" : "reports.expandCategory", { category: record.category.name })}
                                            onClick={(event) => onExpand(record, event)}
                                        >
                                            {expanded ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
                                        </button>
                                    );
                                },
                                onExpand: (expanded, record) => {
                                    const parentKey = record.parentKey;
                                    if (!parentKey) return;
                                    setExpandedRows((current) => {
                                        const next = { ...current };
                                        if (expanded) next[parentKey] = record.key;
                                        else delete next[parentKey];
                                        return next;
                                    });
                                },
                                expandedRowKeys: Object.values(expandedRows),
                            }}
                            dataSource={rows}
                            pagination={false}
                            tableLayout="fixed"
                            sticky
                        />
                    </div>
                    {!isLoading && categorySections.every((section) => sections[section].categories.length === 0) && (
                        <p className="category-report__empty">{t("categories.empty")}</p>
                    )}
                </Spin>
            </section>

            {internalTransfers && transferMetrics && (
                <details
                    className="category-report__transfers"
                    key={`${startDate}:${selectedLinkedUserId}`}
                    open={internalTransfers.transactionCount > 0}
                >
                    <summary>
                        <span className="category-report__transfers-title">{t("reports.internalTransfers")}</span>
                        <span className="category-report__transfers-preview">
                            {transferMetrics.slice(0, 2).map(({ key, label, value }) => (
                                <span key={key}>{label}: <span className="category-report__transfer-value">{value}</span></span>
                            ))}
                        </span>
                        <ChevronRight size={16} aria-hidden="true" />
                    </summary>
                    {transfersIncluded && internalTransfers.transactionCount > 0 && (
                        <p className="category-report__transfers-note">{t("reports.internalTransfersIncluded")}</p>
                    )}
                    <ReportSummaryMetrics metrics={transferMetrics} />
                </details>
            )}

            {summaryRows.length > 0 && (
                <ReportAccessibleSummary
                    title={t("reports.categorySummaryTitle")}
                    caption={t("reports.categorySummaryCaption")}
                    labelHeader={t("reports.category")}
                    valueHeader={t("reports.amount")}
                    rows={summaryRows}
                />
            )}
        </div>
    );
};

export default ReportCategory;
