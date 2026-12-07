import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Spin } from "antd";
import { useTranslation } from "react-i18next";
import { useNavigate, useOutletContext } from "react-router-dom";
import { InExButton, Num } from "../../components/primitives";
import { transactionsDefaultFilter } from "../../store/transactions/transactions-slice";
import { ExpenseDistribution } from "../Dashboard/ExpenseDistribution";
import { IncomeDistribution } from "../Dashboard/IncomeDistribution";
import {
    buildDashboardCategorySlices, hasDashboardCategoryChildren, type DashboardCategoryMode, type DashboardCategorySlice, type DashboardFlow,
} from "../Dashboard/dashboard-utils";
import { buildTransactionFilterSearch } from "../Transactions/transaction-filter-url";
import type { ReportsHubContext } from "../Reports";
import { getOverviewTransactionRange, type OverviewPeriod, type OverviewRange } from "./financial-overview-period";
import {
    createOverviewRounder, getOverviewCategoryAmountChange, getOverviewCategoryChanges, getOverviewSummary, getOverviewTotals,
} from "./financial-overview-comparison";
import OverviewChange from "./OverviewChange";
import ReportSummaryMetrics from "./ReportSummaryMetrics";
import { useFinancialOverviewData } from "./useFinancialOverviewData";

const flows = ["income", "expense"] as const;
type OverviewData = ReturnType<typeof useFinancialOverviewData>;
type CategoryParents = Partial<Record<DashboardFlow, number>>;

function useOverviewDistributions(
    conversion: OverviewData["conversion"] | undefined, categories: OverviewData["categories"],
    otherLabel: string, mode: DashboardCategoryMode, parents: CategoryParents, transferReceived: string, transferSent: string,
) {
    const rows = conversion?.rows;
    const missingRows = conversion?.missingRows;
    const grouped = useMemo(() => {
        if (!rows) return undefined;
        const build = (flow: DashboardFlow) => buildDashboardCategorySlices({
            categories, reportData: rows, flow, mode: "parent", otherLabel,
            internalTransferLabel: flow === "income" ? transferReceived : transferSent,
        });
        return { income: build("income"), expense: build("expense") };
    }, [rows, categories, otherLabel, transferReceived, transferSent]);
    const visible = useMemo(() => {
        if (!rows || !grouped) return undefined;
        const build = (flow: DashboardFlow) => mode === "parent" && parents[flow] == null
            ? grouped[flow] : buildDashboardCategorySlices({
                categories, reportData: rows, flow, mode, selectedParentId: parents[flow], otherLabel,
                internalTransferLabel: flow === "income" ? transferReceived : transferSent,
            });
        return { income: build("income"), expense: build("expense") };
    }, [rows, categories, mode, otherLabel, grouped, parents, transferReceived, transferSent]);
    const incomplete = useMemo(() => {
        if (!missingRows?.length) return undefined;
        const build = (flow: DashboardFlow) => buildDashboardCategorySlices({
            categories, reportData: missingRows, flow, mode, selectedParentId: parents[flow], otherLabel,
            internalTransferLabel: flow === "income" ? transferReceived : transferSent,
        });
        return { income: build("income"), expense: build("expense") };
    }, [missingRows, categories, mode, otherLabel, parents, transferReceived, transferSent]);
    return { grouped, visible, incomplete };
}

function OverviewResults({ data, range, comparing }: {
    data: OverviewData;
    range: OverviewRange;
    comparing: boolean;
}) {
    const { t, i18n } = useTranslation();
    const navigate = useNavigate();
    const [mode, setMode] = useState<DashboardCategoryMode>("parent");
    const [parents, setParents] = useState<CategoryParents>({});
    const { categories, currency, reference } = data;
    const lastResults = useRef<{ conversion: OverviewData["conversion"]; range: OverviewRange; currency: string }>();
    const last = lastResults.current;
    // An elapsed preset can request a different primary range on toggle. Keep the
    // settled report visible until that range is ready. This component is keyed by scope.
    const retained = data.pending && last?.currency === currency ? last : undefined;
    const conversion = retained?.conversion ?? data.conversion;
    const displayedRange = retained?.range ?? range;
    useEffect(() => {
        if (!data.pending && !data.error) lastResults.current = { conversion: data.conversion, range, currency };
    }, [data.conversion, data.pending, data.error, range, currency]);
    const otherLabel = t("dashboard.categories.other");
    const round = useMemo(() => createOverviewRounder(currency), [currency]);
    const transferReceived = t("reports.internalTransfersIncomingBreakdown");
    const transferSent = t("reports.internalTransfersOutgoingBreakdown");
    const primary = useOverviewDistributions(conversion, categories, otherLabel, mode, parents, transferReceived, transferSent);
    const previous = useOverviewDistributions(reference?.conversion, categories, otherLabel, mode, parents, transferReceived, transferSent);

    if (data.error) return (
        <Alert type="error" showIcon message={t("reports.overview.error")}
            action={data.retry && <InExButton kind="ghost" onClick={data.retry}>{t("reports.retry")}</InExButton>} />
    );
    if (data.pending && !retained) return (
        <div className="report-panel overview-loading" role="status">
            <Spin size="small" /> {t("reports.overview.loading")}
        </div>
    );

    const totals = getOverviewTotals(primary.grouped ?? { income: [], expense: [] });
    const missingRates = { income: conversion.incomeMissingRates, expense: conversion.expenseMissingRates };
    const missing = [...new Set([...missingRates.income, ...missingRates.expense])];
    const summary = getOverviewSummary(totals, round);
    const referenceSummary = previous.grouped && getOverviewSummary(getOverviewTotals(previous.grouped), round);
    const referenceRates = reference?.conversion;
    const referenceMissing = [...new Set([
        ...(referenceRates?.incomeMissingRates ?? []), ...(referenceRates?.expenseMissingRates ?? []),
    ])];
    const comparisonPending = Boolean(reference && (data.pending || reference.pending) && !reference.error);
    const comparisonReady = Boolean(reference && !data.pending && !reference.pending && !reference.error);
    const canCompare = (flow: DashboardFlow) => comparisonReady && !missingRates[flow].length
        && !(flow === "income" ? referenceRates?.incomeMissingRates.length : referenceRates?.expenseMissingRates.length);
    const result = summary.result;
    const resultTone = result > 0 ? "income" : result < 0 ? "expense" : "neutral";
    const reportLabel = (key: string) => t(`reports.overview.${key}`);
    const formatMoney = (value: number, tone: "income" | "expense" | "neutral", signed = false) => (
        <Num value={value} kind={tone} currency={currency} currencySize="sm" fractionDigits="currency"
            locale={i18n.language} signage={signed ? "signed" : "color-only"} suppressRoundedZeroSign wrap />
    );
    const comparisonDetail = (metric: DashboardFlow | "result") => {
        if (!comparing) return undefined;
        const available = metric === "result" ? flows.every(canCompare) : canCompare(metric);
        const change = available && referenceSummary ? round(summary[metric] - referenceSummary[metric]) : undefined;
        return <OverviewChange change={change} currency={currency} metric={metric} pending={comparisonPending} />;
    };

    const categoryComparison = (flow: DashboardFlow) => {
        if (!comparing) return undefined;
        const slices = primary.visible?.[flow] ?? [];
        const changes = comparisonReady && previous.visible ? getOverviewCategoryChanges(
            slices, previous.visible[flow], round, primary.incomplete?.[flow], previous.incomplete?.[flow],
        ) : [];
        const byId = new Map(changes.map((change) => [change.id, change]));
        const renderChange = ({ id, amount, members }: DashboardCategorySlice, descriptionId: string) => {
            let change = byId.get(id)?.change;
            // Other follows the membership of the current legend, even when the previous ranking differs.
            if (members) {
                const referenceAmounts = members.map((member) => {
                    const match = byId.get(member.id);
                    return match?.change === undefined ? undefined : match.referenceAmount;
                });
                if (referenceAmounts.every((value) => value !== undefined)) {
                    const reference = referenceAmounts.reduce((sum, value) => sum + value, 0);
                    change = getOverviewCategoryAmountChange(amount, reference, round);
                }
            }
            return <OverviewChange change={change} currency={currency} metric={flow}
                pending={comparisonPending} descriptionId={descriptionId} compact />;
        };
        const labels = new Map<string | undefined, number>();
        for (const entry of changes) labels.set(entry.label, (labels.get(entry.label) ?? 0) + 1);
        const getLabel = ({ id, label }: Pick<DashboardCategorySlice, "id"> & { label?: string }) => {
            if (!label || id == null || (labels.get(label) ?? 0) < 2) return label ?? "";
            const key = categories.find((category) => category.id === id)?.key || id;
            return `${label} (${key})`;
        };
        const disclosure = (entries: typeof changes, label: string) => {
            if (!entries.length) return null;
            return (
                <details className="overview-category-disclosure" key={`${label}:${mode}:${parents[flow] ?? "all"}`}>
                    <summary>{t(`reports.overview.${label}`, { count: entries.length })}</summary>
                    <ul>
                        {entries.map(({ id, label, change }) => (
                            <li key={id}>
                                <span>{getLabel({ id, label })}</span>
                                <OverviewChange change={change} currency={currency} metric={flow} compact />
                            </li>
                        ))}
                    </ul>
                </details>
            );
        };
        const previousOnly = disclosure(changes.filter(({ referenceOnly }) => referenceOnly),
            flow === "income" ? "noCurrentCategoryIncome" : "noCurrentCategorySpending");
        const unavailable = missingRates[flow].length > 0 && disclosure(changes.filter(({ referenceOnly }) => !referenceOnly),
            flow === "income" ? "unavailableIncomeDistributionChanges" : "unavailableExpenseDistributionChanges");
        return { comparison: { renderChange }, previousOnly, unavailable };
    };
    const expenseComparison = categoryComparison("expense");
    const incomeComparison = categoryComparison("income");
    const hasDisclosures = expenseComparison?.previousOnly || expenseComparison?.unavailable
        || incomeComparison?.previousOnly || incomeComparison?.unavailable;

    const selectCategory = (flow: DashboardFlow, slice: DashboardCategorySlice) => {
        if (slice.id == null) return;
        if (mode === "parent" && parents[flow] == null && hasDashboardCategoryChildren(categories, slice.id)) {
            setParents((current) => ({ ...current, [flow]: slice.id ?? undefined }));
            return;
        }
        navigate(`/transactions${buildTransactionFilterSearch({
            ...transactionsDefaultFilter,
            range: getOverviewTransactionRange(displayedRange),
            categoryIds: slice.categoryIds,
            analyticalFlow: flow,
            reportOwnerId: data.reportOwnerId,
            reportCurrency: currency,
        })}`);
    };
    const distributionProps = (flow: DashboardFlow, comparison: ReturnType<typeof categoryComparison>) => {
        const slices = primary.visible?.[flow] ?? [];
        const labels = new Map<string, number>();
        for (const { label } of slices.flatMap((slice) => slice.members ?? [slice])) {
            labels.set(label, (labels.get(label) ?? 0) + 1);
        }
        return {
            baseCurrency: currency,
            categoryMode: mode,
            slices,
            parentName: categories.find((category) => category.id === parents[flow])?.name,
            scopeKey: data.scopeKey,
            pending: false,
            error: false,
            missingRates: missingRates[flow],
            unavailable: () => <div className="visual-dashboard-state" role="status">{reportLabel("distributionUnavailable")}</div>,
            onReturnToParents: () => setParents((current) => ({ ...current, [flow]: undefined })),
            onSelectCategory: (slice: DashboardCategorySlice) => selectCategory(flow, slice),
            period: {
                total: totals[flow],
                totalLabel: reportLabel(flow === "income" ? "periodIncome" : "periodExpenses"),
                emptyLabel: reportLabel(flow === "income" ? "emptyIncome" : "emptyExpenses"),
                getLabel: ({ id, label }: DashboardCategorySlice) => {
                    if (id == null || (labels.get(label) ?? 0) < 2) return label;
                    return `${label} (${categories.find((category) => category.id === id)?.key || id})`;
                },
                comparison: comparison?.comparison,
            },
        };
    };

    return (
        <>
            {missing.length > 0 && <Alert
                type="warning" showIcon
                message={t("dashboard.visual.ratesMissing", { currencies: missing.join(", ") })}
                action={<InExButton kind="ghost" size="sm" disabled={Boolean(retained)} onClick={data.retryRates}>{t("reports.retry")}</InExButton>}
            />}
            <section className="report-summary" aria-label={reportLabel("summary")}>
                <ReportSummaryMetrics reserveDetails metrics={[
                    ...flows.map((flow) => ({
                        key: flow,
                        label: reportLabel(flow === "income" ? "income" : "expenses"),
                        value: missingRates[flow].length ? reportLabel("unavailable") : formatMoney(totals[flow], flow),
                        detail: comparisonDetail(flow),
                    })),
                    {
                        key: "result", label: reportLabel("result"), highlight: true,
                        value: missing.length ? reportLabel("unavailable") : formatMoney(result, resultTone, true),
                        detail: comparisonDetail("result"),
                    },
                ]} />
            </section>
            <div className="overview-distributions">
                <ExpenseDistribution {...distributionProps("expense", expenseComparison)} categoryModeLabel={reportLabel("categoryMode")} onCategoryModeChange={(next) => {
                    setMode(next);
                    setParents({});
                }} />
                <IncomeDistribution {...distributionProps("income", incomeComparison)} variant="compact" canDrill={(slice) => (
                    mode === "parent" && parents.income == null && hasDashboardCategoryChildren(categories, slice.id)
                )} />
            </div>
            {hasDisclosures && <div className="report-panel overview-comparison-details">
                {expenseComparison?.previousOnly}
                {expenseComparison?.unavailable}
                {incomeComparison?.previousOnly}
                {incomeComparison?.unavailable}
            </div>}
            {reference?.error && <Alert type="warning" showIcon message={reportLabel("comparisonError")}
                action={<InExButton kind="ghost" size="sm" onClick={reference.retry}>{t("reports.retry")}</InExButton>} />}
            {reference && !reference.pending && !reference.error && referenceMissing.length > 0 && <Alert
                type="warning" showIcon
                message={t("reports.overview.comparisonRatesMissing", { currencies: referenceMissing.join(", ") })}
                action={<InExButton kind="ghost" size="sm" onClick={reference.retryRates}>{t("reports.retry")}</InExButton>}
            />}
        </>
    );
}

export default function ReportFinancialOverview() {
    const { t } = useTranslation();
    const { overviewPeriod, overviewComparison } = useOutletContext<ReportsHubContext & { overviewPeriod: OverviewPeriod }>();
    const range = overviewComparison?.primary ?? overviewPeriod.range;
    const data = useFinancialOverviewData(overviewPeriod.range, overviewComparison);
    let comparisonStatus = "";
    if (overviewComparison) {
        const reference = data.reference;
        const status = data.error || !reference || reference.error ? "comparisonUnavailable"
            : data.pending || reference.pending ? "comparisonLoading" : "comparisonReady";
        comparisonStatus = t(`reports.overview.${status}`);
    }

    return (
        <>
            <span className="overview-comparison-status" aria-live="polite" aria-atomic="true">{comparisonStatus}</span>
            <div className="reports-workspace financial-overview" aria-busy={data.pending}>
                <OverviewResults data={data} key={data.scopeKey} range={range} comparing={Boolean(overviewComparison)} />
            </div>
        </>
    );
}
