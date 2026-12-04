import * as React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, DatePicker, message, Modal, Select } from "antd";
import dayjs from "dayjs";
import type { Dayjs } from "dayjs";
import { ArrowLeft, Download, Settings2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import BasicPage from "../layouts/BasicPage";
import { InExButton } from "../components/primitives";
import { useGetAccountsQuery } from "../store/accounts/accounts-api";
import { useAppSelector } from "../store/hooks";
import apiClient from "../utils/apiClient";
import FinancialOverviewPeriodControls from "./Reports/FinancialOverviewPeriodControls";
import {
    getOverviewComparisonPeriod, readOverviewPeriod, type OverviewComparisonPeriod, type OverviewPeriod,
} from "./Reports/financial-overview-period";
import "./Reports/reports.css";

export interface ReportsHubContext {
    period: Dayjs;
    periodLabel: string;
    historyYear: number;
    reportMonth: Dayjs;
    overviewPeriod?: OverviewPeriod;
    overviewComparison?: OverviewComparisonPeriod;
}

interface UserAccountSummary {
    id: number;
    username: string;
    email: string | null;
}

interface UserAccountLinkState {
    state: "unlinked" | "master" | "linked";
    linkedAccounts: UserAccountSummary[];
}

const dateFormat = "YYYY-MM";

const Reports = () => {
    const { t, i18n } = useTranslation();
    const location = useLocation();
    const navigate = useNavigate();
    const [hubPeriod, setHubPeriod] = useState(dayjs());
    const [compareOverview, setCompareOverview] = useState(false);
    const [isMonthlyPdfExporting, setIsMonthlyPdfExporting] = useState(false);
    const [isMonthlyPdfConfigurationOpen, setIsMonthlyPdfConfigurationOpen] = useState(false);
    const [selectedAccountIds, setSelectedAccountIds] = useState<number[]>([]);
    const [linkedAccounts, setLinkedAccounts] = useState<UserAccountSummary[]>([]);
    const [selectedLinkedUserIds, setSelectedLinkedUserIds] = useState<number[]>([]);
    const selectedLinkedUserId = useAppSelector((state) => state.linkedAccount.selectedLinkedUserId);
    const selectedLinkedAccount = useAppSelector((state) => state.linkedAccount.linkState?.linkedAccounts.find(
        (account) => account.id === state.linkedAccount.selectedLinkedUserId,
    ));
    const isLinkedMode = selectedLinkedUserId !== null;
    const selectedLinkedUserIdRef = useRef(selectedLinkedUserId);
    const normalizedPath = location.pathname.replace(/\/+$/, "").toLowerCase() || "/";
    const isOverview = normalizedPath === "/reports/overview";
    const activeAccountsQuery = useGetAccountsQuery(
        selectedLinkedUserId === null
            ? "active"
            : { mode: "active", linkedUserId: selectedLinkedUserId },
        { skip: isOverview },
    );
    const activeAccounts = activeAccountsQuery.currentData ?? [];

    const reportTitles: Record<string, string> = {
        "/reports": t("reports.title"),
        "/reports/overview": t("reports.overview.title"),
        "/reports/category": t("reports.categoryReport"),
        "/reports/budget": t("reports.budgetReport"),
        "/reports/history": t("reports.historyReport"),
    };

    const title = reportTitles[normalizedPath] || t("reports.title");
    const isHub = normalizedPath === "/reports";
    const isHistory = normalizedPath === "/reports/history";
    const isBudget = normalizedPath === "/reports/budget";
    const isCategory = normalizedPath === "/reports/category";
    const { selectedYear, selectedMonth } = useAppSelector((state) => state.budgetReport);
    const searchParams = new URLSearchParams(location.search);
    const now = dayjs();
    const overviewPeriod = isOverview ? readOverviewPeriod(searchParams, now) : undefined;
    const overviewComparisonPeriod = overviewPeriod && getOverviewComparisonPeriod(overviewPeriod, now);
    const overviewComparison = compareOverview ? overviewComparisonPeriod : undefined;
    const interval = searchParams.get("interval");
    const reportMonth = useMemo(() => {
        const requestedMonth = interval ? dayjs(interval, dateFormat) : null;
        if (isBudget) {
            return requestedMonth?.isValid() ? requestedMonth : dayjs(`${selectedYear}-${selectedMonth}`, "YYYY-M");
        }
        return requestedMonth ?? dayjs();
    }, [interval, isBudget, selectedYear, selectedMonth]);
    const requestedYear = Number(searchParams.get("year"));
    const historyYear = Number.isInteger(requestedYear) && requestedYear > 0 && requestedYear <= 9999
        ? requestedYear
        : dayjs().year();
    const periodLabel = useMemo(
        () => hubPeriod.toDate().toLocaleDateString(i18n.language, { month: "long", year: "numeric" }),
        [hubPeriod, i18n.language],
    );

    useEffect(() => {
        if (!isOverview) setCompareOverview(false);
    }, [isOverview]);

    useEffect(() => {
        selectedLinkedUserIdRef.current = selectedLinkedUserId;
        setIsMonthlyPdfConfigurationOpen(false);
        setSelectedAccountIds([]);
        setSelectedLinkedUserIds([]);
        setLinkedAccounts([]);
    }, [selectedLinkedUserId]);

    const handleMonthlyPdfExport = async (accountIds?: number[], linkedUserIds?: number[]) => {
        const requestedLinkedUserId = selectedLinkedUserId;
        setIsMonthlyPdfExporting(true);
        try {
            const response = await apiClient.get("/reports/monthly-pdf", {
                params: {
                    year: hubPeriod.year(),
                    month: hubPeriod.month() + 1,
                    ...(accountIds ? { accountIds } : {}),
                    ...(requestedLinkedUserId !== null ? { linkedUserId: requestedLinkedUserId } : {}),
                    ...(requestedLinkedUserId === null && linkedUserIds?.length ? { linkedUserIds } : {}),
                },
                paramsSerializer: { indexes: null },
                responseType: "blob",
            });
            if (selectedLinkedUserIdRef.current !== requestedLinkedUserId) {
                return false;
            }
            const url = URL.createObjectURL(response.data);
            const link = document.createElement("a");
            link.href = url;
            link.download = `inex-monthly-financial-report-${hubPeriod.format("YYYY-MM")}.pdf`;
            link.click();
            URL.revokeObjectURL(url);
            return true;
        } catch {
            message.error(t("reports.monthlyPdfExportError"));
            return false;
        } finally {
            setIsMonthlyPdfExporting(false);
        }
    };

    const openMonthlyPdfConfiguration = async () => {
        if (activeAccountsQuery.isError || activeAccountsQuery.isFetching) {
            message.error(t("reports.monthlyPdfAccountsLoadError"));
            return;
        }

        const requestedLinkedUserId = selectedLinkedUserId;
        setSelectedAccountIds(activeAccounts.map((account) => account.id));
        setSelectedLinkedUserIds([]);
        if (isLinkedMode) {
            setLinkedAccounts([]);
            setIsMonthlyPdfConfigurationOpen(true);
            return;
        }

        try {
            const response = await apiClient.get<UserAccountLinkState>("/auth/link-state");
            if (selectedLinkedUserIdRef.current !== requestedLinkedUserId) {
                return;
            }
            setLinkedAccounts(response.data.state === "master" ? response.data.linkedAccounts : []);
        } catch {
            if (selectedLinkedUserIdRef.current !== requestedLinkedUserId) {
                return;
            }
            message.error(t("reports.monthlyPdfLinkedAccountsLoadError"));
            return;
        }
        setIsMonthlyPdfConfigurationOpen(true);
    };

    const handleConfiguredMonthlyPdfExport = async () => {
        if (await handleMonthlyPdfExport(selectedAccountIds, selectedLinkedUserIds)) {
            setIsMonthlyPdfConfigurationOpen(false);
        }
    };

    const allReportsButton = (
        <InExButton
            kind="ghost"
            icon={<ArrowLeft size={16} aria-hidden="true" />}
            onClick={() => navigate("/reports")}
        >
            {t("reports.allReports")}
        </InExButton>
    );
    const extra = isHub ? (
        <div className="reports-hub-controls">
            <DatePicker
                picker="month"
                value={hubPeriod}
                format={dateFormat}
                allowClear={false}
                inputReadOnly
                disabledDate={(date) => date.endOf("month").isAfter(dayjs(), "month")}
                onChange={(date) => {
                    if (date) setHubPeriod(date);
                }}
                aria-label={t("reports.periodControl")}
            />
            <InExButton
                kind="default"
                icon={<Settings2 size={16} aria-hidden="true" />}
                disabled={activeAccountsQuery.isFetching}
                onClick={() => void openMonthlyPdfConfiguration()}
            >
                {t("reports.configure")}
            </InExButton>
            <InExButton
                kind="primary"
                icon={<Download size={16} aria-hidden="true" />}
                disabled={isMonthlyPdfExporting}
                onClick={() => void handleMonthlyPdfExport()}
            >
                {t("reports.monthlyPdfExport")}
            </InExButton>
        </div>
    ) : overviewPeriod && overviewComparisonPeriod ? (
        <FinancialOverviewPeriodControls
            period={overviewPeriod}
            comparison={overviewComparisonPeriod}
            comparing={compareOverview}
            onCompareChange={setCompareOverview}
            navigation={allReportsButton}
        />
    ) : (
        <div className={isHistory ? "reports-drill-actions cash-flow-actions" : "reports-drill-actions"}>
            <DatePicker
                picker={isHistory ? "year" : "month"}
                value={isHistory ? dayjs().year(historyYear) : reportMonth.isValid() ? reportMonth : null}
                format={isHistory ? "YYYY" : dateFormat}
                onChange={(date) => {
                    if (!date) return;
                    const query = isHistory ? `year=${date.year()}` : `interval=${date.format(dateFormat)}`;
                    navigate(`${location.pathname}?${query}`);
                }}
                allowClear={false}
                inputReadOnly
                aria-label={t(isHistory ? "reports.yearControl" : "reports.monthControl")}
            />
            {allReportsButton}
        </div>
    );

    return (
        <>
            <BasicPage
                frame="analytics"
                title={title}
                headerClassName={isOverview ? "inex-page-head--overview" : undefined}
                subtitle={isHub ? t("reports.subtitleHub") : isHistory || isCategory || isOverview ? undefined : t("reports.subtitleDrilldown")}
                extra={extra}
            >
                <div className="reports-route">
                    {isLinkedMode ? (
                        <Alert
                            className="reports-linked-alert"
                            message={t("linkedAccount.readOnly", {
                                username: selectedLinkedAccount?.username ?? "",
                            })}
                            showIcon
                            type="info"
                        />
                    ) : null}
                    <Outlet context={{
                        period: hubPeriod, periodLabel, historyYear, reportMonth, overviewPeriod, overviewComparison,
                    } satisfies ReportsHubContext} />
                </div>
            </BasicPage>
            <Modal
                title={t("reports.monthlyPdfConfigureTitle")}
                open={isMonthlyPdfConfigurationOpen}
                okText={t("reports.monthlyPdfConfigureExport")}
                cancelText={t("common.cancel")}
                confirmLoading={isMonthlyPdfExporting}
                okButtonProps={{ disabled: selectedAccountIds.length === 0 && selectedLinkedUserIds.length === 0 }}
                onCancel={() => setIsMonthlyPdfConfigurationOpen(false)}
                onOk={() => void handleConfiguredMonthlyPdfExport()}
            >
                <p>{t(isLinkedMode
                    ? "reports.monthlyPdfConfigureLinkedDescription"
                    : "reports.monthlyPdfConfigureDescription")}</p>
                {activeAccounts.length === 0 && linkedAccounts.length === 0 ? <p>{t("reports.monthlyPdfNoActiveAccounts")}</p> : null}
                {activeAccounts.length > 0 ? (
                    <>
                        <label htmlFor="monthly-pdf-accounts">{t("reports.monthlyPdfAccountsLabel")}</label>
                        <Select
                            id="monthly-pdf-accounts"
                            mode="multiple"
                            value={selectedAccountIds}
                            options={activeAccounts.map((account) => ({
                                value: account.id,
                                label: `${account.name} (${account.currency})`,
                            }))}
                            style={{ width: "100%", marginTop: 8 }}
                            onChange={setSelectedAccountIds}
                        />
                    </>
                ) : null}
                {linkedAccounts.length > 0 ? (
                    <>
                        <label htmlFor="monthly-pdf-linked-users">{t("reports.monthlyPdfLinkedUsersLabel")}</label>
                        <Select
                            id="monthly-pdf-linked-users"
                            mode="multiple"
                            value={selectedLinkedUserIds}
                            options={linkedAccounts.map((account) => ({
                                value: account.id,
                                label: account.email ? `${account.username} (${account.email})` : account.username,
                            }))}
                            style={{ width: "100%", marginTop: 8 }}
                            onChange={setSelectedLinkedUserIds}
                        />
                    </>
                ) : null}
            </Modal>
        </>
    );
};

export default Reports;
