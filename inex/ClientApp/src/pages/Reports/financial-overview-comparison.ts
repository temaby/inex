import { getCurrencyFractionDigits } from "../../utils/formatAmount";
import type { DashboardCategorySlice, DashboardFlow } from "../Dashboard/dashboard-utils";

type Distributions = Record<DashboardFlow, DashboardCategorySlice[]>;

export function getOverviewTotals(distributions: Distributions) {
    const total = (flow: DashboardFlow) => distributions[flow].reduce((sum, slice) => sum + slice.amount, 0);
    return { income: total("income"), expense: total("expense") };
}

export function createOverviewRounder(currency: string) {
    const formatter = new Intl.NumberFormat("en", {
        useGrouping: false,
        maximumFractionDigits: getCurrencyFractionDigits(currency),
    });
    return (value: number) => {
        const rounded = Number(formatter.format(value));
        return rounded === 0 ? 0 : rounded;
    };
}

export function getOverviewSummary(totals: ReturnType<typeof getOverviewTotals>, round: ReturnType<typeof createOverviewRounder>) {
    const income = round(totals.income);
    const expense = round(totals.expense);
    return { income, expense, result: round(income - expense) };
}

export function getOverviewCategoryAmountChange(current: number, reference: number, round: ReturnType<typeof createOverviewRounder>) {
    return round(round(current) - round(reference));
}

export function getOverviewCategoryChanges(
    current: DashboardCategorySlice[], reference: DashboardCategorySlice[], round: ReturnType<typeof createOverviewRounder>,
    missingCurrent: DashboardCategorySlice[] = [], missingReference: DashboardCategorySlice[] = [],
) {
    // The ranker groups smaller rows into Other independently in each period.
    const byId = (slices: DashboardCategorySlice[]) => new Map(
        slices.flatMap((slice) => slice.isOther ? slice.members ?? [] : [slice]).map((slice) => [slice.id, slice]),
    );
    const currentById = byId(current);
    const referenceById = byId(reference);
    const missingCurrentById = byId(missingCurrent);
    const missingReferenceById = byId(missingReference);
    const ids = new Set([...currentById.keys(), ...referenceById.keys(), ...missingCurrentById.keys(), ...missingReferenceById.keys()]);

    return Array.from(ids, (id) => {
        const primary = currentById.get(id);
        const previous = referenceById.get(id);
        const incompletePrimary = missingCurrentById.get(id);
        const incompletePrevious = missingReferenceById.get(id);
        const currentAmount = primary?.amount ?? 0;
        const referenceAmount = previous?.amount ?? 0;
        return {
            id,
            label: primary?.label ?? previous?.label ?? incompletePrimary?.label ?? incompletePrevious?.label,
            referenceOnly: !primary && !incompletePrimary,
            referenceAmount,
            change: incompletePrimary || incompletePrevious
                ? undefined : getOverviewCategoryAmountChange(currentAmount, referenceAmount, round),
        };
    });
}

export function getOverviewChangeTone(change: number, metric: DashboardFlow | "result") {
    if (change === 0) return "neutral";
    return (metric === "expense" ? change < 0 : change > 0) ? "income" : "expense";
}
