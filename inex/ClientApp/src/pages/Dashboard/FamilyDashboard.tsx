import { useEffect, useId, useState, type ReactNode } from "react";
import { DatePicker, Popover, Spin } from "antd";
import dayjs from "dayjs";
import { ChevronLeft, ChevronRight, CircleHelp, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import BasicPage from "../../layouts/BasicPage";
import { InExButton, Num } from "../../components/primitives";
import type { ConsolidatedFamilyCategory, FamilyStatistics, FamilyTotals } from "../../model/Report/FamilyStatistics";
import { useAppDispatch, useAppSelector } from "../../store/hooks";
import { useGetFamilyStatisticsQuery } from "../../store/report/report-api";
import { linkedAccountActions } from "../../store/linkedAccount/linked-account-slice";
import { fetchLinkedAccountContext } from "../../store/linkedAccount/linked-account-actions";
import ReportSummaryMetrics from "../Reports/ReportSummaryMetrics";
import { ExpenseDistribution } from "./ExpenseDistribution";
import { IncomeDistribution } from "./IncomeDistribution";
import { rankDashboardCategorySlices, type DashboardCategorySlice } from "./dashboard-utils";
import { isSupportedDashboardMonth, useDashboardMonth } from "./useDashboardMonth";
import "./family-dashboard.css";

const COLORS = ["#d87366", "#e8a15b", "#9c89ca", "#739fc6", "#d9ac50", "#319b88", "#69b6c7", "#ce81a0"];
const metricKeys = ["balance", "income", "expenses", "surplus"] as const;
type MetricKey = typeof metricKeys[number];

const categoryKey = (id: number | null) => id === null ? "unmapped" : `family:${id}`;

function categorySlices(categories: ConsolidatedFamilyCategory[], unmappedLabel: string, otherLabel?: string): DashboardCategorySlice[] {
    const slices: DashboardCategorySlice[] = categories.map((category, index) => ({
        key: categoryKey(category.categoryId),
        id: category.categoryId,
        label: category.name ?? unmappedLabel,
        color: category.categoryId === null ? "var(--fg-3)" : COLORS[index % COLORS.length],
        amount: category.amount,
        categoryIds: category.categoryId === null ? [] : [category.categoryId],
        parentId: null,
        isOther: false,
    }));

    if (!otherLabel) return slices;
    const unmapped = slices.find((slice) => slice.id === null);
    const ranked = rankDashboardCategorySlices(slices.filter((slice) => slice.id !== null), otherLabel, unmapped ? 7 : 8);
    if (unmapped) ranked.push(unmapped);
    return ranked.sort((left, right) => Number(left.isOther) - Number(right.isOther) || right.amount - left.amount);
}

function FamilyMemberComparison({ data, renderAmount }: {
    data: FamilyStatistics;
    renderAmount: (totals: FamilyTotals, key: MetricKey) => ReactNode;
}) {
    const { t } = useTranslation();
    const titleId = useId();
    const columns = [
        ...data.participants.map((member) => ({
            key: String(member.userId),
            label: member.username,
            master: member.isMaster,
            totals: member.totals,
        })),
        { key: "total", label: t("dashboard.family.total"), master: false, totals: data.totals },
    ];
    const memberLabel = (label: string, master: boolean) => <>{label}{master && <small>{t("dashboard.family.master")}</small>}</>;

    return <section className="visual-dashboard-card family-dashboard-comparison" data-qa="family-participants" aria-labelledby={titleId}>
        <h2 id={titleId}>{t("dashboard.family.participants")}</h2>
        <div className="family-dashboard-table-wrap" role="region" aria-labelledby={titleId} tabIndex={0}>
            <table aria-labelledby={titleId}>
                <thead><tr>
                    <th scope="col">{t("dashboard.family.metric")}</th>
                    {columns.map(({ key, label, master }) => <th scope="col" key={key}>{memberLabel(label, master)}</th>)}
                </tr></thead>
                <tbody>
                    {metricKeys.map((metric) => <tr key={metric}>
                        <th scope="row">{t(`dashboard.family.${metric}`)}</th>
                        {columns.map(({ key, totals }) => <td key={key}>{renderAmount(totals, metric)}</td>)}
                    </tr>)}
                </tbody>
            </table>
        </div>
        <div className="family-dashboard-members">
            {columns.map(({ key, label, master, totals }) => <section className="family-dashboard-member" key={key}>
                <h3>{memberLabel(label, master)}</h3>
                <dl>{metricKeys.map((metric) => <div key={metric}>
                    <dt>{t(`dashboard.family.${metric}`)}</dt>
                    <dd>{renderAmount(totals, metric)}</dd>
                </div>)}</dl>
            </section>)}
        </div>
    </section>;
}

const FamilyDashboard = () => {
    const { t, i18n } = useTranslation();
    const dispatch = useAppDispatch();
    const transferNoteId = useId();
    const [transferNoteOpen, setTransferNoteOpen] = useState(false);
    const userId = useAppSelector((state) => state.auth.user?.id);
    const links = useAppSelector((state) => state.linkedAccount.linkState?.linkedAccounts);
    const membershipKey = (links ?? []).map((account) => account.id).sort((a, b) => a - b).join(",");
    const { selectedMonth, currentMonth, isHistoricalMonth, selectMonth } = useDashboardMonth(true);
    const month = dayjs(`${selectedMonth}-01`);
    const query = useGetFamilyStatisticsQuery({
        year: Number(selectedMonth.slice(0, 4)), month: Number(selectedMonth.slice(5)),
        sessionUserId: userId ?? 0, membershipKey,
    }, { skip: !userId, refetchOnMountOrArgChange: true });
    // A refetch can change family membership. Clear every previous value while authorization is checked.
    const data = query.isFetching ? undefined : query.currentData;
    const unavailableAccess = query.error && "status" in query.error && query.error.status === 404;
    useEffect(() => {
        if (!unavailableAccess || !userId) return;
        dispatch(linkedAccountActions.familyScopeUnavailable());
        void dispatch(fetchLinkedAccountContext(userId));
    }, [dispatch, unavailableAccess, userId]);
    useEffect(() => {
        const refresh = () => { void query.refetch(); };
        window.addEventListener("focus", refresh);
        return () => window.removeEventListener("focus", refresh);
    }, [query.refetch]);

    const amount = (totals: FamilyTotals, key: MetricKey, summary = false) => {
        const value = totals[key];
        const complete = key === "balance" ? totals.balanceComplete : totals.cashFlowComplete;
        if (!complete || value === null) return <span className="family-dashboard-unavailable">{t("dashboard.family.unavailable")}</span>;
        const tone = key === "income" || (key === "surplus" && value >= 0.005) ? "income"
            : key === "expenses" || (key === "surplus" && value <= -0.005) ? "expense" : "neutral";
        return <Num currency={data?.currency} currencySize="sm" dataQa={summary ? `family-${key}-total` : undefined}
            accessibleLabel={t(`dashboard.family.${key}`)} fractionDigits={2} kind={summary ? tone : "neutral"}
            locale={i18n.language} signage={key === "surplus" ? "signed" : "negative-only"} suppressRoundedZeroSign wrap value={value} />;
    };
    const missing = (scope: "balance" | "cashFlow") => {
        const rates = Array.from(new Set(data?.missingRates.filter((rate) => rate.scope === scope)
            .map((rate) => `${rate.currency} (${rate.date.slice(0, 10)})`) ?? []));
        return <div className="family-dashboard-missing" data-qa={`family-missing-${scope}`} role="status">
            <strong>{t(scope === "balance" ? "dashboard.family.balance" : "dashboard.family.cashFlow")}</strong>
            <span>{rates.length ? t("dashboard.visual.ratesMissing", { currencies: rates.join(", ") }) : t("dashboard.family.unavailable")}</span>
            {scope === "balance" && data && !data.totals.cashFlowComplete && (
                <span>{t("dashboard.family.currency", { currency: data.currency })}</span>
            )}
        </div>;
    };
    const distributionState = {
        baseCurrency: data?.currency ?? "",
        pending: false,
        error: false,
        missingRates: [],
        unavailable: () => <div className="visual-dashboard-state">{t("dashboard.family.unavailable")}</div>,
    };
    const income = data?.consolidatedIncomeCategories ?? [];
    const expenses = data?.consolidatedExpenseCategories ?? [];
    const participantNames = new Map(data?.participants.map((participant) => [participant.userId, participant.username]));
    const distribution = (categories: ConsolidatedFamilyCategory[], total: number | null) => ({
        total, participantNames,
        contributions: new Map(categories.map((category) => [categoryKey(category.categoryId), category.participants])),
    });
    const unmappedLabel = t("dashboard.family.unmappedCategory");
    const showConfigure = !query.isError
        && data?.participants.some((participant) => participant.userId === userId && participant.isMaster);

    return <BasicPage title={t("dashboard.family.title")} subtitle={t("dashboard.family.readOnly")} frame="management" headerClassName="family-dashboard-header" extra={
        <div className="visual-dashboard-actions">
            <div className="visual-dashboard-month-controls" role="group" aria-label={t("dashboard.visual.monthLabel")}>
                <InExButton aria-label={t("dashboard.visual.previousMonth")} data-qa="family-month-previous" disabled={!isSupportedDashboardMonth(month.subtract(1, "month"))} icon={<ChevronLeft size={15} aria-hidden="true" />} kind="ghost" size="sm" onClick={() => selectMonth(month.subtract(1, "month"))} />
                <DatePicker allowClear={false} aria-label={t("dashboard.visual.monthLabel")} className="visual-dashboard-month-picker" data-qa="family-month-picker" disabledDate={(date) => !isSupportedDashboardMonth(date) || date.startOf("month").isAfter(dayjs(`${currentMonth}-01`))} format="MMMM YYYY" inputReadOnly onChange={selectMonth} picker="month" value={month} />
                <InExButton aria-label={t("dashboard.visual.nextMonth")} data-qa="family-month-next" disabled={!isHistoricalMonth} icon={<ChevronRight size={15} aria-hidden="true" />} kind="ghost" size="sm" onClick={() => selectMonth(month.add(1, "month"))} />
            </div>
            <InExButton aria-label={t("dashboard.family.refresh")} title={t("dashboard.family.refresh")}
                icon={<RefreshCw size={15} aria-hidden="true" />} kind="ghost" size="sm" disabled={query.isFetching} data-qa="family-refresh" onClick={() => void query.refetch()} />
            <Popover content={<div className="family-dashboard-transfer-note" id={transferNoteId} data-qa="family-transfer-note">{t("dashboard.family.transferNote")}</div>}
                open={transferNoteOpen} onOpenChange={setTransferNoteOpen} placement="bottomRight" trigger="click" destroyOnHidden>
                <span className="family-dashboard-info-anchor">
                    <InExButton aria-label={t("dashboard.family.transferNoteLabel")} aria-expanded={transferNoteOpen}
                        aria-controls={transferNoteOpen ? transferNoteId : undefined} aria-describedby={transferNoteOpen ? transferNoteId : undefined}
                        icon={<CircleHelp size={17} aria-hidden="true" />} kind="ghost" size="sm" data-qa="family-transfer-info"
                        onKeyDown={(event) => {
                            if (event.key === "Escape" && transferNoteOpen) {
                                event.stopPropagation();
                                setTransferNoteOpen(false);
                            }
                        }} />
                </span>
            </Popover>
            {showConfigure && <Link className="family-dashboard-configure" to="/dashboard/family-categories">
                {t("dashboard.family.configureCategories")}
            </Link>}
        </div>
    }>
        <div className="visual-dashboard-workspace family-dashboard" data-qa="family-dashboard" aria-busy={query.isFetching}>
            {query.isFetching || query.isLoading ? <div className="family-dashboard-loading" role="status"><Spin /><span>{t("dashboard.family.loading")}</span></div>
                : query.isError || !data ? <div className="visual-dashboard-state" role="alert"><span>{t("dashboard.family.error")}</span><InExButton kind="ghost" onClick={() => void query.refetch()}>{t("dashboard.family.refresh")}</InExButton></div>
                    : <>
                        <section className="report-summary" data-qa="family-summary" aria-label={t("dashboard.family.summary")}>
                            <ReportSummaryMetrics metrics={metricKeys.map((key) => ({
                                key,
                                label: t(`dashboard.family.${key}`),
                                value: amount(data.totals, key, true),
                                detail: key === "balance"
                                    ? <time data-qa="family-balance-date" dateTime={data.balanceDate.slice(0, 10)}>
                                        {t("dashboard.family.balanceScope", { date: new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium" }).format(dayjs(data.balanceDate.slice(0, 10)).toDate()) })}
                                    </time>
                                    : <time dateTime={selectedMonth}>{month.format("MMMM YYYY")}</time>,
                            }))} />
                        </section>
                        {!data.totals.balanceComplete && missing("balance")}
                        {!data.totals.cashFlowComplete && missing("cashFlow")}
                        <div className="family-dashboard-categories">
                            <ExpenseDistribution {...distributionState} slices={categorySlices(expenses, unmappedLabel, t("dashboard.family.otherCategories"))}
                                readOnly={distribution(expenses, data.totals.cashFlowComplete ? data.totals.expenses : null)} scopeKey={selectedMonth} />
                            <IncomeDistribution {...distributionState} slices={categorySlices(income, unmappedLabel)}
                                readOnly={distribution(income, data.totals.cashFlowComplete ? data.totals.income : null)} scopeKey={selectedMonth} variant="compact" />
                        </div>
                        <FamilyMemberComparison data={data} renderAmount={amount} />
                    </>}
        </div>
    </BasicPage>;
};

export default FamilyDashboard;
