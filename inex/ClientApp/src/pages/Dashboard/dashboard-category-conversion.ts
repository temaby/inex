import type { ExchangeRateItem } from "../../store/rates/rates-slice";
import type { TransactionCategoryCashFlowBucket } from "../../store/transactions/transactions-api";
import { getBaseCurrencyEquivalent } from "../Transactions/transaction-ledger-utils";
import type { DashboardCategorySource } from "./dashboard-utils";

export function getChartCategoryBuckets(
    buckets: TransactionCategoryCashFlowBucket[] | undefined,
    categories: DashboardCategorySource[] | undefined,
) {
    if (!buckets || !categories) return undefined;
    const categoriesById = new Map(categories.map((category) => [category.id, category]));
    const hiddenIds = new Set<number>();
    for (const category of categories) {
        // The API classifies system postings. Preserve the chart's legacy treatment
        // of ordinary categories nested under a system category.
        if (category.isSystem) continue;
        const visited = new Set<number>([category.id]);
        let parentId = category.parentId;
        while (parentId != null && !visited.has(parentId)) {
            const parent = categoriesById.get(parentId);
            if (parent?.isSystem) {
                hiddenIds.add(category.id);
                break;
            }
            visited.add(parentId);
            parentId = parent?.parentId;
        }
    }
    return buckets.filter((bucket) => !hiddenIds.has(bucket.categoryId));
}

export function categoryBucketNeedsRate(bucket: TransactionCategoryCashFlowBucket, baseCurrency: string) {
    return (bucket.income !== 0 || bucket.expense !== 0)
        && bucket.currency.toUpperCase() !== baseCurrency.toUpperCase();
}

export function convertCategoryActivity(
    buckets: readonly TransactionCategoryCashFlowBucket[],
    baseCurrency: string,
    exchangeRates: ExchangeRateItem[],
) {
    const ratesByDay = new Map<string, ExchangeRateItem[]>();
    for (const rate of exchangeRates) {
        const date = rate.date.slice(0, 10);
        const dayRates = ratesByDay.get(date);
        if (dayRates) dayRates.push(rate);
        else ratesByDay.set(date, [rate]);
    }

    const rows: Array<{ id: number; value: number }> = [];
    const missingRows: Array<{ id: number; value: number }> = [];
    const incomeMissingRates = new Set<string>();
    const expenseMissingRates = new Set<string>();
    for (const { date, currency, categoryId, income, expense } of buckets) {
        const dateKey = date.slice(0, 10);
        for (const amount of [income, expense]) {
            if (amount === 0) continue;
            if (currency.toUpperCase() === baseCurrency.toUpperCase()) {
                rows.push({ id: categoryId, value: amount });
                continue;
            }
            const converted = getBaseCurrencyEquivalent(amount, currency, dateKey, baseCurrency, ratesByDay.get(dateKey) ?? []);
            if (!converted) {
                const missing = amount > 0 ? incomeMissingRates : expenseMissingRates;
                missing.add(`${currency} (${dateKey})`);
                missingRows.push({ id: categoryId, value: Math.sign(amount) });
                continue;
            }
            rows.push({ id: categoryId, value: converted.value });
        }
    }

    return { rows, missingRows, incomeMissingRates: [...incomeMissingRates], expenseMissingRates: [...expenseMissingRates] };
}
