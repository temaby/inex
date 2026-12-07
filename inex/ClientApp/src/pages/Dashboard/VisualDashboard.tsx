import * as React from "react";
import { Alert, DatePicker, Spin } from "antd";
import dayjs from "dayjs";
import { ArrowDown, ArrowRight, ArrowUp, ArrowLeftRight, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { Link } from "react-router-dom";

import { InExButton, Num } from "../../components/primitives";
import BasicPage from "../../layouts/BasicPage";
import type { DashboardData } from "./useDashboardData";
import { ExpenseDistribution } from "./ExpenseDistribution";
import { IncomeDistribution } from "./IncomeDistribution";
import { IncomeExpenseComparison } from "./IncomeExpenseComparison";
import { VisualAccountDistribution } from "./VisualAccountDistribution";
import { getVisualDashboardFlowTitleKey } from "./visual-dashboard-copy";
import { isSupportedDashboardMonth } from "./useDashboardMonth";
import { dashboardFractionDigits, displayedDashboardAmount, formatDashboardMoney } from "./dashboard-money";
import { hasDashboardCategoryChildren } from "./dashboard-utils";
import "./visual-dashboard.css";

const VisualDashboard = ({ data }: { data: DashboardData }) => {
    const {
        t, i18n, navigate, selectedLinkedUserId, selectedLinkedAccount, visibleAccounts, hasReportingAccounts,
        baseCurrency, accountConversion, balancePanelLoading, balancePanelError,
        categoryPanelLoading, categoriesQuery,
        summaryQuery, cashFlowRatesLoading, missingCashFlowRates,
        internalTransfers, transfersIncluded, transferRatesLoading, openInternalTransfers,
        cashFlowConversion, hasCashFlow, cashFlowChartData, openFlow, categoryMode,
        setCategoryMode, expenseParentName, expenseAutoExpanded, expenseSlices, setExpenseParentId,
        incomeParentName, incomeAutoExpanded, incomeSlices, setIncomeParentId, selectCategory,
        categoryConversion, retryRates, effectiveDate,
        currentPeriodLabel, accountsQuery, accountBalancesQuery,
        selectedMonth, currentMonth, isHistoricalMonth, selectMonth, startDate, retryBalanceRates,
    } = data;
    const locale = i18n.language;
    const scopePending = accountsQuery.isLoading || (accountsQuery.isFetching && !accountsQuery.currentData);
    const categoryPending = scopePending || categoryPanelLoading
        || (categoriesQuery.isFetching && !categoriesQuery.currentData)
        || (summaryQuery.isFetching && !summaryQuery.currentData);
    const moneyPending = scopePending || balancePanelLoading
        || (accountBalancesQuery.isFetching && !accountBalancesQuery.currentData);
    const moneyError = accountsQuery.isError || accountBalancesQuery.isError
        || (!moneyPending && balancePanelError);
    const flowPending = scopePending || summaryQuery.isLoading || cashFlowRatesLoading
        || (summaryQuery.isFetching && !summaryQuery.currentData);
    const categoryError = accountsQuery.isError || categoriesQuery.isError || summaryQuery.isError;
    // Compare displayed totals without changing the source values or chart proportions.
    const monthlyResult = cashFlowConversion?.isComplete
        ? Math.round((displayedDashboardAmount(cashFlowConversion.income) - displayedDashboardAmount(Math.abs(cashFlowConversion.expense))) * 100) / 100
        : 0;
    const resultKey = !hasCashFlow ? internalTransfers && internalTransfers.recordCount > 0 ? "resultTransfersOnly" : "resultNoActivity" : monthlyResult > 0 ? "resultPositive"
        : monthlyResult < 0 ? "resultNegative" : "resultEqual";

    const unavailable = (currencies: string[], onRetry = retryRates) => (
        <div className="visual-dashboard-state" role="status">
            <strong>{t("dashboard.unavailable.title")}</strong>
            <span>{t("dashboard.visual.ratesMissing", { currencies: currencies.join(", ") })}</span>
            <InExButton kind="ghost" onClick={onRetry} size="sm">{t("dashboard.unavailable.retry")}</InExButton>
        </div>
    );

    const distributionState = {
        baseCurrency, categoryMode, scopeKey: `${selectedLinkedUserId}:${currentPeriodLabel}:${transfersIncluded}`,
        pending: categoryPending, error: categoryError, unavailable,
    };

    return (
        <div className="visual-dashboard-page">
        <BasicPage
            extra={(
                <div className="visual-dashboard-actions">
                    <div className="visual-dashboard-month-controls" data-qa="visual-month-controls" role="group" aria-label={t("dashboard.visual.monthLabel")}>
                        <InExButton aria-label={t("dashboard.visual.previousMonth")} data-qa="visual-month-previous" disabled={!isSupportedDashboardMonth(dayjs(`${selectedMonth}-01`).subtract(1, "month"))} icon={<ChevronLeft size={15} />} kind="ghost" size="sm" onClick={() => selectMonth(dayjs(`${selectedMonth}-01`).subtract(1, "month"))} />
                        <DatePicker
                            allowClear={false}
                            aria-label={t("dashboard.visual.monthLabel")}
                            className="visual-dashboard-month-picker"
                            data-qa="visual-month-picker"
                            disabledDate={(date) => !isSupportedDashboardMonth(date) || date.startOf("month").isAfter(dayjs(`${currentMonth}-01`))}
                            format="MMMM YYYY"
                            inputReadOnly
                            onChange={selectMonth}
                            picker="month"
                            value={dayjs(`${selectedMonth}-01`)}
                        />
                        <InExButton aria-label={t("dashboard.visual.nextMonth")} data-qa="visual-month-next" disabled={!isHistoricalMonth} icon={<ChevronRight size={15} />} kind="ghost" size="sm" onClick={() => selectMonth(dayjs(`${selectedMonth}-01`).add(1, "month"))} />
                    </div>
                    {isHistoricalMonth ? <InExButton data-qa="visual-month-current" kind="ghost" size="sm" onClick={() => selectMonth(dayjs(`${currentMonth}-01`))}>{t("dashboard.visual.currentMonth")}</InExButton> : null}
                    <InExButton icon={<Plus size={16} style={{ flexShrink: 0 }} />} kind="primary" onClick={() => navigate("/transactions?create=true")}>
                        {t("dashboard.addTransaction")}
                    </InExButton>
                </div>
            )}
            frame="management"
            title={t("dashboard.title")}
            subtitle={t("dashboard.subtitle")}
        >
            <div className="visual-dashboard-workspace" data-qa="visual-dashboard">
                {selectedLinkedUserId !== null ? (
                    <Alert message={t("linkedAccount.readOnly", { username: selectedLinkedAccount?.username ?? "" })} showIcon type="info" />
                ) : null}
                <div className="visual-dashboard-grid">
                    <ExpenseDistribution
                        {...distributionState}
                        autoExpanded={expenseAutoExpanded}
                        missingRates={categoryConversion.expenseMissingRates}
                        onCategoryModeChange={setCategoryMode}
                        onReturnToParents={() => setExpenseParentId(null)}
                        onSelectCategory={(slice) => selectCategory("expense", slice)}
                        parentName={expenseParentName}
                        slices={expenseSlices}
                    />

                    <div className="visual-dashboard-right-column">
                    <section aria-labelledby="visual-money-title" className="visual-dashboard-card visual-dashboard-money" data-qa="visual-money">
                        <header>
                            <h2 id="visual-money-title">{t("dashboard.visual.moneyTitle")}</h2>
                            <p><span data-qa="visual-balance-now">{t("dashboard.visual.balanceNow")}</span>{" · "}<span>{t("dashboard.visual.moneyHint")}</span></p>
                        </header>
                        <Spin spinning={moneyPending} tip={t("dashboard.balance.loading")}>
                            {moneyError ? (
                                <div className="visual-dashboard-state" role="alert">{t("dashboard.balance.error")}</div>
                            ) : moneyPending ? <div className="visual-dashboard-state visual-dashboard-state--loading" /> : visibleAccounts.length === 0 ? (
                                <div className="visual-dashboard-state" role="status">
                                    <span>{t("dashboard.visual.accountsEmpty")}</span>
                                    <Link to="/accounts">{t("dashboard.balance.manageAccounts")}</Link>
                                </div>
                            ) : accountConversion.isComplete ? (
                                    <div className="visual-dashboard-money__total">
                                        <Num accessibleLabel={t("dashboard.visual.totalBalance", { currency: baseCurrency })} dataQa="visual-balance-total" fractionDigits={dashboardFractionDigits(accountConversion.value)} currency={baseCurrency} currencySize="sm" kind={accountConversion.value < 0 ? "expense" : "neutral"} locale={locale} signage="negative-only" value={accountConversion.value} />
                                        <p>{t("dashboard.balance.metadata", { count: visibleAccounts.length, date: effectiveDate })}</p>
                                    </div>
                                ) : unavailable(accountConversion.unavailableCurrencies, retryBalanceRates)}
                        </Spin>
                        <VisualAccountDistribution data={data} error={moneyError} key={selectedLinkedUserId ?? "self"} pending={moneyPending} />
                    </section>

                    <IncomeDistribution
                        {...distributionState}
                        autoExpanded={incomeAutoExpanded}
                        canDrill={(slice) => hasDashboardCategoryChildren(categoriesQuery.currentData ?? [], slice.id)}
                        missingRates={categoryConversion.incomeMissingRates}
                        onReturnToParents={() => setIncomeParentId(null)}
                        onSelectCategory={(slice) => selectCategory("income", slice)}
                        parentName={incomeParentName}
                        slices={incomeSlices}
                    />
                    </div>

                    <section aria-labelledby="visual-flow-title" className="visual-dashboard-card visual-dashboard-flow" data-qa="visual-flow">
                        <div className="visual-dashboard-card__header"><div><h2 id="visual-flow-title">{t(getVisualDashboardFlowTitleKey(startDate))}</h2></div></div>
                        <Spin spinning={flowPending} tip={t("dashboard.cashFlow.loading")}>
                            {accountsQuery.isError || summaryQuery.isError ? (
                                <div className="visual-dashboard-state" role="alert">{t("dashboard.cashFlow.error")}</div>
                            ) : flowPending ? <div className="visual-dashboard-state visual-dashboard-state--loading" />
                                : cashFlowConversion && !cashFlowConversion.isComplete ? unavailable(missingCashFlowRates) : (
                                    <div className="visual-dashboard-flow__layout">
                                        <div className="visual-dashboard-flow__bars" aria-label={t("dashboard.cashFlow.summaryTitle")}>
                                            <IncomeExpenseComparison
                                                income={cashFlowChartData[0].value}
                                                expense={cashFlowChartData[1].value}
                                                renderRow={(flow, bar) => {
                                                    const item = cashFlowChartData[flow === "income" ? 0 : 1];
                                                    return (
                                                        <button disabled={!hasReportingAccounts} data-flow={flow} className={`visual-dashboard-flow__row visual-dashboard-flow__row--${flow}`} onClick={() => openFlow(flow)} type="button">
                                                            <span className="visual-dashboard-flow__label">{flow === "income" ? <ArrowUp size={16} aria-hidden="true" /> : <ArrowDown size={16} aria-hidden="true" />}{item.label}</span>
                                                            <Num currency={baseCurrency} currencySize="sm" fractionDigits={dashboardFractionDigits(item.value)} kind={flow} locale={locale} signage="negative-only" value={flow === "income" ? item.value : -item.value} />
                                                            {bar}
                                                        </button>
                                                    );
                                                }}
                                            />
                                        </div>
                                        <div data-qa="visual-flow-result" className={`visual-dashboard-result visual-dashboard-result--${monthlyResult < 0 ? "negative" : monthlyResult > 0 ? "positive" : "neutral"}`} role="status">
                                            <span aria-hidden="true" className="visual-dashboard-result__icon">{monthlyResult < 0 ? <ArrowDown size={23} /> : monthlyResult > 0 ? <ArrowUp size={23} /> : <ArrowRight size={23} />}</span>
                                            <p>{t(`dashboard.visual.${resultKey}`, { amount: formatDashboardMoney(Math.abs(monthlyResult), locale, baseCurrency) })}</p>
                                        </div>
                                    </div>
                                )}
                        </Spin>
                        {!scopePending && !accountsQuery.isError && !summaryQuery.isError && !summaryQuery.isLoading
                            && !(summaryQuery.isFetching && !summaryQuery.currentData)
                            && internalTransfers && internalTransfers.recordCount > 0 ? (
                            <section className="visual-dashboard-transfers" data-qa="visual-internal-transfers" aria-labelledby="visual-transfers-title">
                                <div className="visual-dashboard-transfers__header">
                                    <h3 id="visual-transfers-title"><ArrowLeftRight size={17} aria-hidden="true" />{t("dashboard.visual.transfersTitle")}</h3>
                                    <InExButton kind="ghost" size="sm" onClick={openInternalTransfers}>{t("dashboard.visual.transfersDetails")}</InExButton>
                                </div>
                                {transfersIncluded && <p className="visual-dashboard-transfers__note">{t("reports.internalTransfersIncluded")}</p>}
                                {transferRatesLoading ? <span role="status">{t("dashboard.cashFlow.loading")}</span>
                                    : !internalTransfers.isComplete ? (
                                        <div className="visual-dashboard-transfers__unavailable" role="status">
                                            <span>{t("dashboard.visual.ratesMissing", { currencies: Array.from(new Set(internalTransfers.warnings.map((warning) => `${warning.currency} (${warning.date})`))).join(", ") })}</span>
                                            <InExButton kind="ghost" size="sm" onClick={retryRates}>{t("dashboard.unavailable.retry")}</InExButton>
                                        </div>
                                    ) : (
                                        <dl className="visual-dashboard-transfers__totals">
                                            {([
                                                ["sent", "transfersSent", internalTransfers.amountSent],
                                                ["received", "transfersReceived", internalTransfers.amountReceived],
                                                ["net", "transfersNet", internalTransfers.netChange],
                                            ] as const).map(([key, label, value]) => (
                                                <div key={key}>
                                                    <dt>{t(`dashboard.visual.${label}`)}</dt>
                                                    <dd><Num currency={baseCurrency} currencySize="sm" dataQa={`visual-transfers-${key}`} fractionDigits={2} kind="transfer" locale={locale} signage={key === "net" ? "signed" : "negative-only"} value={key === "net" ? Number(value.toFixed(2)) : value} /></dd>
                                                </div>
                                            ))}
                                        </dl>
                                    )}
                            </section>
                        ) : null}
                    </section>
                </div>
            </div>
        </BasicPage>
        </div>
    );
};

export default VisualDashboard;
