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
import { parseTransactionFilterParam } from "../Transactions/transaction-filter-url";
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
    { id: 13, name: "Travel", key: "travel" },
    { id: 14, name: "Travel", key: "travel-rewards" },
    { id: 20, name: "Salary" },
    { id: 21, name: "Bonus" },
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
const getCategoryScope = (response: ReturnType<typeof transactionsResponse>, includeTransfers: boolean) => ({
    categoryCashFlowBuckets: response.data.data
        .filter(({ categoryId }) => categoryId < 30 || includeTransfers && categoryId === 30)
        .map(({ categoryId, amount, accountCurrency, created }) => ({
            categoryId, currency: accountCurrency, date: created.slice(0, 10), recordCount: 1,
            income: Math.max(amount, 0), expense: Math.min(amount, 0),
        })),
});

function summaryResponse(current: ReturnType<typeof transactionsResponse>, currency = "USD",
    previous?: ReturnType<typeof transactionsResponse>, includeTransfers = false) {
    return { data: {
        baseCurrency: currency,
        internalTransferAccountingMode: includeTransfers ? 1 : 0,
        currentScope: getCategoryScope(current, includeTransfers),
        previousScope: previous ? getCategoryScope(previous, includeTransfers) : undefined,
    } };
}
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
    .filter(({ pathname }) => pathname === "/transactions/summary")
    .map(({ searchParams }) => searchParams);
const compareLabel = "reports.overview.compare";
const comparisonInfo = () => screen.getByRole("button", { name: "reports.overview.comparisonInfo" });
const summaryRegion = () => within(screen.getByRole("region", { name: "reports.overview.summary" }));
const expenseDistribution = () => within(screen.getByRole("region", { name: "dashboard.visual.expensesTitle" }));

describe("Financial Overview report", () => {
    let getTransactions: (params: URLSearchParams) => ReturnType<typeof transactionsResponse> | Promise<ReturnType<typeof transactionsResponse>>;
    let includeTransfers: boolean;
    let cachedRates: ExchangeRateItem[];

    beforeEach(() => {
        vi.stubGlobal("matchMedia", (media: string) => ({
            media, matches: false, addListener: vi.fn(), removeListener: vi.fn(),
            addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
        }));
        apiClientMock.mockReset();
        apiClientMock.get.mockReset();
        getTransactions = () => transactionsResponse();
        includeTransfers = false;
        cachedRates = [];
        apiClientMock.mockImplementation(async ({ url }: { url: string }) => {
            const request = new URL(url, "https://inex.example.test");
            switch (request.pathname) {
                case "/accounts": return { data: { data: [] } };
                case "/categories": return categoriesResponse;
                case "/currencies": return currenciesResponse;
                case "/transactions/summary": {
                    const params = request.searchParams;
                    const currency = params.get("linkedUserId") === "2" ? "PLN" : "USD";
                    const referenceStart = params.get("referenceStartDate");
                    const referenceEnd = params.get("referenceEndDate");
                    const current = getTransactions(params);
                    if (!referenceStart || !referenceEnd) return summaryResponse(await current, currency, undefined, includeTransfers);
                    const referenceParams = new URLSearchParams(params);
                    referenceParams.set("startDate", referenceStart);
                    referenceParams.set("endDate", referenceEnd);
                    const [primary, previous] = await Promise.all([current, getTransactions(referenceParams)]);
                    return summaryResponse(primary, currency, previous, includeTransfers);
                }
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
        expect(within(screen.getByRole("main")).getByRole("status")).toHaveTextContent("reports.overview.loading");
        expect(screen.queryByText("Salary")).not.toBeInTheDocument();
        expect(screen.queryByRole("region", { name: "reports.overview.summary" })).not.toBeInTheDocument();
        expect(requestedTransactions()[1].get("endDate")).toBe(previousMonth.endOf("month").format("YYYY-MM-DDTHH:mm:ss"));

        await act(async () => finishPrevious?.(transactionsResponse([])));
        expect(await screen.findByText("reports.overview.emptyIncome")).toBeVisible();
        expect(screen.getByText("reports.overview.emptyExpenses")).toBeVisible();
        expect(document.querySelector('[data-qa="visual-income-stack"], [data-qa="visual-flow-bar"]')).toBeNull();
        expect(requestedTransactions()).toHaveLength(2);
        expect(apiClientMock.get).not.toHaveBeenCalledWith(expect.stringContaining("/exchange/rates/"), expect.anything());
    });

    it("opens comparison information with the keyboard and dismisses it without changing comparison", async () => {
        const user = userEvent.setup();
        renderReports("/reports/overview?start=1970-02-01&end=1970-04-30");
        await screen.findByText("Salary");
        const compare = screen.getByRole("checkbox", { name: compareLabel });
        const navigation = screen.getByRole("button", { name: "reports.allReports" });
        compare.focus();
        await user.keyboard("[Space]");
        expect(compare).toBeChecked();
        await user.tab();
        const info = comparisonInfo();
        expect(info).toHaveFocus();
        expect(await screen.findByRole("tooltip")).toHaveTextContent("reports.overview.referenceRangeUnavailable");
        expect(info).toHaveAccessibleDescription("reports.overview.referenceRangeUnavailable");
        await user.hover(info);
        await user.unhover(info);
        expect(screen.getByRole("tooltip")).toBeVisible();
        await user.keyboard("{Escape}");
        await waitFor(() => expect(screen.queryByRole("tooltip")).not.toBeInTheDocument());
        expect(info).toHaveFocus();
        expect(compare).toBeChecked();
        await user.tab();
        expect(navigation).toHaveFocus();
        await user.keyboard("[Enter]");
        expect(await screen.findByRole("heading", { name: "reports.title" })).toBeVisible();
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
        expect(income.querySelector(".recharts-pie-sector")).toBeNull();
        const segments = [...income.querySelectorAll<HTMLButtonElement>('[data-qa="visual-income-stack"] > button')];
        const swatches = [...income.querySelectorAll<HTMLElement>(".visual-dashboard-swatch")];
        expect(segments).toHaveLength(2);
        expect(segments.map((segment) => segment.style.background)).toEqual(swatches.map((swatch) => swatch.style.background));
        expect(Number.parseFloat(segments[0].style.width)).toBeCloseTo(200.25 / 210.25 * 100);
        expect(Number.parseFloat(segments[1].style.width)).toBeCloseTo(10 / 210.25 * 100);
        await user.hover(segments[1]);
        expect(within(income).getByRole("button", { name: /Living 4\.8% \$10\.00/ })).toHaveClass("is-highlighted");
        const summary = within(screen.getByRole("region", { name: "reports.overview.summary" }));
        expect(summary.getByLabelText("primitives.kindLabel.income: 210.25 USD")).toBeVisible();
        expect(summary.getByLabelText("primitives.kindLabel.expense: 50.00 USD")).toBeVisible();
        expect(summary.getByLabelText("primitives.kindLabel.income: +160.25 USD")).toBeVisible();
        expect(container.querySelector('[data-qa="visual-flow-bar"], [data-qa="visual-income-total"]')).toBeNull();
        expect(container.querySelector(".visual-dashboard-legend__change:not(:empty), .overview-category-disclosure")).toBeNull();
        expect(requestedTransactions()[0].get("startDate")).toBe("2024-12-31T00:00:00");
        expect(requestedTransactions()[0].get("endDate")).toBe("2025-01-01T23:59:59");

        await user.click(within(income).getByRole("button", { name: /Living 4\.8% \$10\.00/ }));
        expect(within(income).getByLabelText("dashboard.visual.selectedTotal: 10.00 USD")).toBeVisible();
        await user.click(within(income).getByRole("button", { name: "dashboard.visual.backToCategories" }));
        await user.click(living);
        expect(within(expenses).getByRole("button", { name: /Groceries 60% \$30\.00/ })).toBeVisible();
        await user.click(within(expenses).getByRole("button", { name: "dashboard.visual.backToCategories" }));
        await user.click(within(expenses).getByText("dashboard.visual.subcategories"));
        const groceries = within(expenses).getByRole("button", { name: /Living \/ Groceries 60% \$30\.00/ });
        expect(groceries).toBeVisible();
        expect(within(income).getByRole("button", { name: /Living \/ Groceries 4\.8% \$10\.00/ })).toBeVisible();
        expect(screen.getByLabelText("Test route")).toHaveTextContent("/reports/overview?start=2024-12-31&end=2025-01-01");
        expect(requestedTransactions()).toHaveLength(1);

        await user.click(groceries);
        expect(screen.getByText("Transaction drill-down")).toBeVisible();
        const drillDown = new URL(screen.getByLabelText("Test route").textContent ?? "", "https://inex.example.test");
        expect(parseTransactionFilterParam(drillDown.searchParams.get("filter"))).toMatchObject({
            categoryIds: [11], analyticalFlow: "expense", type: "all", reportCurrency: "USD", reportOwnerId: 1,
        });
    });

    it("keeps all income categories accessible and shows tiny positive shares", async () => {
        getTransactions = (params) => params.get("startDate") === "2024-12-30T00:00:00" ? transactionsResponse([
            transaction(20, 2000), transaction(21, 100), transaction(10, 40), transaction(12, 0.02), transaction(13, 10),
        ]) : transactionsResponse([
            transaction(20, 2000), transaction(21, 100), transaction(10, 40),
            transaction(12, 20), transaction(13, 0.01), transaction(11, 0),
        ]);
        const user = userEvent.setup();
        const { container } = renderReports("/reports/overview?start=2024-12-31&end=2024-12-31");
        const income = within(await screen.findByRole("region", { name: "dashboard.visual.incomeTitle" }));
        const other = await income.findByRole("button", { name: /dashboard\.categories\.other.*\$0\.01/ });
        const stack = container.querySelectorAll<HTMLButtonElement>('[data-qa="visual-income-stack"] > button');
        expect(stack).toHaveLength(5);
        expect(Number.parseFloat(stack[4].style.width)).toBeCloseTo(0.01 / 2160.01 * 100, 8);
        await user.click(screen.getByRole("checkbox", { name: compareLabel }));
        expect(await within(other).findByLabelText("reports.overview.decreasedBy: 9.99 USD")).toBeVisible();
        const salary = income.getByRole("button", { name: /Salary/ });
        expect(within(salary).getByLabelText("reports.overview.comparisonUnchanged: 0.00 USD").closest("[data-tone]"))
            .toHaveAttribute("data-tone", "neutral");
        await user.click(stack[4]);
        expect(other).toHaveAttribute("aria-expanded", "true");
        const travel = income.getByRole("button", { name: /Travel dashboard\.visual\.smallShare 0\.1% \$0\.01/ });
        expect(travel).toBeVisible();
        expect(within(travel).getByLabelText("reports.overview.decreasedBy: 9.99 USD")).toBeVisible();
        expect(income.queryByRole("button", { name: /Groceries/ })).not.toBeInTheDocument();
        await user.click(travel);
        expect(screen.getByLabelText("Test route")).toHaveTextContent("categoryIds%3A13");
    });

    it("withholds the income bar when income conversion is incomplete", async () => {
        getTransactions = () => transactionsResponse([
            transaction(20, 100), transaction(21, 10, "EUR"), transaction(11, -30),
        ]);
        const { container } = renderReports();
        const income = within(await screen.findByRole("region", { name: "dashboard.visual.incomeTitle" }));
        expect(await income.findByText("reports.overview.distributionUnavailable")).toBeVisible();
        expect(container.querySelector('[data-qa="visual-income-stack"], [data-qa="visual-flow-bar"]')).toBeNull();
        expect(screen.getByRole("button", { name: /Living 100% \$30\.00/ })).toBeVisible();
    });

    it("rounds Other after aggregating and distinguishes its members with duplicate names", async () => {
        getTransactions = (params) => params.get("startDate") === "2024-12-30T00:00:00" ? transactionsResponse([])
            : transactionsResponse([
                transaction(20, 2000), transaction(21, 100), transaction(10, 40), transaction(12, 20),
                transaction(13, 0.004), transaction(14, 0.004),
            ]);
        const user = userEvent.setup();
        renderReports("/reports/overview?start=2024-12-31&end=2024-12-31");
        const income = within(await screen.findByRole("region", { name: "dashboard.visual.incomeTitle" }));
        const other = await income.findByRole("button", { name: /dashboard\.categories\.other.*\$0\.01/ });
        await user.click(screen.getByRole("checkbox", { name: compareLabel }));
        expect(await within(other).findByLabelText("reports.overview.increasedBy: 0.01 USD")).toBeVisible();
        await user.click(other);
        expect(income.getByRole("button", { name: /Travel \(travel\).*\$0\.00/ })).toHaveAccessibleDescription("reports.overview.comparisonUnchanged: 0.00 USD");
        expect(income.getByRole("button", { name: /Travel \(travel-rewards\).*\$0\.00/ })).toBeVisible();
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
            if (url.startsWith("/transactions/summary?")) return summaryResponse(transactionsResponse([transaction(20, 32)]));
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

    it("loads the previous range on demand and shows summary and category changes without changing the charts", async () => {
        const user = userEvent.setup();
        getTransactions = (params) => params.get("startDate") === "2024-12-29T00:00:00"
            ? transactionsResponse([transaction(20, 230), transaction(11, -60), transaction(13, -40), transaction(21, 5)])
            : transactionsResponse();
        renderReports("/reports/overview?start=2024-12-31&end=2025-01-01");
        const compare = screen.getByRole("checkbox", { name: compareLabel });
        expect(compare).not.toBeChecked();
        expect(await screen.findByText("Salary")).toBeVisible();
        expect(requestedTransactions()).toHaveLength(1);
        const info = comparisonInfo();
        expect(info).toHaveAccessibleDescription("reports.overview.comparisonHelp");
        compare.focus();
        await user.hover(info);
        expect(await screen.findByRole("tooltip")).toHaveTextContent("reports.overview.comparisonHelp");
        expect(compare).not.toBeChecked();
        await user.keyboard("{Escape}");
        await waitFor(() => expect(screen.queryByRole("tooltip")).not.toBeInTheDocument());
        expect(compare).toHaveFocus();

        await user.click(compare);
        expect(comparisonInfo()).toBe(info);
        await user.click(info);
        expect(await screen.findByRole("tooltip")).toHaveTextContent(/^reports\.overview\.comparisonRange December 29\s*–\s*30, 2024$/);
        expect(compare).toBeChecked();
        expect(screen.getByLabelText("Test route")).toHaveTextContent("/reports/overview?start=2024-12-31&end=2025-01-01");
        await user.click(info);
        await waitFor(() => expect(screen.queryByRole("tooltip")).not.toBeInTheDocument());
        await user.click(info);
        expect(await screen.findByRole("tooltip")).toBeVisible();
        await user.click(screen.getByRole("heading", { name: "reports.overview.title" }));
        await waitFor(() => expect(screen.queryByRole("tooltip")).not.toBeInTheDocument());
        expect(await summaryRegion().findByLabelText("reports.overview.decreasedBy: 24.75 USD")).toBeVisible();
        const expenseChange = summaryRegion().getByLabelText("reports.overview.decreasedBy: 50.00 USD");
        expect(expenseChange.closest("[data-tone]")).toHaveAttribute("data-tone", "income");
        expect(summaryRegion().getByLabelText("reports.overview.increasedBy: 25.25 USD")).toBeVisible();
        expect(requestedTransactions()[1].get("referenceEndDate")).toBe("2024-12-30T23:59:59");
        expect(requestedTransactions()[1].get("mode")).toBe("active");
        const expenses = expenseDistribution();
        const income = within(screen.getByRole("region", { name: "dashboard.visual.incomeTitle" }));
        const living = expenses.getByRole("button", { name: /Living 60% \$30\.00/ });
        expect(living).toHaveAccessibleDescription("reports.overview.decreasedBy: 30.00 USD");
        expect(within(expenses.getByRole("button", { name: /Transport 40% \$20\.00/ }))
            .getByLabelText("reports.overview.increasedBy: 20.00 USD").closest("[data-tone]")).toHaveAttribute("data-tone", "expense");
        expect(within(income.getByRole("button", { name: /Salary 95\.2%/ }))
            .getByLabelText("reports.overview.decreasedBy: 29.75 USD").closest("[data-tone]")).toHaveAttribute("data-tone", "expense");
        const noExpenses = screen.getByText("reports.overview.noCurrentCategorySpending 1");
        const noIncome = screen.getByText("reports.overview.noCurrentCategoryIncome 1");
        expect(screen.getByText("Travel")).not.toBeVisible();
        expect(screen.getByText("Bonus")).not.toBeVisible();
        await user.click(noExpenses);
        await user.click(noIncome);
        expect(screen.getByLabelText("reports.overview.decreasedBy: 40.00 USD")).toBeVisible();
        expect(screen.getByLabelText("reports.overview.decreasedBy: 5.00 USD")).toBeVisible();
        await user.click(living);
        const groceries = expenses.getByRole("button", { name: /Groceries 60% \$30\.00/ });
        expect(within(groceries).getByLabelText("reports.overview.decreasedBy: 30.00 USD")).toBeVisible();
        expect(screen.queryByText("Travel")).not.toBeInTheDocument();
        await user.click(expenses.getByText("dashboard.visual.subcategories"));
        expect(expenses.getByRole("button", { name: /Living \/ Groceries 60%/ })).toBeVisible();
        expect(screen.getByText("Travel")).not.toBeVisible();
        expect(requestedTransactions()).toHaveLength(2);

        await user.click(compare);
        expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
        expect(screen.queryByText(/reports\.overview\.noCurrentCategorySpending/)).not.toBeInTheDocument();
        expect(expenses.queryByLabelText(/reports\.overview\.decreasedBy/)).not.toBeInTheDocument();
        await user.click(compare);
        expect(await summaryRegion().findByLabelText("reports.overview.decreasedBy: 50.00 USD")).toBeVisible();
        expect(requestedTransactions()).toHaveLength(2);
    });

    it("distinguishes a pending or failed reference from zero and leaves the selected results visible", async () => {
        const user = userEvent.setup();
        let failReference: ((error: Error) => void) | undefined;
        getTransactions = (params) => params.get("startDate") === "2024-12-30T00:00:00"
            ? new Promise((_, reject) => { failReference = reject; }) : transactionsResponse();
        renderReports("/reports/overview?start=2024-12-31&end=2024-12-31");
        expect(await screen.findByText("Salary")).toBeVisible();
        await user.click(screen.getByRole("checkbox", { name: compareLabel }));
        await waitFor(() => expect(failReference).toBeDefined());
        expect(summaryRegion().getAllByText("reports.overview.comparisonLoading")).toHaveLength(3);
        expect(summaryRegion().getByLabelText("primitives.kindLabel.income: +160.25 USD")).toBeVisible();
        await act(async () => failReference?.(new Error("Reference request failed")));
        expect(await screen.findByText("reports.overview.comparisonError")).toBeVisible();
        expect(summaryRegion().getAllByText("reports.overview.comparisonUnavailable")).toHaveLength(3);
        expect(screen.getByText("Salary")).toBeVisible();

        getTransactions = (params) => params.get("startDate") === "2024-12-30T00:00:00"
            ? transactionsResponse([]) : transactionsResponse();
        await user.click(screen.getByRole("button", { name: "reports.retry" }));
        expect(await summaryRegion().findByLabelText("reports.overview.increasedBy: 160.25 USD")).toBeVisible();
        expect(summaryRegion().getByLabelText("reports.overview.increasedBy: 50.00 USD").closest("[data-tone]"))
            .toHaveAttribute("data-tone", "expense");
    });

    it("retains comparison while switching workspace and limits missing-rate effects to the affected flow", async () => {
        const user = userEvent.setup();
        let finishPersonal: ((response: ReturnType<typeof transactionsResponse>) => void) | undefined;
        getTransactions = (params) => {
            const previous = params.get("startDate") === "2024-12-30T00:00:00";
            if (params.get("linkedUserId") !== "2") {
                return previous ? new Promise((resolve) => { finishPersonal = resolve; }) : transactionsResponse();
            }
            return previous ? transactionsResponse([
                { ...transaction(11, -40, "EUR"), created: "2024-12-30T18:00:00" },
                transaction(20, 70, "PLN"), transaction(12, -7, "PLN"),
            ]) : transactionsResponse([transaction(11, -10, "PLN"), transaction(20, 100, "PLN"), transaction(12, -4, "PLN")]);
        };
        renderReports("/reports/overview?start=2024-12-31&end=2024-12-31");
        expect(await screen.findByText("Salary")).toBeVisible();
        const compare = screen.getByRole("checkbox", { name: compareLabel });
        await user.click(compare);
        await waitFor(() => expect(finishPersonal).toBeDefined());
        await user.click(screen.getByRole("combobox", { name: "linkedAccount.selectorLabel" }));
        await user.click(screen.getByText("linkedAccount.linkedOption linked PLN"));
        expect(compare).toBeChecked();

        expect(await summaryRegion().findByLabelText("reports.overview.increasedBy: 30.00 PLN")).toBeVisible();
        expect(summaryRegion().getAllByText("reports.overview.comparisonUnavailable")).toHaveLength(2);
        expect(summaryRegion().getByLabelText("primitives.kindLabel.income: +86.00 PLN")).toBeVisible();
        expect(expenseDistribution().getByLabelText("reports.overview.comparisonUnavailable")).toBeVisible();
        expect(expenseDistribution().getByLabelText("reports.overview.decreasedBy: 3.00 PLN")).toBeVisible();
        expect(requestedTransactions().filter((params) => params.get("linkedUserId") === "2")).toHaveLength(1);
        expect(apiClientMock.get).toHaveBeenCalledExactlyOnceWith("/exchange/rates/cached", {
            params: { startDate: "2024-12-30", endDate: "2024-12-30", linkedUserId: 2 },
        });
        await act(async () => finishPersonal?.(transactionsResponse()));
        expect(summaryRegion().queryByText(/USD/)).not.toBeInTheDocument();

        cachedRates = [{ id: 1, date: "2024-12-30", currencyFrom: "PLN", currencyTo: "EUR", rate: 2, isTemporary: false }];
        await user.click(screen.getByRole("button", { name: "reports.retry" }));
        expect(await summaryRegion().findByLabelText("reports.overview.decreasedBy: 13.00 PLN")).toBeVisible();
        expect(summaryRegion().getByLabelText("reports.overview.increasedBy: 43.00 PLN")).toBeVisible();
        await user.click(compare);
        await user.click(compare);
        expect(await summaryRegion().findByLabelText("reports.overview.decreasedBy: 13.00 PLN")).toBeVisible();
        expect(requestedTransactions()).toHaveLength(5);
        expect(apiClientMock.get).toHaveBeenCalledTimes(2);
    });

    it("shows neutral comparisons when neither period had any activity", async () => {
        const user = userEvent.setup();
        getTransactions = () => transactionsResponse([]);
        renderReports("/reports/overview?start=2024-12-31&end=2024-12-31");
        await screen.findByText("reports.overview.emptyIncome");
        await user.click(screen.getByRole("checkbox", { name: compareLabel }));
        expect(await summaryRegion().findAllByText("reports.overview.comparisonUnchanged")).toHaveLength(3);
        expect(screen.queryByText(/noCurrentCategorySpending/)).not.toBeInTheDocument();
    });

    it("keeps category changes accessible when current exchange rates prevent drawing the distribution", async () => {
        const user = userEvent.setup();
        getTransactions = (params) => params.get("startDate") === "2024-12-30T00:00:00"
            ? transactionsResponse([transaction(11, -20), transaction(12, -9), transaction(13, -7), transaction(20, 120)])
            : transactionsResponse([transaction(11, -10, "EUR"), transaction(12, -5), transaction(20, 100, "EUR")]);
        renderReports("/reports/overview?start=2024-12-31&end=2024-12-31");
        await within(await screen.findByRole("region", { name: "dashboard.visual.expensesTitle" }))
            .findByText("reports.overview.distributionUnavailable");
        await user.click(screen.getByRole("checkbox", { name: compareLabel }));
        const missingDistribution = await screen.findByText("reports.overview.unavailableExpenseDistributionChanges 2");
        const incomeDisclosure = screen.getByText("reports.overview.unavailableIncomeDistributionChanges 1");
        expect(screen.getByText("Living")).not.toBeVisible();
        await user.click(missingDistribution);
        expect(incomeDisclosure.closest("details")).not.toHaveAttribute("open");
        expect(within(missingDistribution.closest("details")!).getByLabelText("reports.overview.comparisonUnavailable")).toBeVisible();
        expect(screen.getByLabelText("reports.overview.decreasedBy: 4.00 USD")).toBeVisible();
        const previousOnly = screen.getByText("reports.overview.noCurrentCategorySpending 1");
        await user.click(previousOnly);
        expect(screen.getByLabelText("reports.overview.decreasedBy: 7.00 USD")).toBeVisible();
    });

    it("keeps the mounted chart and expanded categories through a fast elapsed-period toggle", async () => {
        vi.setSystemTime(new Date(2024, 11, 15, 12));
        try {
            const user = userEvent.setup();
            const response = transactionsResponse([
                transaction(20, 100), transaction(21, 80), transaction(10, 60), transaction(12, 40), transaction(13, 20),
                transaction(11, -25),
            ].map((row) => ({ ...row, created: "2024-12-10T12:00:00" })));
            let finishElapsed: ((value: typeof response) => void) | undefined;
            let finishFull: ((value: typeof response) => void) | undefined;
            let fullReads = 0;
            getTransactions = (params) => {
                const end = params.get("endDate");
                if (end === "2024-12-15T23:59:59") return new Promise((resolve) => { finishElapsed = resolve; });
                if (end !== "2024-12-31T23:59:59") return transactionsResponse([]);
                if (fullReads++ === 0) return response;
                return new Promise((resolve) => { finishFull = resolve; });
            };
            const { container } = renderReports();
            const other = await screen.findByRole("button", { name: /dashboard\.categories\.other/ });
            await user.click(other);
            const chart = container.querySelector(".recharts-wrapper");
            expect(chart).toBeInTheDocument();
            const compare = screen.getByRole("checkbox", { name: compareLabel });
            await user.click(compare);
            await waitFor(() => expect(finishElapsed).toBeDefined());
            await user.click(compare);
            await waitFor(() => expect(finishFull).toBeDefined());
            expect(chart).toBeInTheDocument();
            expect(other).toBeInTheDocument();
            expect(other).toHaveAttribute("aria-expanded", "true");
            await act(async () => { finishFull?.(response); });

            await user.click(compare);
            await act(async () => { finishElapsed?.(response); });
            expect(await screen.findByText("reports.overview.comparisonReady")).toBeVisible();
            expect(chart).toBeInTheDocument();
            expect(other).toBeInTheDocument();
            expect(other).toHaveAttribute("aria-expanded", "true");
        } finally {
            vi.useRealTimers();
        }
    });

    it("keeps comparison enabled when changing periods and ignores the earlier reference response", async () => {
        const user = userEvent.setup();
        const selected = dayjs().subtract(1, "month");
        const prior = selected.subtract(1, "month");
        const rangeStart = (month: dayjs.Dayjs) => month.startOf("month").format("YYYY-MM-DDT00:00:00");
        let finishObsoleteReference: ((response: ReturnType<typeof transactionsResponse>) => void) | undefined;
        getTransactions = (params) => {
            const start = params.get("startDate");
            if (start === "2000-12-30T00:00:00") return new Promise((resolve) => { finishObsoleteReference = resolve; });
            if (start === rangeStart(selected)) return transactionsResponse([transaction(20, 200)]);
            if (start === rangeStart(prior)) return transactionsResponse([transaction(20, 160)]);
            return transactionsResponse();
        };
        renderReports("/reports/overview?start=2000-12-31&end=2000-12-31");
        await screen.findByText("Salary");
        const compare = screen.getByRole("checkbox", { name: compareLabel });
        await user.click(compare);
        await waitFor(() => expect(finishObsoleteReference).toBeDefined());

        await user.click(screen.getByRole("combobox", { name: "reports.overview.presetControl" }));
        await user.click(screen.getByText("reports.overview.presets.previousMonth"));
        expect(compare).toBeChecked();
        const month = new Intl.DateTimeFormat("en", { month: "long", year: "numeric" });
        await user.hover(comparisonInfo());
        expect(await screen.findByRole("tooltip")).toHaveTextContent(`reports.overview.comparisonRange ${month.format(prior.toDate())}`);
        expect(await summaryRegion().findAllByLabelText("reports.overview.increasedBy: 40.00 USD")).toHaveLength(2);
        await act(async () => finishObsoleteReference?.(transactionsResponse([transaction(20, 9999)])));
        expect(summaryRegion().getAllByLabelText("reports.overview.increasedBy: 40.00 USD")).toHaveLength(2);
        const previousRequest = requestedTransactions().find((params) => params.get("referenceStartDate") === rangeStart(prior));
        expect(previousRequest?.get("referenceEndDate")).toBe(prior.endOf("month").format("YYYY-MM-DDT23:59:59"));
    });

    it("refreshes both ranges on a report revisit after active-account activity changes", async () => {
        const user = userEvent.setup();
        const store = makeStore();
        const entry = "/reports/overview?start=2024-12-31&end=2024-12-31";
        const selectedStart = "2024-12-31T00:00:00";
        getTransactions = (params) => transactionsResponse([
            transaction(20, params.get("startDate") === selectedStart ? 50 : 25),
        ]);
        const visit = renderReports(entry, store);
        await screen.findByText("Salary");
        await user.click(screen.getByRole("checkbox", { name: compareLabel }));
        expect(await summaryRegion().findAllByLabelText("reports.overview.increasedBy: 25.00 USD")).toHaveLength(2);
        visit.unmount();

        getTransactions = (params) => params.get("startDate") === selectedStart
            ? transactionsResponse([transaction(20, 50)]) : transactionsResponse([]);
        renderReports(entry, store);
        await screen.findByText("Salary");
        await user.click(screen.getByRole("checkbox", { name: compareLabel }));
        expect(await summaryRegion().findAllByLabelText("reports.overview.increasedBy: 50.00 USD")).toHaveLength(2);
        expect(requestedTransactions().filter((params) => params.get("referenceStartDate") === "2024-12-30T00:00:00")).toHaveLength(2);
    });

    it("revalidates cached comparisons when the linked owner changes accounting mode between toggles", async () => {
        const user = userEvent.setup();
        const store = makeStore();
        store.dispatch(linkedAccountSlice.actions.selectLinkedUser(2));
        getTransactions = (params) => transactionsResponse(params.get("startDate") === "2024-12-31T00:00:00"
            ? [transaction(20, 100, "PLN"), transaction(30, 50, "PLN")]
            : [transaction(20, 20, "PLN")]);
        renderReports("/reports/overview?start=2024-12-31&end=2024-12-31", store);
        await screen.findByText("Salary");
        const compare = screen.getByRole("checkbox", { name: compareLabel });
        await user.click(compare);
        expect(await summaryRegion().findAllByLabelText("reports.overview.increasedBy: 80.00 PLN")).toHaveLength(2);
        await user.click(compare);
        includeTransfers = true;
        await user.click(compare);
        expect(await summaryRegion().findAllByLabelText("reports.overview.increasedBy: 130.00 PLN")).toHaveLength(2);
        expect(requestedTransactions().filter((params) => params.has("referenceStartDate") && params.get("linkedUserId") === "2"))
            .toHaveLength(2);
    });
});
