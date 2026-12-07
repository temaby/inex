import { buildDashboardCategorySlices, type DashboardCategoryMode } from "../Dashboard/dashboard-utils";
import {
    createOverviewRounder, getOverviewCategoryChanges, getOverviewChangeTone, getOverviewSummary, getOverviewTotals,
} from "./financial-overview-comparison";

const round = createOverviewRounder("USD");
const categories = [
    { id: 1, name: "Home" },
    { id: 2, name: "Food", parentId: 1 },
    { id: 3, name: "Food", parentId: 2 },
    { id: 4, name: "Food" },
    { id: 5, name: "Food" },
    { id: 6, name: "Transfer", isSystem: true },
    { id: 7, name: "Internal transfer", isSystem: true, systemCode: "internal-transfer" },
];
const current = [{ id: 3, value: -40 }, { id: 2, value: 5 }, { id: 4, value: -10 }];
const reference = [{ id: 2, value: -10 }, { id: 3, value: -20 }, { id: 2, value: 25 }, { id: 5, value: -8 }];

describe("period financial calculations", () => {
    it("uses the same gross income, expense, refund and transfer treatment for both results", () => {
        const summarize = (reportData: typeof current) => getOverviewSummary(getOverviewTotals({
            income: buildDashboardCategorySlices({ categories, reportData, flow: "income", mode: "parent", otherLabel: "Other" }),
            expense: buildDashboardCategorySlices({ categories, reportData, flow: "expense", mode: "parent", otherLabel: "Other" }),
        }), round);
        expect(summarize(current)).toEqual({ income: 5, expense: 50, result: -45 });
        expect(summarize(reference)).toEqual({ income: 25, expense: 38, result: -13 });
        expect(summarize([...current, { id: 7, value: -100 }, { id: 7, value: 100 }]))
            .toEqual({ income: 105, expense: 150, result: -45 });
        expect(summarize([...reference, { id: 7, value: -10 }, { id: 7, value: 20 }]))
            .toEqual({ income: 45, expense: 48, result: -3 });
        expect(summarize([])).toEqual({ income: 0, expense: 0, result: 0 });
    });

    it("rounds both totals before calculating the existing result and removes negative zero", () => {
        expect(getOverviewSummary({ income: 10.505, expense: 10.504 }, round)).toEqual({ income: 10.51, expense: 10.50, result: 0.01 });
        expect(round(-0.004)).toBe(0);
        const jpy = createOverviewRounder("JPY");
        expect(getOverviewSummary({ income: 5.4, expense: 5.6 }, jpy)).toEqual({ income: 5, expense: 6, result: -1 });
    });

    it.each([
        ["income", 3, "income"], ["income", -3, "expense"],
        ["expense", 3, "expense"], ["expense", -3, "income"],
        ["result", 3, "income"], ["result", -3, "expense"], ["result", 0, "neutral"],
    ] as const)("gives a %s change of %s the %s tone", (metric, change, tone) => {
        expect(getOverviewChangeTone(change, metric)).toBe(tone);
    });
});

describe("category changes by stable identifier", () => {
    const compare = (mode: DashboardCategoryMode, selectedParentId?: number) => {
        const build = (reportData: typeof current) => buildDashboardCategorySlices({
            categories, reportData, flow: "expense", mode, selectedParentId, otherLabel: "Other",
        });
        return getOverviewCategoryChanges(build(current), build(reference), round);
    };

    it("includes both one-sided categories with identical names and groups each descendant once", () => {
        expect(compare("parent")).toEqual([
            { id: 1, label: "Home", referenceOnly: false, referenceAmount: 30, change: 10 },
            { id: 4, label: "Food", referenceOnly: false, referenceAmount: 0, change: 10 },
            { id: 5, label: "Food", referenceOnly: true, referenceAmount: 8, change: -8 },
        ]);
    });

    it("compares individual categories in subcategory mode and branches when drilling into a parent", () => {
        expect(compare("child").map(({ id, change }) => [id, change])).toEqual([[3, 20], [4, 10], [2, -10], [5, -8]]);
        expect(compare("parent", 1)).toEqual([{ id: 2, label: "Food", referenceOnly: false, referenceAmount: 30, change: 10 }]);
    });

    it("finds categories inside Other when they rank differently across periods", () => {
        const build = (rows: number[]) => buildDashboardCategorySlices({
            categories: rows.map((_, id) => ({ id, name: String(id) })),
            reportData: rows.map((value, id) => ({ id, value })), flow: "income", mode: "parent", otherLabel: "Other",
        });
        const selected = build([3, 4, 5, 6, 7, 8, 9, 10, 11]);
        const previous = build([11, 10, 9, 8, 7, 6, 5, 4, 3]);
        expect(selected[selected.length - 1]?.isOther).toBe(true);
        expect(previous[previous.length - 1]?.isOther).toBe(true);
        expect(getOverviewCategoryChanges(selected, previous, round).map(({ id, change }) => [id, change]))
            .toEqual([[8, 8], [7, 6], [6, 4], [5, 2], [4, 0], [3, -2], [2, -4], [1, -6], [0, -8]]);
    });
});
