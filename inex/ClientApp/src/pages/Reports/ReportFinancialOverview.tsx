import { useMemo, useState } from "react";
import { Alert, Spin } from "antd";
import { useTranslation } from "react-i18next";
import { useNavigate, useOutletContext } from "react-router-dom";
import { InExButton, Num } from "../../components/primitives";
import { transactionsDefaultFilter } from "../../store/transactions/transactions-slice";
import { getCurrencyFractionDigits } from "../../utils/formatAmount";
import { ExpenseDistribution } from "../Dashboard/ExpenseDistribution";
import { IncomeDistribution } from "../Dashboard/IncomeDistribution";
import { IncomeExpenseComparison } from "../Dashboard/IncomeExpenseComparison";
import {
    buildDashboardCategorySlices, type DashboardCategoryMode, type DashboardCategorySlice, type DashboardFlow,
} from "../Dashboard/dashboard-utils";
import { buildTransactionFilterSearch } from "../Transactions/transaction-filter-url";
import type { ReportsHubContext } from "../Reports";
import { getOverviewTransactionRange, type OverviewPeriod, type OverviewRange } from "./financial-overview-period";
import ReportSummaryMetrics from "./ReportSummaryMetrics";
import { useFinancialOverviewData } from "./useFinancialOverviewData";

const flows = ["income", "expense"] as const;

function OverviewResults({ data, range }: { data: ReturnType<typeof useFinancialOverviewData>; range: OverviewRange }) {
    const { t, i18n } = useTranslation();
    const navigate = useNavigate();
    const [mode, setMode] = useState<DashboardCategoryMode>("parent");
    const [parents, setParents] = useState<Partial<Record<DashboardFlow, number>>>({});
    const { conversion, categories, currency } = data;
    const otherLabel = t("dashboard.categories.other");
    const parentDistributions = useMemo(() => {
        const build = (flow: DashboardFlow) => buildDashboardCategorySlices({
            categories, reportData: conversion.rows, flow, mode: "parent", otherLabel,
        });
        return { income: build("income"), expense: build("expense") };
    }, [conversion.rows, categories, otherLabel]);
    const distributions = useMemo(() => {
        const build = (flow: DashboardFlow) => mode === "parent" && parents[flow] == null
            ? parentDistributions[flow]
            : buildDashboardCategorySlices({
                categories, reportData: conversion.rows, flow, mode, selectedParentId: parents[flow], otherLabel,
            });
        return { income: build("income"), expense: build("expense") };
    }, [conversion.rows, categories, mode, otherLabel, parentDistributions, parents]);

    if (data.error) return (
        <Alert type="error" showIcon message={t("reports.overview.error")}
            action={data.retry && <InExButton kind="ghost" onClick={data.retry}>{t("reports.retry")}</InExButton>} />
    );
    if (data.pending) return (
        <div className="report-panel overview-loading" role="status">
            <Spin size="small" /> {t("reports.overview.loading")}
        </div>
    );

    const totals = {
        income: parentDistributions.income.reduce((sum, slice) => sum + slice.amount, 0),
        expense: parentDistributions.expense.reduce((sum, slice) => sum + slice.amount, 0),
    };
    const missingRates = { income: conversion.incomeMissingRates, expense: conversion.expenseMissingRates };
    const missing = [...new Set([...missingRates.income, ...missingRates.expense])];
    const amountFormat = new Intl.NumberFormat("en", { useGrouping: false, maximumFractionDigits: getCurrencyFractionDigits(currency) });
    const displayAmount = (value: number) => Number(amountFormat.format(value));
    const displayedIncome = displayAmount(totals.income);
    const displayedExpense = displayAmount(totals.expense);
    const result = displayAmount(displayedIncome - displayedExpense);
    const resultTone = result > 0 ? "income" : result < 0 ? "expense" : "neutral";
    const reportLabel = (key: string) => t(`reports.overview.${key}`);
    const formatMoney = (value: number, tone: "income" | "expense" | "neutral", signed = false) => (
        <Num value={value} kind={tone} currency={currency} currencySize="sm" fractionDigits="currency"
            locale={i18n.language} signage={signed ? "signed" : "color-only"} suppressRoundedZeroSign wrap />
    );

    const selectCategory = (flow: DashboardFlow, slice: DashboardCategorySlice) => {
        if (slice.id == null) return;
        if (mode === "parent" && parents[flow] == null && categories.some((category) => category.parentId === slice.id)) {
            setParents((current) => ({ ...current, [flow]: slice.id ?? undefined }));
            return;
        }
        navigate(`/transactions${buildTransactionFilterSearch({
            ...transactionsDefaultFilter,
            range: getOverviewTransactionRange(range),
            categoryIds: slice.categoryIds,
            type: flow,
        })}`);
    };
    const distributionProps = (flow: DashboardFlow) => ({
        baseCurrency: currency,
        categoryMode: mode,
        slices: distributions[flow],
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
        },
    });

    return (
        <>
            {missing.length > 0 && <Alert
                type="warning" showIcon
                message={t("dashboard.visual.ratesMissing", { currencies: missing.join(", ") })}
                action={<InExButton kind="ghost" size="sm" onClick={data.retryRates}>{t("reports.retry")}</InExButton>}
            />}
            <section className="report-summary" aria-label={reportLabel("summary")}>
                <ReportSummaryMetrics metrics={[
                    ...flows.map((flow) => ({
                        key: flow,
                        label: reportLabel(flow === "income" ? "income" : "expenses"),
                        value: missingRates[flow].length ? reportLabel("unavailable") : formatMoney(totals[flow], flow),
                    })),
                    {
                        key: "result", label: reportLabel("result"), highlight: true,
                        value: missing.length ? reportLabel("unavailable") : formatMoney(result, resultTone, true),
                    },
                ]} />
                {!missing.length && (displayedIncome > 0 || displayedExpense > 0) && (
                    <div className="overview-comparison">
                        <IncomeExpenseComparison income={displayedIncome} expense={displayedExpense} />
                    </div>
                )}
            </section>
            <div className="overview-distributions">
                <ExpenseDistribution {...distributionProps("expense")} categoryModeLabel={reportLabel("categoryMode")} onCategoryModeChange={(next) => {
                    setMode(next);
                    setParents({});
                }} />
                <IncomeDistribution {...distributionProps("income")} canDrill={(slice) => (
                    mode === "parent" && parents.income == null && categories.some((category) => category.parentId === slice.id)
                )} />
            </div>
        </>
    );
}

export default function ReportFinancialOverview() {
    const { overviewPeriod: { range } } = useOutletContext<ReportsHubContext & { overviewPeriod: OverviewPeriod }>();
    const data = useFinancialOverviewData(range);

    return (
        <div className="reports-workspace financial-overview" aria-busy={data.pending}>
            <OverviewResults data={data} key={data.scopeKey} range={range} />
        </div>
    );
}
