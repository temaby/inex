import * as React from "react";
import { configureStore } from "@reduxjs/toolkit";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import dayjs from "dayjs";
import { Provider } from "react-redux";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

import { accountsApi } from "../../store/accounts/accounts-api";
import authSlice, { setCredentials } from "../../store/auth/auth-slice";
import budgetReportSlice from "../../store/budgetReport/budgetReport-slice";
import { categoriesApi } from "../../store/categories/categories-api";
import linkedAccountSlice from "../../store/linkedAccount/linked-account-slice";
import type { ExchangeRateItem } from "../../store/rates/rates-slice";
import ratesSlice from "../../store/rates/rates-slice";
import { reportApi } from "../../store/report/report-api";
import { transactionsApi } from "../../store/transactions/transactions-api";
import Reports from "../Reports";
import ReportFinancialOverview from "./ReportFinancialOverview";
import ReportList from "./ReportList";

const apiClientMock = vi.hoisted(() => Object.assign(
    vi.fn<(request: { url: string }) => Promise<unknown>>(),
    { get: vi.fn<(url: string, options?: { params: Record<string, unknown> }) => Promise<unknown>>() },
));

vi.mock("../../utils/apiClient", () => ({ default: apiClientMock }));

vi.mock("react-i18next", async (importOriginal) => ({
    ...await importOriginal<typeof import("react-i18next")>(),
    useTranslation: () => ({
        t: (key: string, options?: Record<string, unknown>) => [key, ...Object.values(options ?? {})].join(" "),
        i18n: { language: "en" },
    }),
}));

vi.mock("recharts", async (importOriginal) => ({
    ...await importOriginal<typeof import("recharts")>(),
    ResponsiveContainer: ({ children }: { children: React.ReactElement<{ width: number; height: number }> }) =>
        React.cloneElement(children, { width: 200, height: 200 }),
}));

const categories = [
    { id: 10, name: "Living" },
    { id: 11, name: "Groceries", parentId: 10 },
    { id: 12, name: "Transport" },
    { id: 20, name: "Salary" },
    { id: 30, name: "Internal transfers", isSystem: true, systemCode: "internal-transfer" },
    { id: 31, name: "Corrections", isSystem: true, systemCode: "correction" },
    { id: 32, name: "Transfers", isSystem: true, systemCode: "transfer" },
    { id: 33, name: "System subcategory", parentId: 30 },
];

const transaction = (categoryId: number, amount: number, accountCurrency = "USD") => ({
    accountId: 101,
    categoryId,
    amount,
    accountCurrency,
    created: "2024-12-31T23:59:59",
});

const activity = [
    transaction(20, 200.25),
    transaction(11, 10),
    transaction(11, -30),
    transaction(12, -20),
    transaction(30, 900, "CAD"),
    transaction(31, -800),
    transaction(32, 600),
    transaction(33, -500, "CAD"),
];

const transactionsResponse = (rows = activity) => ({
    data: { data: rows.map((row, index) => ({ ...row, id: index + 1 })) },
});
const categoriesResponse = { data: { data: categories } };
const currenciesResponse = { data: [{ id: 1, key: "USD", name: "US Dollar" }] };

const makeStore = () => configureStore({
    reducer: {
        auth: authSlice.reducer,
        linkedAccount: linkedAccountSlice.reducer,
        budgetReport: budgetReportSlice.reducer,
        rates: ratesSlice.reducer,
        [accountsApi.reducerPath]: accountsApi.reducer,
        [categoriesApi.reducerPath]: categoriesApi.reducer,
        [reportApi.reducerPath]: reportApi.reducer,
        [transactionsApi.reducerPath]: transactionsApi.reducer,
    },
    middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(
        accountsApi.middleware,
        categoriesApi.middleware,
        reportApi.middleware,
        transactionsApi.middleware,
    ),
    preloadedState: {
        auth: {
            accessToken: "test-session",
            expiresAt: Date.now() + 3_600_000,
            user: { id: 1, username: "self", email: "self@example.test", currencyId: 1, languageCode: "en" },
            isInitializing: false,
            error: null,
        },
        linkedAccount: {
            sessionUserId: 1,
            linkState: {
                state: "master" as const,
                masterAccount: null,
                linkedAccounts: [{ id: 2, username: "linked", email: null, baseCurrency: "PLN" }],
            },
            selectedLinkedUserId: null,
            loading: false,
            unavailable: false,
        },
    },
});

const Location = () => {
    const { pathname, search } = useLocation();
    return <output aria-label="Test route">{pathname}{search}</output>;
};

const renderReports = (entry = "/reports/overview", store = makeStore()) => render(
    <Provider store={store}>
        <MemoryRouter initialEntries={[entry]}>
            <Location />
            <Routes>
                <Route path="/reports" element={<Reports />}>
                    <Route index element={<ReportList />} />
                    <Route path="overview" element={<ReportFinancialOverview />} />
                </Route>
                <Route path="/transactions" element={<div>Transaction drill-down</div>} />
            </Routes>
        </MemoryRouter>
    </Provider>,
);

const requestedTransactions = () => apiClientMock.mock.calls
    .map(([{ url }]) => new URL(url, "https://inex.example.test"))
    .filter(({ pathname }) => pathname === "/transactions")
    .map(({ searchParams }) => searchParams);

describe("Financial Overview report", () => {
    let getTransactions: (params: URLSearchParams) => unknown;
    let cachedRates: ExchangeRateItem[];

    beforeEach(() => {
        vi.stubGlobal("matchMedia", (media: string) => ({
            media, matches: false, addListener: vi.fn(), removeListener: vi.fn(),
            addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
        }));
        apiClientMock.mockReset();
        apiClientMock.get.mockReset();
        getTransactions = () => transactionsResponse();
        cachedRates = [];
        apiClientMock.mockImplementation(async ({ url }: { url: string }) => {
            const request = new URL(url, "https://inex.example.test");
            switch (request.pathname) {
                case "/accounts": return { data: { data: [] } };
                case "/categories": return categoriesResponse;
                case "/currencies": return currenciesResponse;
                case "/transactions": return getTransactions(request.searchParams);
                default: throw new Error(`Unexpected request: ${url}`);
            }
        });
        apiClientMock.get.mockImplementation(async (url: string) => {
            if (url === "/currencies") return currenciesResponse;
            if (url === "/exchange/rates/cached") return { data: { data: cachedRates } };
            throw new Error(`Unexpected request: ${url}`);
        });
    });

    it("applies a custom range from the calendar", async () => {
        const user = userEvent.setup();
        const month = dayjs();
        const firstDay = month.date(12).format("YYYY-MM-DD");
        const lastDay = month.date(21).format("YYYY-MM-DD");
        renderReports();

        await user.click(screen.getByRole("combobox", { name: "reports.overview.presetControl" }));
        await user.click(screen.getByText("reports.overview.presets.custom"));
        await user.click(await screen.findByTitle(firstDay));
        expect(screen.getByRole("textbox", { name: "reports.overview.endDate" })).toHaveFocus();
        await user.click(await screen.findByTitle(lastDay));

        await waitFor(() => expect(screen.getByLabelText("Test route")).toHaveTextContent(`start=${firstDay}&end=${lastDay}`));
        await waitFor(() => expect(requestedTransactions().some((params) =>
            params.get("startDate") === `${firstDay}T00:00:00` && params.get("endDate") === `${lastDay}T23:59:59`,
        )).toBe(true));
    });

    afterEach(() => vi.unstubAllGlobals());

    it("opens from Reports and refreshes the entire view when a preset changes", async () => {
        const month = dayjs();
        const previousMonth = month.subtract(1, "month");
        const previousStart = previousMonth.startOf("month").format("YYYY-MM-DDTHH:mm:ss");
        let finishPrevious: ((response: ReturnType<typeof transactionsResponse>) => void) | undefined;
        getTransactions = (params) => params.get("startDate") === previousStart
            ? new Promise((resolve) => { finishPrevious = resolve; })
            : transactionsResponse();
        const user = userEvent.setup();
        renderReports("/reports");

        await user.click(screen.getByRole("button", { name: /reports\.overview\.title/ }));
        expect(await screen.findByRole("heading", { name: "reports.overview.title" })).toBeVisible();
        expect(screen.getByLabelText("Test route")).toHaveTextContent("/reports/overview");
        expect(await screen.findByText("Salary")).toBeVisible();
        expect(requestedTransactions()[0].get("startDate")).toBe(month.startOf("month").format("YYYY-MM-DDTHH:mm:ss"));
        expect(requestedTransactions()[0].get("endDate")).toBe(month.endOf("month").format("YYYY-MM-DDTHH:mm:ss"));
        expect(requestedTransactions()[0].get("mode")).toBe("active");

        await user.click(screen.getByRole("combobox", { name: "reports.overview.presetControl" }));
        await user.click(screen.getByText("reports.overview.presets.previousMonth"));
        await waitFor(() => expect(finishPrevious).toBeDefined());
        expect(screen.getByLabelText("Test route")).toHaveTextContent("period=previousMonth");
        expect(screen.getByRole("status", { name: "" })).toHaveTextContent("reports.overview.loading");
        expect(screen.queryByText("Salary")).not.toBeInTheDocument();
        expect(screen.queryByRole("region", { name: "reports.overview.summary" })).not.toBeInTheDocument();
        expect(requestedTransactions()[1].get("endDate")).toBe(previousMonth.endOf("month").format("YYYY-MM-DDTHH:mm:ss"));

        await act(async () => finishPrevious?.(transactionsResponse([])));
        expect(await screen.findByText("reports.overview.emptyIncome")).toBeVisible();
        expect(screen.getByText("reports.overview.emptyExpenses")).toBeVisible();
        expect(requestedTransactions()).toHaveLength(2);
        expect(apiClientMock.get).not.toHaveBeenCalledWith(expect.stringContaining("/exchange/rates/"), expect.anything());
    });

    it("uses custom inclusive dates and preserves them through category interactions", async () => {
        const user = userEvent.setup();
        const { container } = renderReports("/reports/overview?start=2024-12-31&end=2025-01-01");
        const expenses = await screen.findByRole("region", { name: "dashboard.visual.expensesTitle" });
        const income = await screen.findByRole("region", { name: "dashboard.visual.incomeTitle" });
        const living = await within(expenses).findByRole("button", { name: /Living 60% \$30\.00/ });
        expect(within(expenses).getByRole("button", { name: /Transport 40% \$20\.00/ })).toBeVisible();
        expect(within(income).getByRole("button", { name: /Salary 95\.2% \$200\.25/ })).toBeVisible();
        expect(within(income).getByRole("button", { name: /Living 4\.8% \$10\.00/ })).toBeVisible();
        expect(expenses.querySelectorAll(".recharts-pie-sector")).toHaveLength(2);
        expect(income.querySelectorAll(".recharts-pie-sector")).toHaveLength(2);
        const summary = within(screen.getByRole("region", { name: "reports.overview.summary" }));
        expect(summary.getByLabelText("primitives.kindLabel.income: 210.25 USD")).toBeVisible();
        expect(summary.getByLabelText("primitives.kindLabel.expense: 50.00 USD")).toBeVisible();
        expect(summary.getByLabelText("primitives.kindLabel.income: +160.25 USD")).toBeVisible();
        const bars = container.querySelectorAll<HTMLElement>('[data-qa="visual-flow-bar"]');
        expect(bars).toHaveLength(2);
        expect(bars[0].style.width).toBe("100%");
        expect(Number.parseFloat(bars[1].style.width)).toBeCloseTo(50 / 210.25 * 100);
        expect(requestedTransactions()[0].get("startDate")).toBe("2024-12-31T00:00:00");
        expect(requestedTransactions()[0].get("endDate")).toBe("2025-01-01T23:59:59");

        await user.click(living);
        expect(within(expenses).getByRole("button", { name: /Groceries 60% \$30\.00/ })).toBeVisible();
        await user.click(within(expenses).getByRole("button", { name: "dashboard.visual.backToCategories" }));
        await user.click(within(expenses).getByText("dashboard.visual.subcategories"));
        const groceries = within(expenses).getByRole("button", { name: /Living \/ Groceries 60% \$30\.00/ });
        expect(groceries).toBeVisible();
        expect(screen.getByLabelText("Test route")).toHaveTextContent("/reports/overview?start=2024-12-31&end=2025-01-01");
        expect(requestedTransactions()).toHaveLength(1);

        await user.click(groceries);
        expect(screen.getByText("Transaction drill-down")).toBeVisible();
        const drillDown = new URL(screen.getByLabelText("Test route").textContent ?? "", "https://inex.example.test");
        expect(drillDown.searchParams.get("filter")).toBe("categoryIds:11;start:2024-12-31;end:2025-01-01;type:expense;");
    });

    it("keeps the same date range while switching owner and hides incomplete linked totals", async () => {
        const user = userEvent.setup();
        getTransactions = (params) => params.get("linkedUserId") === "2"
            ? transactionsResponse([transaction(20, 100, "PLN"), transaction(11, -19, "EUR")])
            : transactionsResponse();
        renderReports("/reports/overview?start=2024-12-31&end=2024-12-31");
        expect(await screen.findByText("Salary")).toBeVisible();

        await user.click(screen.getByRole("combobox", { name: "linkedAccount.selectorLabel" }));
        await user.click(screen.getByText("linkedAccount.linkedOption linked PLN"));
        expect(screen.getByText("linkedAccount.readOnly linked")).toBeVisible();
        await waitFor(() => expect(requestedTransactions()).toHaveLength(2));
        const linkedRequest = requestedTransactions()[1];
        expect(linkedRequest.get("linkedUserId")).toBe("2");
        expect(linkedRequest.get("startDate")).toBe("2024-12-31T00:00:00");
        expect(linkedRequest.get("endDate")).toBe("2024-12-31T23:59:59");
        expect(apiClientMock.mock.calls.some(([{ url }]) => url === "/categories?mode=ALL&linkedUserId=2")).toBe(true);
        await waitFor(() => expect(screen.getAllByText(/EUR.*2024-12-31/).length).toBeGreaterThan(0));
        const summary = within(screen.getByRole("region", { name: "reports.overview.summary" }));
        const expenses = within(screen.getByRole("region", { name: "dashboard.visual.expensesTitle" }));
        expect(summary.getAllByText("reports.overview.unavailable")).toHaveLength(2);
        expect(summary.getByLabelText("primitives.kindLabel.income: 100.00 PLN")).toBeVisible();
        expect(expenses.getByText("reports.overview.distributionUnavailable")).toBeVisible();
        expect(expenses.queryByText("Living")).not.toBeInTheDocument();
        expect(screen.getByLabelText("Test route")).toHaveTextContent("start=2024-12-31&end=2024-12-31");
        expect(apiClientMock.get).toHaveBeenCalledExactlyOnceWith("/exchange/rates/cached", {
            params: { startDate: "2024-12-31", endDate: "2024-12-31", linkedUserId: 2 },
        });

        cachedRates = [{ id: 1, date: "2024-12-31", currencyFrom: "PLN", currencyTo: "EUR", rate: 2, isTemporary: false }];
        await user.click(screen.getByRole("button", { name: "reports.retry" }));
        expect(await screen.findByRole("button", { name: /Salary 100% PLN\s*100\.00/ })).toBeVisible();
        expect(screen.getByRole("button", { name: /Living 100% PLN\s*9\.50/ })).toBeVisible();
        expect(screen.getByLabelText("primitives.kindLabel.income: +90.50 PLN")).toBeVisible();
        expect(requestedTransactions()).toHaveLength(2);
    });

    it("does not reuse category names or transaction data after the authenticated user changes", async () => {
        const store = makeStore();
        renderReports("/reports/overview?start=2024-12-31&end=2024-12-31", store);
        expect(await screen.findByText("Salary")).toBeVisible();

        apiClientMock.mockImplementation(async ({ url }) => {
            if (url.startsWith("/categories?")) return { data: { data: [{ id: 20, name: "Stipend" }] } };
            if (url.startsWith("/transactions?")) return transactionsResponse([transaction(20, 32)]);
            throw new Error(`Unexpected request: ${url}`);
        });
        act(() => store.dispatch(setCredentials({
            accessToken: "different-session", expiresIn: 3600,
            user: { id: 3, username: "other", email: "other@example.test", currencyId: 1, languageCode: "en" },
        })));
        expect(screen.queryByText("Salary")).not.toBeInTheDocument();
        expect(await screen.findByText("Stipend")).toBeVisible();
        expect(screen.getByLabelText("primitives.kindLabel.income: +32.00 USD")).toBeVisible();
        expect(requestedTransactions()).toHaveLength(2);
    });
});
