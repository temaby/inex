import * as React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import type { FamilyStatistics } from "../../model/Report/FamilyStatistics";
import Dashboard from "../Dashboard";
import FamilyDashboard from "./FamilyDashboard";

const mocks = vi.hoisted(() => ({ query: vi.fn(), personal: vi.fn(), dispatch: vi.fn(), refresh: vi.fn(), links: vi.fn() }));
const totals = { balance: 1250, income: 900, expenses: 300, surplus: 600, balanceComplete: true, cashFlowComplete: true };
const contribution = (userId: number, amount: number) => ({ userId, amount, sourceCategories: null });
const unmapped = { categoryId: null, name: null, amount: 50, participants: [
    { userId: 1, amount: 20, sourceCategories: [{ categoryId: 3, path: "Home / Other", amount: 20 }] },
    { userId: 2, amount: 30, sourceCategories: [{ categoryId: 3, path: "Home / Other", amount: 30 }] },
] };
const fixture: FamilyStatistics = {
    year: 2026, month: 11, currency: "USD", balanceDate: "2026-11-07", totals,
    participants: [{ userId: 1, username: "Artiom", isMaster: true, totals }, { userId: 2, username: "Anna", isMaster: false, totals }],
    expenseCategories: [{ userId: 1, username: "Artiom", categoryId: 1, path: "Food", amount: 100 }, { userId: 2, username: "Anna", categoryId: 1, path: "Food", amount: 200 }],
    incomeCategories: [], missingRates: [],
    consolidatedExpenseCategories: [
        { categoryId: 1, name: "Groceries", amount: 250, participants: [contribution(1, 100), contribution(2, 150)] },
        unmapped,
    ],
    consolidatedIncomeCategories: [{ categoryId: 2, name: "Salary", amount: 900, participants: [contribution(1, 600), contribution(2, 300)] }],
};
const state = { auth: { user: { id: 1 } }, linkedAccount: { dashboardFamilySelected: true, linkState: { state: "master", linkedAccounts: [{ id: 2 }] } } };
vi.mock("../../store/hooks", () => ({ useAppDispatch: () => mocks.dispatch, useAppSelector: (selector: (value: typeof state) => unknown) => selector(state) }));
vi.mock("../../store/report/report-api", () => ({ useGetFamilyStatisticsQuery: mocks.query }));
vi.mock("./useDashboardData", () => ({ useDashboardData: mocks.personal }));
vi.mock("../../store/linkedAccount/linked-account-actions", () => ({ fetchLinkedAccountContext: mocks.links }));
vi.mock("react-i18next", () => ({
    useTranslation: () => ({ t: (key: string, values?: { currency?: string }) => values?.currency ? `${key} ${values.currency}` : key,
        i18n: { language: "en" } }),
}));
vi.mock("../../layouts/BasicPage", () => ({
    default: ({ children, extra, title, subtitle }: { children: React.ReactNode; extra: React.ReactNode; title: string; subtitle: string }) =>
        <main><h1>{title}</h1><p>{subtitle}</p>{extra}{children}</main>,
}));
vi.mock("../../components/primitives", async (importOriginal) => ({
    ...await importOriginal<typeof import("../../components/primitives")>(),
    InExButton: ({ children, kind: _kind, size: _size, icon: _icon, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { kind?: string; size?: string; icon?: React.ReactNode }) => <button {...props}>{children}</button>,
}));
vi.mock("recharts", () => ({
    Cell: () => null,
    Pie: ({ data }: { data: { key: string }[] }) => <div data-testid="pie">{data.map(({ key }) => key).join(",")}</div>,
    PieChart: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    ResponsiveContainer: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

const mount = (element = <FamilyDashboard />, route = "/dashboard") => render(<MemoryRouter initialEntries={[route]}>{element}</MemoryRouter>);
const success = (data: FamilyStatistics = fixture) => ({ currentData: data, isFetching: false, isLoading: false, isError: false, refetch: mocks.refresh });

describe("Family dashboard", () => {
    beforeEach(() => { vi.clearAllMocks(); mocks.query.mockReturnValue(success()); });

    it("renders consolidated families on the dashboard route without mounting personal reads or ledger links", async () => {
        const user = userEvent.setup();
        const { container } = mount(<Dashboard />);
        expect(mocks.personal).not.toHaveBeenCalled();
        expect(screen.getByRole("heading", { name: "dashboard.family.title" })).toBeVisible();
        expect(screen.getByText("dashboard.family.readOnly")).toBeVisible();
        expect(container.querySelector('[data-qa="family-balance-total"]')).toHaveTextContent("1,250.00 USD");
        expect(container.querySelector('[data-qa="family-surplus-total"]')).toHaveTextContent("+600.00 USD");
        const expenses = screen.getByRole("list", { name: "dashboard.categories.expenseSummary" });
        const groceries = within(expenses).getByRole("button", { name: /Groceries/ });
        expect(groceries).toHaveTextContent(/83\.3%\s*250\.00 USD/);
        expect(groceries).toHaveAttribute("aria-expanded", "false");
        expect(within(expenses).queryByText("Food")).toBeNull();
        expect(within(expenses).queryByText("Artiom")).toBeNull();
        groceries.focus();
        await user.keyboard("{Enter}");
        const details = within(expenses).getByRole("list", { name: "dashboard.family.categoryContributions" });
        expect(details).toHaveTextContent(/Artiom\s*40%\s*100\.00 USD/);
        expect(details).toHaveTextContent(/Anna\s*60%\s*150\.00 USD/);
        await user.keyboard(" ");
        expect(groceries).toHaveAttribute("aria-expanded", "false");
        expect(details).not.toBeInTheDocument();

        const income = screen.getByRole("list", { name: "dashboard.categories.incomeSummary" });
        await user.click(within(income).getByRole("button", { name: /Salary/ }));
        expect(within(income).getByText("66.7%")).toBeVisible();
        expect(within(income).getByText("33.3%")).toBeVisible();
        expect(screen.getByRole("link", { name: "dashboard.family.configureCategories" })).toHaveAttribute("href", "/dashboard/family-categories");
        expect(screen.queryByText("dashboard.addTransaction")).toBeNull();
        expect(mocks.query).toHaveBeenCalledWith(expect.objectContaining({ sessionUserId: 1, membershipKey: "2" }), expect.objectContaining({ refetchOnMountOrArgChange: true }));
    });

    it("keeps current balance independent of selected historical month", () => {
        const { container } = mount(<FamilyDashboard />, "/dashboard?month=2025-02");
        expect(mocks.query).toHaveBeenCalledWith(expect.objectContaining({ year: 2025, month: 2 }), expect.anything());
        expect(container.querySelector('[data-qa="family-balance-total"]')).toHaveTextContent("1,250.00");
        expect(container.querySelector('[data-qa="family-balance-date"]')).toHaveAttribute("datetime", "2026-11-07");
        expect(container.querySelectorAll('time[datetime="2025-02"]')).toHaveLength(3);
        fireEvent.click(document.querySelector('[data-qa="family-month-previous"]') as HTMLElement);
        expect(mocks.query).toHaveBeenLastCalledWith(expect.objectContaining({ year: 2025, month: 1 }), expect.anything());
    });

    it("hides previous values and participant identities during reauthorization/refetch", () => {
        mocks.query.mockReturnValue({ ...success(), isFetching: true });
        const { container } = mount();
        expect(container.querySelector('[data-qa="family-balance-total"]')).toBeNull();
        expect(screen.queryByText("Artiom")).toBeNull();
        expect(screen.getByText("dashboard.family.loading")).toBeInTheDocument();
    });

    it("shows independent missing-rate states and only refetches cached statistics", () => {
        mocks.query.mockReturnValue(success({ ...fixture, totals: { ...totals, income: null, expenses: null, surplus: null, cashFlowComplete: false }, incomeCategories: null, expenseCategories: null,
            missingRates: [{ scope: "cashFlow", currency: "PLN", date: "2026-11-01" }] }));
        const { container } = mount();
        expect(container.querySelector('[data-qa="family-balance-total"]')).toHaveTextContent("1,250.00");
        expect(container.querySelector('[data-qa="family-income-total"]')).toBeNull();
        expect(container.querySelector('[data-qa="family-missing-cashFlow"]')).toBeInTheDocument();
        expect(container.querySelector('[data-qa="family-missing-balance"]')).toBeNull();
        fireEvent.click(container.querySelector('[data-qa="family-refresh"]') as HTMLElement);
        expect(mocks.refresh).toHaveBeenCalledOnce();
    });

    it("keeps unmapped expenses separate from Other and expands both levels of detail", () => {
        const consolidatedExpenseCategories = Array.from({ length: 10 }, (_, index) => ({
            categoryId: index + 1, name: `Expense ${index + 1}`, amount: 10 - index, participants: [contribution(1, 10 - index)],
        }));
        mocks.query.mockReturnValue(success({ ...fixture, totals: { ...totals, expenses: 105 },
            consolidatedExpenseCategories: [...consolidatedExpenseCategories, unmapped] }));
        mount();
        const chart = screen.getByTestId("pie");
        const legend = screen.getByRole("list", { name: "dashboard.categories.expenseSummary" });
        const expand = within(legend).getByRole("button", { name: /dashboard.family.otherCategories/ });
        expect(chart).toHaveTextContent("unmapped,family:1,family:2,family:3,family:4,family:5,family:6,family:7,other");
        expect(expand).toHaveTextContent(/5\.7%\s*6\.00 USD/);
        expect(within(legend).getAllByRole("listitem")).toHaveLength(9);
        fireEvent.click(expand);
        expect(expand).toHaveAttribute("aria-expanded", "true");
        const grouped = within(legend).getByRole("list", { name: "dashboard.family.otherCategories" });
        expect(within(grouped).getAllByRole("listitem")).toHaveLength(3);
        fireEvent.click(within(grouped).getByRole("button", { name: /Expense 10/ }));
        expect(within(grouped).getByText("100%")).toBeVisible();
        fireEvent.click(expand);
        expect(grouped).not.toBeInTheDocument();
        fireEvent.click(within(legend).getByRole("button", { name: /dashboard.family.unmappedCategory/ }));
        const unmappedDetails = within(legend).getByRole("list", { name: "dashboard.family.categoryContributions" });
        expect(within(unmappedDetails).getAllByText("Home / Other")).toHaveLength(2);
        expect(unmappedDetails).toHaveTextContent(/Anna\s*60%\s*30\.00 USD\s*Home \/ Other\s*30\.00 USD/);
    });

    it.each([1, 2, 5])("compares %i participants with the authoritative family total", (count) => {
        const participants = Array.from({ length: count }, (_, index) => ({
            userId: index + 1, username: `Member ${index + 1}`, isMaster: index === 0,
            totals: { ...totals, balance: index * 100 + 50, income: 0, expenses: 95, surplus: -95 },
        }));
        mocks.query.mockReturnValue(success({ ...fixture, currency: "PLN", participants, totals: {
            ...totals, balance: 777, income: 0, expenses: 42, surplus: -42,
        }, consolidatedIncomeCategories: [] }));
        const { container } = mount();
        const table = within(screen.getByRole("table", { name: "dashboard.family.participants" }));
        expect(table.getAllByRole("columnheader")).toHaveLength(count + 2);
        expect(table.getByRole("columnheader", { name: /Member 1.*dashboard.family.master/ })).toBeInTheDocument();
        expect(table.getAllByRole("rowheader")).toHaveLength(4);
        expect(within(table.getAllByRole("row")[1]).getAllByRole("cell")[count]).toHaveTextContent("777.00 PLN");
        expect(within(table.getAllByRole("row")[4]).getAllByRole("cell")[0]).toHaveTextContent("-95.00 PLN");
        expect(container.querySelector('[data-qa="family-income-total"]')).toHaveTextContent("0.00 PLN");
        expect(container.querySelector('[data-qa="family-surplus-total"]')).toHaveTextContent("-42.00 PLN");
        expect(container.querySelectorAll(".family-dashboard-member")).toHaveLength(count + 1);
        expect(screen.getByText("dashboard.visual.incomeEmpty")).toBeInTheDocument();
    });

    it("keeps tiny income shares visible in the compact distribution", () => {
        const consolidatedIncomeCategories = [
            { categoryId: 8, name: "Salary", amount: 999.85, participants: [contribution(1, 999.85)] },
            { categoryId: 9, name: "Interest", amount: 0.15, participants: [contribution(2, 0.15)] },
        ];
        mocks.query.mockReturnValue(success({
            ...fixture, totals: { ...totals, income: 1000, expenses: 0 }, consolidatedIncomeCategories, consolidatedExpenseCategories: [],
        }));
        const { container } = mount();
        const stack = container.querySelector('[data-qa="visual-income-stack"]');
        expect(stack?.children).toHaveLength(2);
        expect(Array.from(stack?.children ?? []).reduce((sum, segment) => sum + parseFloat((segment as HTMLElement).style.width), 0)).toBeCloseTo(100);
        expect(container.querySelector('[data-distribution-key="family:9"]')).toHaveTextContent(/dashboard.visual.smallShare\s*0\.15 USD/);
        expect(container.querySelector('[data-qa="visual-income-center"]')).toBeNull();
        expect(screen.getByText("dashboard.visual.expenseEmpty")).toBeInTheDocument();
    });

    it("shows a participant's complete currency values if other members' balances are unavailable", () => {
        const noBalance = { ...totals, balance: null, balanceComplete: false };
        const incomeCategories = [{ userId: 2, username: "Anna", categoryId: 1, path: "Gift", amount: 900 }];
        mocks.query.mockReturnValue(success({
            ...fixture, currency: "EUR", totals: noBalance, incomeCategories,
            participants: [fixture.participants[0], { ...fixture.participants[1], totals: noBalance }],
            missingRates: [{ scope: "balance", currency: "BYN", date: "2026-11-07" }],
        }));
        const { container } = mount();
        const table = within(screen.getByRole("table"));
        expect(table.getAllByRole("row")[1]).toHaveTextContent("1,250.00 EURdashboard.family.unavailabledashboard.family.unavailable");
        expect(container.querySelector('[data-qa="family-missing-balance"]')).toBeInTheDocument();
        expect(container.querySelector('[data-qa="family-income-total"]')).toHaveTextContent("900.00 EUR");
        expect(container.querySelector('[data-qa="visual-income-stack"]')?.children).toHaveLength(1);
        const income = screen.getByRole("list", { name: "dashboard.categories.incomeSummary" });
        expect(within(income).getByRole("listitem")).toHaveTextContent("100%");
    });

    it("identifies the reporting currency when conversion gaps hide every total", () => {
        const unavailable = { balance: null, income: null, expenses: null, surplus: null, balanceComplete: false, cashFlowComplete: false };
        mocks.query.mockReturnValue(success({
            ...fixture, currency: "EUR", totals: unavailable, incomeCategories: null, expenseCategories: null,
            participants: fixture.participants.map((member) => ({ ...member, totals: unavailable })),
        }));
        const { container } = mount();
        expect(screen.getByText("dashboard.family.currency EUR")).toBeVisible();
        expect(container.querySelector('[data-qa="family-balance-total"]')).toBeNull();
        expect(container.querySelector('[data-qa="family-income-total"]')).toBeNull();
    });

    it("renders a result that rounds to zero without a sign or direction color", () => {
        mocks.query.mockReturnValue(success({ ...fixture, totals: { ...totals, surplus: -0.004 } }));
        const { container } = mount();
        const result = container.querySelector('[data-qa="family-surplus-total"]');
        expect(result).toHaveTextContent(/^0\.00 USD$/);
        expect(result?.firstChild).toHaveStyle({ color: "var(--fg-1)" });
    });

    it("exits family and refreshes links when all family access is unavailable", () => {
        mocks.query.mockReturnValue({ ...success(), currentData: undefined, isError: true, error: { status: 404 } });
        mount();
        expect(mocks.dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "linkedAccount/familyScopeUnavailable" }));
        expect(mocks.links).toHaveBeenCalledWith(1);
    });
});
