export interface FamilyTotals {
  balance: number | null;
  income: number | null;
  expenses: number | null;
  surplus: number | null;
  balanceComplete: boolean;
  cashFlowComplete: boolean;
}

export interface FamilyCategory {
  userId: number;
  username: string;
  categoryId: number;
  path: string;
  amount: number;
}

export interface FamilyCategoryContribution {
  userId: number;
  amount: number;
  sourceCategories?: Array<{ categoryId: number; path: string; amount: number }> | null;
}

export interface ConsolidatedFamilyCategory {
  categoryId: number | null;
  name?: string | null;
  amount: number;
  participants: FamilyCategoryContribution[];
}

export interface FamilyStatistics {
  year: number;
  month: number;
  currency: string;
  balanceDate: string;
  totals: FamilyTotals;
  participants: Array<{ userId: number; username: string; isMaster: boolean; totals: FamilyTotals }>;
  incomeCategories: FamilyCategory[] | null;
  expenseCategories: FamilyCategory[] | null;
  consolidatedIncomeCategories?: ConsolidatedFamilyCategory[] | null;
  consolidatedExpenseCategories?: ConsolidatedFamilyCategory[] | null;
  missingRates: Array<{ scope: "balance" | "cashFlow"; currency: string; date: string }>;
}
