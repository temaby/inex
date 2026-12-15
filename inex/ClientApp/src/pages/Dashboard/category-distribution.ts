import type { ReactNode } from "react";
import type { FamilyCategoryContribution } from "../../model/Report/FamilyStatistics";
import type { DashboardCategoryMode, DashboardCategorySlice } from "./dashboard-utils";

export function getDistributionCategoryKeys(slices: DashboardCategorySlice[]): string {
    return slices.map(({ key, members }) => members
        ? `${key}:${members.map((member) => member.key).sort().join(",")}` : key).sort().join("|");
}

export interface ReadOnlyCategoryDistribution {
    total: number | null;
    contributions: ReadonlyMap<string, FamilyCategoryContribution[]>;
    participantNames: ReadonlyMap<number, string>;
}

interface CategoryDistributionBaseProps {
    baseCurrency: string;
    slices: DashboardCategorySlice[];
    parentName?: string;
    autoExpanded?: boolean;
    scopeKey?: string;
    pending: boolean;
    error: boolean;
    missingRates: string[];
    unavailable: (currencies: string[]) => ReactNode;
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

export type CategoryDistributionProps = CategoryDistributionBaseProps & (
    | {
        readOnly?: never;
        categoryMode: DashboardCategoryMode;
        onReturnToParents: () => void;
        onSelectCategory: (slice: DashboardCategorySlice) => void;
    }
    | {
        readOnly: ReadOnlyCategoryDistribution;
        categoryMode?: never;
        onReturnToParents?: never;
        onSelectCategory?: never;
    }
);
