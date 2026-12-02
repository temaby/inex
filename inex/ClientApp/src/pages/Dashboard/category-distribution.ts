import type { ReactNode } from "react";
import type { DashboardCategoryMode, DashboardCategorySlice } from "./dashboard-utils";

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
    period?: { total: number; totalLabel: string; emptyLabel?: string; footer?: ReactNode };
}
