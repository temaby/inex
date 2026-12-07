import path from "node:path";

import { createApiFixtureHandler, jsonResponse, loadFixture, problemResponse, resolveVisualQaPaths } from "./harness.mjs";
import { categoryCashFlowBuckets } from "./cash-flow-fixture.mjs";

export const { clientRoot, repoRoot } = resolveVisualQaPaths(import.meta.url);
const fixturePath = path.join(clientRoot, "src/test/fixtures/dashboardVisualFixture.ts");
export const dashboardFixture = loadFixture(fixturePath, `Dashboard fixture is missing: ${fixturePath}`);

const authUser = {
  id: 1,
  username: "QA",
  email: "qa@example.test",
  currencyId: 1,
  languageCode: "en",
};

export function createDashboardFixtureApiHandler(fixture, requestLog, unhandledApiRequests, scenarioRef) {
  return createApiFixtureHandler({
    requestLog,
    unhandledApiRequests,
    scenarioRef,
    handleRequest: ({ url, method, scenario }) => {
      if (url.pathname === "/api/auth/refresh" && method === "POST") {
        return jsonResponse({ accessToken: "visual-qa-token", expiresIn: 3600 });
      }
      if (url.pathname === "/api/auth/me" && method === "GET") {
        return jsonResponse(authUser);
      }
      if (url.pathname === "/api/auth/link-state" && method === "GET" && scenario === "linked") {
        return jsonResponse({
          state: "master",
          masterAccount: null,
          linkedAccounts: [{ id: 2, username: "Linked QA", email: "linked@example.test", baseCurrency: "USD" }],
        });
      }
      if (url.pathname === "/api/accounts" && method === "GET") {
        const isLinked = url.searchParams.get("linkedUserId") === "2";
        return jsonResponse({
          data: scenario === "empty" ? [] : fixture.dashboardVisualFixtureAccounts.map((account) => ({
            ...account,
            name: isLinked ? `Linked ${account.name}` : account.name,
          })),
        });
      }
      if (url.pathname === "/api/accounts/details" && method === "GET") {
        const isLinked = url.searchParams.get("linkedUserId") === "2";
        const requestedIds = [...url.searchParams.entries()]
          .filter(([key]) => /^ids\[\d+\]$/.test(key))
          .map(([, value]) => Number(value));
        return jsonResponse({
          data: scenario === "empty"
            ? []
            : fixture.dashboardVisualFixtureAccountSummaries
              .filter((account) => requestedIds.includes(account.id))
              .map((account) => ({ ...account, name: isLinked ? `Linked ${account.name}` : account.name })),
        });
      }
      if (url.pathname === "/api/categories" && method === "GET") {
        if (scenario === "category-error") {
          return problemResponse("Category fixture failure", "Controlled category read failure.", 500);
        }
        return jsonResponse({ data: scenario === "empty" ? [] : fixture.dashboardVisualFixtureCategories });
      }
      if (url.pathname === "/api/transactions/summary" && method === "GET") {
        if (scenario === "summary-error") {
          return problemResponse("Transaction summary fixture failure", "Controlled summary failure.", 500);
        }
        if (scenario === "empty" || scenario === "no-activity") {
          const summary = fixture.dashboardVisualFixtureEmptyTransactionSummary;
          return jsonResponse({ ...summary, currentScope: { ...summary.currentScope, categoryCashFlowBuckets: [] } });
        }
        const ordinary = fixture.dashboardVisualFixtureTransactions.filter((transaction) =>
          !fixture.dashboardVisualFixtureCategories.find((category) => category.id === transaction.categoryId)?.isSystem);
        const withCategories = (cashFlowBuckets, transactions) => {
          const summary = fixture.dashboardVisualFixtureTransactionSummary;
          return jsonResponse({
            ...summary,
            currentScope: { ...summary.currentScope, cashFlowBuckets, categoryCashFlowBuckets: categoryCashFlowBuckets(transactions) },
          });
        };
        if (scenario === "income-only") {
          return withCategories([{ date: "2026-04-03", currency: "USD", income: 4300, expense: 0, recordCount: 1 }],
            ordinary.filter((transaction) => transaction.amount >= 0));
        }
        if (scenario === "expense-only") {
          return withCategories([{ date: "2026-04-03", currency: "USD", income: 0, expense: -1450, recordCount: 1 }],
            ordinary.filter((transaction) => transaction.amount < 0));
        }
        return withCategories(fixture.dashboardVisualFixtureTransactionSummary.currentScope.cashFlowBuckets, ordinary);
      }
      if (url.pathname === "/api/transactions" && method === "GET") {
        if (scenario === "category-error") {
          return problemResponse("Category transaction fixture failure", "Controlled category transaction failure.", 500);
        }
        const rows = scenario === "empty" || scenario === "no-activity"
          ? []
          : scenario === "income-only"
            ? fixture.dashboardVisualFixtureTransactions.filter((transaction) => transaction.amount >= 0)
            : scenario === "expense-only"
              ? fixture.dashboardVisualFixtureTransactions.filter((transaction) => transaction.amount < 0)
              : fixture.dashboardVisualFixtureTransactions;
        return jsonResponse({ data: rows, metadata: { totalItems: rows.length } });
      }
      if (url.pathname.startsWith("/api/exchange/rates/") && method === "GET") {
        return jsonResponse({ data: scenario === "missing-rate" ? [] : fixture.dashboardVisualFixtureRates });
      }
      return null;
    },
  });
}
