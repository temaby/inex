import type { ReactNode } from "react";
import type { DashboardCategoryMode, DashboardCategorySlice } from "./dashboard-utils";

export function getDistributionCategoryKeys(slices: DashboardCategorySlice[]): string {
    return slices.map(({ key, members }) => members
        ? `${key}:${members.map((member) => member.key).sort().join(",")}` : key).sort().join("|");
}

export interface CategoryDistributionProps {
    baseCurrency: string;
    categoryMode: DashboardCategoryMode;
    slices: DashboardCategorySlice[];
    parentName?: string;
    autoExpanded?: boolean;
    scopeKey?: string;
    pending: boolean;
    error: boolean;
    missingRates: string[];
    unavailable: (currencies: string[]) => ReactNode;
    onReturnToParents: () => void;
    onSelectCategory: (slice: DashboardCategorySlice) => void;
    period?: {
        total: number;
        totalLabel: string;
        emptyLabel?: string;
        getLabel?: (slice: DashboardCategorySlice) => string;
        comparison?: {
            renderChange: (slice: DashboardCategorySlice, descriptionId: string) => ReactNode;
        };
    };
}
