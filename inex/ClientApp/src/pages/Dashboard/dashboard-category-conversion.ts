import type { TransactionResponse } from "../../model/Transaction/TransactionResponse";
import type { ExchangeRateItem } from "../../store/rates/rates-slice";
import { getBaseCurrencyEquivalent, getTransactionLocalDate } from "../Transactions/transaction-ledger-utils";
import { hasSystemAncestor, type DashboardCategorySource } from "./dashboard-utils";

export function getCategoryActivity(categories: DashboardCategorySource[], transactions: TransactionResponse[]) {
    const categoriesById = new Map(categories.map((category) => [category.id, category]));
    return transactions.filter((transaction) => !hasSystemAncestor(
        categoriesById.get(transaction.categoryId) ?? { id: transaction.categoryId }, categoriesById,
    ));
}

export function convertCategoryActivity(
    transactions: TransactionResponse[],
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
    for (const transaction of transactions) {
        const { amount, accountCurrency, created, categoryId } = transaction;
        if (amount === 0) continue;
        if (accountCurrency === baseCurrency) {
            rows.push({ id: categoryId, value: amount });
            continue;
        }

        const date = getTransactionLocalDate(created);
        const converted = getBaseCurrencyEquivalent(amount, accountCurrency, created, baseCurrency, ratesByDay.get(date) ?? []);
        if (!converted) {
            const missing = amount > 0 ? incomeMissingRates : expenseMissingRates;
            missing.add(`${accountCurrency} (${date})`);
            // A sign marker routes an unconverted category through the same flow and hierarchy.
            missingRows.push({ id: categoryId, value: Math.sign(amount) });
            continue;
        }
        rows.push({ id: categoryId, value: converted.value });
    }

    return { rows, missingRows, incomeMissingRates: [...incomeMissingRates], expenseMissingRates: [...expenseMissingRates] };
}
