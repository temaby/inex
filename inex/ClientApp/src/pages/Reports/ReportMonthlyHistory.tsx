import { useMemo } from "react";
import { Alert, Button, Spin } from "antd";
import dayjs from "dayjs";
import { useTranslation } from "react-i18next";
import { useNavigate, useOutletContext } from "react-router-dom";
import { useGetHistoryReportQuery } from "../../store/report/report-api";
import { useAppSelector } from "../../store/hooks";
import { transactionsDefaultFilter } from "../../store/transactions/transactions-slice";
import { createFixedAmountFormatter } from "../../utils/formatAmount";
import type { ReportsHubContext } from "../Reports";
import { buildTransactionFilterSearch } from "../Transactions/transaction-filter-url";
import CashFlowChart from "./CashFlowChart";
import type { CashFlowSeries } from "./CashFlowChart";
import ReportAccessibleSummary from "./ReportAccessibleSummary";
import ReportSummaryMetrics, { ReportSummaryAmount } from "./ReportSummaryMetrics";
import "./cash-flow.css";

const ReportMonthlyHistory = () => {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const navigate = useNavigate();
  const { historyYear: year } = useOutletContext<ReportsHubContext>();
  const today = dayjs();
  const lastChartMonth = year < today.year() ? 12 : year === today.year() ? today.month() + 1 : 0;
  const sessionUserId = useAppSelector((state) => state.auth.user?.id);
  const selectedLinkedUserId = useAppSelector((state) => state.linkedAccount.selectedLinkedUserId);
  const selectedLinkedAccount = useAppSelector((state) => state.linkedAccount.linkState?.linkedAccounts.find(
    (account) => account.id === state.linkedAccount.selectedLinkedUserId,
  ));
  const currency = selectedLinkedAccount?.baseCurrency ?? "USD";
  const { currentData: historyResponse, error, isError, isFetching: isLoading, refetch } = useGetHistoryReportQuery({
    year,
    currency,
    linkedUserId: selectedLinkedUserId,
    sessionUserId,
  }, { refetchOnMountOrArgChange: Boolean(selectedLinkedUserId), refetchOnFocus: Boolean(selectedLinkedUserId) });
  const formatters = useMemo(() => {
    const currencyFormat = new Intl.NumberFormat(locale, { style: "currency", currency });
    const minorDigits = currencyFormat.resolvedOptions().minimumFractionDigits ?? 2;
    return {
      minorDigits,
      amount: createFixedAmountFormatter(locale, minorDigits),
      signedAmount: createFixedAmountFormatter(locale, minorDigits, "exceptZero"),
      shortMonth: new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" }),
      longMonth: new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }),
    };
  }, [locale, currency]);
  const history = useMemo(() => (historyResponse?.data ?? []).map((item) => {
    const monthDate = new Date(0);
    monthDate.setUTCFullYear(year, item.month - 1, 1);
    return {
      ...item,
      shortMonth: formatters.shortMonth.format(monthDate),
      longMonth: formatters.longMonth.format(monthDate),
    };
  }), [historyResponse, formatters, year]);

  if (isError) {
    const missingRates = error && "data" in error && typeof error.data === "object" && error.data !== null
      && "rule" in error.data && error.data.rule === "incomplete-cash-flow-data";
    return (
      <div className="reports-workspace cash-flow-report">
        <Alert
          type="error"
          message={t(missingRates ? "reports.historyRatesUnavailable" : "reports.historyReportError")}
          action={<Button onClick={() => void refetch()}>{t("reports.retry")}</Button>}
        />
      </div>
    );
  }

  if (!historyResponse) {
    return (
      <div className="reports-workspace cash-flow-report" role="status" aria-busy={isLoading}>
        <Spin size="small" /> {t("reports.historyLoading")}
      </div>
    );
  }

  const totals = history.reduce(
    (acc, curr) => ({
      income: acc.income + curr.income,
      expense: acc.expense + curr.expense,
      savings: acc.savings + curr.savings,
    }),
    { income: 0, expense: 0, savings: 0 },
  );
  const formatMetric = (value: number, key: CashFlowSeries) => {
    const normalized = Math.abs(value) < 0.5 / 10 ** formatters.minorDigits ? 0 : value;
    if (key === "savings") {
      return {
        amount: formatters.signedAmount.format(normalized),
        tone: normalized > 0 ? "income" : normalized < 0 ? "expense" : "neutral",
      };
    }
    return { amount: formatters.amount.format(Math.abs(normalized)), tone: key };
  };
  const formatMoney = (value: number, key: CashFlowSeries) => `${formatMetric(value, key).amount} ${currency}`;
  const metrics = [
    { key: "income", label: t("reports.income") },
    { key: "expense", label: t("reports.expenses") },
    { key: "savings", label: t("reports.netCashFlow") },
  ] as const;
  const summary = metrics.map(({ key, label }) => {
    const { amount, tone } = formatMetric(totals[key], key);
    return {
      key,
      label,
      tone,
      value: <ReportSummaryAmount amount={amount} currency={currency} />,
      amountWidth: amount.length * 0.62,
      highlight: key === "savings",
    };
  });
  const getMonthPath = (month: number) => {
    const start = dayjs(`${year}-${String(month).padStart(2, "0")}-01`);
    const lastDate = history.find((item) => item.month === month)?.periodEnd;
    const lastClosedDate = dayjs(new Date().toISOString().slice(0, 10));
    if (start.isAfter(lastClosedDate, "day") || lastDate === null) return undefined;
    const monthEnd = start.endOf("month");
    const end = lastDate ? dayjs(lastDate.slice(0, 10))
      : monthEnd.isAfter(lastClosedDate, "day") ? lastClosedDate : monthEnd;
    return `/transactions${buildTransactionFilterSearch({
      ...transactionsDefaultFilter,
      range: [start.startOf("day").unix(), end.endOf("day").unix()],
      analyticalFlow: "cashflow",
      activityMode: "all",
      reportCurrency: currency,
      ratePolicy: "history",
      reportOwnerId: selectedLinkedUserId ?? sessionUserId,
    })}`;
  };
  const summaryRows = history.map((item) => ({
    key: item.month,
    label: item.longMonth,
    value: formatMoney(item.savings, "savings"),
    detail: `${t("reports.income")}: ${formatMoney(item.income, "income")} | ${t("reports.expenses")}: ${formatMoney(item.expense, "expense")}`,
  }));

  return (
    <div className="reports-workspace cash-flow-report">
      <section className="report-summary" aria-label={t("reports.summaryTitle")}>
        <ReportSummaryMetrics metrics={summary} />
      </section>

      <CashFlowChart
        key={`${selectedLinkedUserId}:${year}:${currency}`}
        history={history}
        lastChartMonth={lastChartMonth}
        locale={locale}
        isLoading={isLoading}
        currency={currency}
        formatMetric={formatMetric}
        getMonthPath={getMonthPath}
        onOpenMonth={(month) => {
          const path = getMonthPath(month);
          if (path) navigate(path);
        }}
      />

      {summaryRows.length > 0 && (
        <ReportAccessibleSummary
          title={t("reports.historySummaryTitle")}
          caption={t("reports.historySummaryCaption")}
          labelHeader={t("reports.month")}
          valueHeader={t("reports.netCashFlow")}
          rows={summaryRows}
        />
      )}
    </div>
  );
};

export default ReportMonthlyHistory;
