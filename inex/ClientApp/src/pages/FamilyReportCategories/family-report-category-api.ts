import apiClient from "../../utils/apiClient";

export const reportCategoryTypes = { income: 1, expense: 2 } as const;
export type ReportCategoryType = typeof reportCategoryTypes[keyof typeof reportCategoryTypes];

export interface FamilyReportMapping {
    sourceUserId: number;
    sourceCategoryId: number;
    includeDescendants: boolean;
}

export interface FamilyReportCategoryFields {
    name: string;
    type: ReportCategoryType;
    sortOrder: number;
    isActive: boolean;
}

export interface FamilyReportCategory extends FamilyReportCategoryFields {
    id: number;
    revision: string;
    mappings: FamilyReportMapping[];
}

export interface SourceCategory {
    id: number;
    parentId: number | null;
    name: string;
    path: string;
    isActive: boolean;
    hasIncome: boolean;
    hasExpense: boolean;
    explicitFamilyCategoryId: number | null;
    effectiveFamilyCategoryId: number | null;
    inheritedFromCategoryId: number | null;
}

export interface FamilyReportParticipant {
    userId: number;
    username: string;
    isMaster: boolean;
    categories: SourceCategory[];
}

export interface FamilyReportConfiguration {
    categories: FamilyReportCategory[];
    participants: FamilyReportParticipant[];
    coverage: { mappedCount: number; totalCount: number };
}

const route = "/family-report-categories";

export const getFamilyReportConfiguration = async (signal: AbortSignal) =>
    (await apiClient.get<FamilyReportConfiguration>(route, { signal })).data;

export const saveFamilyReportCategory = (
    fields: FamilyReportCategoryFields, mappings: FamilyReportMapping[], current?: FamilyReportCategory,
) => current
    ? apiClient.put(`${route}/${current.id}`, { ...fields, mappings, revision: current.revision })
    : apiClient.post(route, { ...fields, mappings });

export const deleteFamilyReportCategory = (id: number) => apiClient.delete(`${route}/${id}`);

export const supportsReportType = (source: SourceCategory, type: ReportCategoryType) =>
    type === reportCategoryTypes.income ? source.hasIncome || !source.hasExpense : source.hasExpense || !source.hasIncome;

export const reportCategoryTypeKey = (type: ReportCategoryType) =>
    type === reportCategoryTypes.income ? "familyReportCategories.income" : "familyReportCategories.expense";
