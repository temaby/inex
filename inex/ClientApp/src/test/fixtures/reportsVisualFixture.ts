import type { BudgetReportResponse } from "../../model/Report/BudgetReport";
import type { TransactionResponse } from "../../model/Transaction/TransactionResponse";
import type { CategoryExchangeRate } from "../../pages/Categories/categories.utils";
import type { CategoryResponse } from "../../store/categories/categories-api";
import type { AccountResponse } from "../../store/accounts/accounts-api";
import type { CategoryReportResponse, HistoryReportResponse } from "../../store/report/report-api";

interface ReportsVisualFixtureRate extends CategoryExchangeRate {
  id: number;
  date: string;
  isTemporary: boolean;
}

export const reportsVisualFixtureMeta = {
  dataMode: "fixture",
  locale: "en",
  baseline: "Reports mockup parity",
  fixedNow: "2026-04-30T12:00:00.000Z",
  expectedBaseCurrency: "USD",
  expectedReportCardCount: 4,
  expectedCategoryReportRows: 4,
  expectedBudgetReportRows: 5,
  expectedHistoryMonths: 12,
  nonApplicableStates: ["filter-empty", "drawer-open", "expanded-row"],
} as const;

export const reportsVisualFixtureCurrencies = [
  { id: 1, key: "USD", name: "USD" },
  { id: 2, key: "PLN", name: "PLN" },
  { id: 3, key: "UZS", name: "UZS" },
] as const;

export const reportsVisualFixtureAccounts: AccountResponse[] = [
  {
    id: 101,
    key: "daily-usd",
    name: "Daily USD",
    description: "Primary spending account",
    isEnabled: true,
    isFavourite: true,
    currencyId: 1,
    currency: "USD",
  },
  {
    id: 102,
    key: "savings-pln",
    name: "Savings PLN",
    description: "Savings account",
    isEnabled: true,
    isFavourite: true,
    currencyId: 2,
    currency: "PLN",
  },
];

export const reportsVisualFixtureRates: ReportsVisualFixtureRate[] = [
  { id: 1, currencyFrom: "USD", currencyTo: "PLN", date: "2026-04-30", rate: 4, isTemporary: false },
  { id: 2, currencyFrom: "USD", currencyTo: "UZS", date: "2026-04-30", rate: 12000, isTemporary: false },
];

export const reportsVisualFixtureCategories: CategoryResponse[] = [
  {
    id: 401,
    key: "living",
    name: "Living",
    description: "Daily life",
    parentId: null,
    isEnabled: true,
    isSystem: false,
    systemCode: null,
  },
  {
    id: 402,
    key: "groceries",
    name: "Groceries",
    description: "Food and household",
    parentId: 401,
    isEnabled: true,
    isSystem: false,
    systemCode: null,
  },
  {
    id: 403,
    key: "transport",
    name: "Transport",
    description: "Transit and fuel",
    parentId: 401,
    isEnabled: true,
    isSystem: false,
    systemCode: null,
  },
  {
    id: 404,
    key: "home",
    name: "Home",
    description: "Rent and utilities",
    parentId: null,
    isEnabled: true,
    isSystem: false,
    systemCode: null,
  },
  {
    id: 405,
    key: "rent",
    name: "Rent",
    description: "Apartment rent",
    parentId: 404,
    isEnabled: true,
    isSystem: false,
    systemCode: null,
  },
  {
    id: 406,
    key: "utilities",
    name: "Utilities",
    description: "Power and internet",
    parentId: 404,
    isEnabled: true,
    isSystem: false,
    systemCode: null,
  },
  {
    id: 407,
    key: "dining",
    name: "Dining out",
    description: "Restaurants and cafes",
    parentId: 401,
    isEnabled: true,
    isSystem: false,
    systemCode: null,
  },
  {
    id: 408,
    key: "income",
    name: "Income",
    description: "Money in",
    parentId: null,
    isEnabled: true,
    isSystem: false,
    systemCode: null,
  },
  {
    id: 409,
    key: "internal-transfer",
    name: "Internal transfer",
    description: "Transfer from another household member",
    parentId: null,
    isEnabled: true,
    isSystem: true,
    systemCode: "internal-transfer",
  },
  {
    id: 410,
    key: "salary",
    name: "Salary",
    description: null,
    parentId: 408,
    isEnabled: true,
    isSystem: false,
    systemCode: null,
  },
  {
    id: 411,
    key: "freelance",
    name: "Freelance",
    description: null,
    parentId: 408,
    isEnabled: true,
    isSystem: false,
    systemCode: null,
  },
  {
    id: 412,
    key: "maintenance",
    name: "Maintenance",
    description: null,
    parentId: 404,
    isEnabled: true,
    isSystem: false,
    systemCode: null,
  },
];

export const reportsVisualFixtureOverviewTransactions: TransactionResponse[] = ([
  [410, "2026-03-31T23:59:59", 301.25, "USD"],
  [410, "2026-04-01T00:00:00", 2450.25, "USD"],
  [402, "2026-04-15T00:00:00", -505.50, "USD"],
  [403, "2026-04-17T13:20:00", -56, "USD"],
  [402, "2026-04-20T17:00:00", 20, "USD"],
  [405, "2026-04-20T23:59:59", -1450, "USD"],
  [409, "2026-04-21T12:00:00", 1000, "USD"],
  [406, "2026-04-30T15:00:00", -80, "PLN"],
  [411, "2026-04-30T23:59:59", 750, "USD"],
] as const).map(([categoryId, created, amount, accountCurrency], index) => ({
  id: index + 1, categoryId, created, amount, accountCurrency, accountId: accountCurrency === "PLN" ? 102 : 101,
  comment: null, tags: [], refs: [],
}));

export const reportsVisualFixtureLinkedOverviewTransactions: TransactionResponse[] = ([
  [1410, "2026-04-05T10:40:00", 650, "PLN"],
  [1402, "2026-04-18T18:20:00", -150.75, "PLN"],
] as const).map(([categoryId, created, amount, accountCurrency], index) => ({
  id: index + 1001, categoryId, created, amount, accountCurrency, accountId: 103,
  comment: null, tags: [], refs: [],
}));

export const reportsVisualFixtureReferenceOnlyCategories: CategoryResponse[] = [
  ...reportsVisualFixtureCategories,
  { ...reportsVisualFixtureCategories[0], id: 413, key: "travel", name: "Travel", description: null },
  { ...reportsVisualFixtureCategories[0], id: 414, key: "dividends", name: "Dividends", description: null },
];

export const reportsVisualFixtureReferenceOnlyTransactions: TransactionResponse[] = [
  ...reportsVisualFixtureOverviewTransactions,
  { ...reportsVisualFixtureOverviewTransactions[0], id: 100, categoryId: 413, amount: -50 },
  { ...reportsVisualFixtureOverviewTransactions[0], id: 101, categoryId: 414, amount: 25 },
];

export const reportsVisualFixtureDenseOverviewCategories = reportsVisualFixtureCategories.map((category) => ({
  ...category,
  parentId: null,
  name: category.id === 401 ? "Groceries, household essentials and recurring family purchases" : category.name,
}));

export const reportsVisualFixtureDenseOverviewTransactions: TransactionResponse[] = ([
  [401, -123456789.99], [402, -10.01], [403, -20], [404, -30], [405, -40],
  [406, -50], [407, -60], [408, -70], [412, -80],
  [408, 9580], [410, 200], [411, 100], [404, 60], [401, 40], [407, 19.99], [412, 0.01],
] as const).map<TransactionResponse>(([categoryId, amount], index) => ({
  id: index + 2001, categoryId, amount, created: "2026-04-15T12:00:00", accountCurrency: "USD", accountId: 101,
  comment: null, tags: [], refs: [],
})).concat(Array.from({ length: 101 }, (_, index) => ({
  id: index + 3001, categoryId: 401, amount: -9_999_999_999, created: "2026-03-15T12:00:00", accountCurrency: "USD", accountId: 101,
  comment: null, tags: [], refs: [],
})));

export const reportsVisualFixtureCategoryReport: CategoryReportResponse = {
  data: [
    {
      id: 402,
      key: "groceries",
      name: "Groceries",
      description: "Food and household",
      parentId: 401,
      isSystem: false,
      value: -505,
      children: [],
    },
    {
      id: 403,
      key: "transport",
      name: "Transport",
      description: "Transit and fuel",
      parentId: 401,
      isSystem: false,
      value: -56,
      children: [],
    },
    {
      id: 407,
      key: "dining",
      name: "Dining out",
      description: "Restaurants and cafes",
      parentId: 401,
      isSystem: false,
      value: -14,
      children: [],
    },
    {
      id: 405,
      key: "rent",
      name: "Rent",
      description: "Apartment rent",
      parentId: 404,
      isSystem: false,
      value: -1450,
      children: [],
    },
    {
      id: 406,
      key: "utilities",
      name: "Utilities",
      description: "Power and internet",
      parentId: 404,
      isSystem: false,
      value: -80,
      children: [],
    },
    {
      id: 410,
      key: "salary",
      name: "Salary",
      description: "",
      parentId: 408,
      isSystem: false,
      value: 2450,
      children: [],
    },
    {
      id: 411,
      key: "freelance",
      name: "Freelance",
      description: "",
      parentId: 408,
      isSystem: false,
      value: 750,
      children: [],
    },
  ],
  metadata: {
    name: "April 2026 category report",
    currency: "USD",
    internalTransfers: {
      amountReceived: 740,
      amountSent: 280,
      netChange: 460,
      transactionCount: 3,
    },
  },
};

export const reportsVisualFixtureBudgetReport: BudgetReportResponse = {
  data: [
    {
      categoryName: "Groceries",
      categoryIds: [402],
      budgetedAmount: 420,
      spentAmount: 505,
      remainingAmount: -85,
      percentageUsed: 120.24,
    },
    {
      categoryName: "Rent",
      categoryIds: [405],
      budgetedAmount: 1450,
      spentAmount: 1450,
      remainingAmount: 0,
      percentageUsed: 100,
    },
    {
      categoryName: "Transport",
      categoryIds: [403],
      budgetedAmount: 120,
      spentAmount: 56,
      remainingAmount: 64,
      percentageUsed: 46.67,
    },
    {
      categoryName: "Utilities",
      categoryIds: [406],
      budgetedAmount: 220,
      spentAmount: 80,
      remainingAmount: 140,
      percentageUsed: 36.36,
    },
    {
      categoryName: "Dining out",
      categoryIds: [407],
      budgetedAmount: 180,
      spentAmount: 14,
      remainingAmount: 166,
      percentageUsed: 7.78,
    },
  ],
  metadata: {
    name: "April 2026 budget comparison",
    currency: "USD",
    start: "2026-04-01T00:00:00.000Z",
    end: "2026-04-30T23:59:59.999Z",
    totalIncome: 3200,
    totalOutcome: 2105,
  },
};

export const reportsVisualFixtureHistoryReport: HistoryReportResponse = {
  data: [
    { month: 1, monthName: "Jan", income: 3050, expense: -2320, savings: 730 },
    { month: 2, monthName: "Feb", income: 3080, expense: -4390, savings: -1310 },
    { month: 3, monthName: "Mar", income: 3100, expense: -2550, savings: 550 },
    { month: 4, monthName: "Apr", income: 3200.25, expense: -2105.5, savings: 1094.75 },
    { month: 5, monthName: "May", income: 0, expense: 0, savings: 0 },
    { month: 6, monthName: "Jun", income: 3250, expense: -2790, savings: 460 },
    { month: 7, monthName: "Jul", income: 3300, expense: 0, savings: 3300 },
    { month: 8, monthName: "Aug", income: 3320, expense: -2925, savings: 395 },
    { month: 9, monthName: "Sep", income: 0, expense: -3010, savings: -3010 },
    { month: 10, monthName: "Oct", income: 3380, expense: -2860, savings: 520 },
    { month: 11, monthName: "Nov", income: 0.02, expense: -0.03, savings: -0.01 },
    { month: 12, monthName: "Dec", income: 3450, expense: -3120, savings: 330 },
  ],
};
