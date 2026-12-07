export function categoryCashFlowBuckets(transactions) {
  const grouped = new Map();
  for (const { created, accountCurrency, categoryId, amount } of transactions) {
    const date = created.slice(0, 10);
    const key = `${date}:${accountCurrency}:${categoryId}`;
    const bucket = grouped.get(key) ?? { date, currency: accountCurrency, categoryId, income: 0, expense: 0, recordCount: 0 };
    bucket.income += Math.max(amount, 0);
    bucket.expense += Math.min(amount, 0);
    bucket.recordCount++;
    grouped.set(key, bucket);
  }
  return [...grouped.values()];
}
