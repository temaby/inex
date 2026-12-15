import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import FamilyReportCategories from "./FamilyReportCategories";
import type { FamilyReportConfiguration } from "./FamilyReportCategories/family-report-category-api";

const mocks = vi.hoisted(() => ({
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
    state: {
        auth: { user: { id: 1 } },
        linkedAccount: { linkState: { state: "master" }, loading: false, sessionUserId: 1 },
    },
}));

vi.mock("../utils/apiClient", () => ({ default: mocks }));
vi.mock("../store/hooks", () => ({
    useAppDispatch: () => vi.fn(),
    useAppSelector: (selector: (state: typeof mocks.state) => unknown) => selector(mocks.state),
}));
vi.mock("../layouts/BasicPage", () => ({
    default: ({ children, extra, title }: { children: React.ReactNode; extra: React.ReactNode; title: string }) =>
        <main><h1>{title}</h1>{extra}{children}</main>,
}));
vi.mock("react-i18next", () => ({
    useTranslation: () => ({
        t: (key: string, values?: { mapped: number; total: number }) => key === "familyReportCategories.coverage"
            ? `${values?.mapped} of ${values?.total}`
            : key,
    }),
}));

const fixture: FamilyReportConfiguration = {
    categories: [{
        id: 50, name: "Household", revision: "saved-revision", type: 2, sortOrder: 0, isActive: true,
        mappings: [{ sourceUserId: 2, sourceCategoryId: 20, includeDescendants: true }],
    }],
    participants: [{
        userId: 2, username: "Anna", isMaster: false,
        categories: [
            { id: 20, parentId: null, name: "Shopping", path: "Shopping", isActive: true,
                hasIncome: false, hasExpense: true, explicitFamilyCategoryId: 50, effectiveFamilyCategoryId: 50, inheritedFromCategoryId: null },
            { id: 21, parentId: 20, name: "Groceries", path: "Shopping → Groceries", isActive: true,
                hasIncome: false, hasExpense: true, explicitFamilyCategoryId: null, effectiveFamilyCategoryId: 50, inheritedFromCategoryId: 20 },
            { id: 22, parentId: null, name: "Salary", path: "Salary", isActive: true,
                hasIncome: true, hasExpense: false, explicitFamilyCategoryId: null, effectiveFamilyCategoryId: null, inheritedFromCategoryId: null },
        ],
    }],
    coverage: { mappedCount: 2, totalCount: 3 },
};

const mount = () => render(
    <MemoryRouter initialEntries={["/dashboard/family-categories"]}>
        <Routes>
            <Route path="/dashboard/family-categories" element={<FamilyReportCategories />} />
            <Route path="/dashboard" element={<h1>Dashboard</h1>} />
        </Routes>
    </MemoryRouter>,
);

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    mocks.state.linkedAccount.linkState.state = "master";
    mocks.get.mockResolvedValue({ data: fixture });
    mocks.post.mockResolvedValue({});
    mocks.put.mockResolvedValue({});
    mocks.delete.mockResolvedValue({});
});

afterEach(() => vi.unstubAllGlobals());

it("shows the effective count and lists only unmapped personal categories", async () => {
    const user = userEvent.setup();
    mount();
    expect(await screen.findByText("2 of 3")).toBeVisible();
    const row = screen.getByRole("row", { name: /Household/ });
    expect(within(row).getByText("1")).toBeInTheDocument();
    await user.click(screen.getByText("Anna (1)"));
    expect(screen.getByText("Salary")).toBeVisible();
    expect(screen.queryByText("Shopping → Groceries")).not.toBeInTheDocument();
});

it("creates a configuration through the shared Drawer", async () => {
    const user = userEvent.setup();
    mount();
    await screen.findByText("2 of 3");
    await user.click(screen.getByRole("button", { name: "familyReportCategories.add" }));
    await user.type(await screen.findByLabelText("categories.name"), "Travel");
    await user.click(screen.getByRole("button", { name: "common.create" }));
    await waitFor(() => expect(mocks.post).toHaveBeenCalledWith("/family-report-categories",
        { name: "Travel", type: 2, sortOrder: 0, isActive: true, mappings: [] }));
});

it("removes a mapping, then confirms deletion separately", async () => {
    const user = userEvent.setup();
    mount();
    const rowButton = await screen.findByRole("button", { name: "Household" });
    rowButton.focus();
    await user.keyboard("{Enter}");
    await screen.findByText("Shopping");
    await user.click(screen.getByRole("button", { name: "familyReportCategories.removePath" }));
    await user.click(screen.getByRole("button", { name: "common.save" }));
    await waitFor(() => expect(mocks.put).toHaveBeenCalledWith("/family-report-categories/50",
        { name: "Household", type: 2, sortOrder: 0, isActive: true, revision: "saved-revision", mappings: [] }));

    await user.click(await screen.findByRole("button", { name: "Household" }));
    await user.click(await screen.findByRole("button", { name: "common.delete" }));
    const confirm = (await screen.findByText("familyReportCategories.deleteConfirm")).closest<HTMLElement>("[role=dialog]");
    if (!confirm) throw new Error("Missing delete confirmation dialog");
    expect(mocks.delete).not.toHaveBeenCalled();
    await user.click(within(confirm).getByRole("button", { name: "common.delete" }));
    await waitFor(() => expect(mocks.delete).toHaveBeenCalledWith("/family-report-categories/50"));
});

it("redirects linked users without requesting configuration", async () => {
    mocks.state.linkedAccount.linkState.state = "linked";
    mount();
    expect(await screen.findByRole("heading", { name: "Dashboard" })).toBeVisible();
    expect(mocks.get).not.toHaveBeenCalled();
});
