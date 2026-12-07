import path from "node:path";
import { categoryCashFlowBuckets } from "./cash-flow-fixture.mjs";

import {
  buildCommonChecks,
  createApiFixtureHandler,
  evaluate,
  fixedDateInitScript,
  jsonResponse,
  loadFixture,
  playwrightInstalled,
  problemResponse,
  resolveVisualQaPaths,
  runBrowserState,
  runVisualQaScript,
  wait,
  waitFor,
} from "./harness.mjs";

const { clientRoot, repoRoot } = resolveVisualQaPaths(import.meta.url);
const outputDir = path.join(repoRoot, "docs/implementation/visual-qa/reports");
const fixturePath = path.join(clientRoot, "src/test/fixtures/reportsVisualFixture.ts");

const authUser = {
  id: 1,
  username: "QA",
  email: "qa@example.test",
  currencyId: 1,
  languageCode: "en",
};

const defaultViewportHeight = 900;
const yearEnd = "2026-12-31T12:00:00.000Z";
const timezoneId = "Europe/Warsaw";
const chartMonthCount = (state) => state.chartMonths ?? 4;
const overviewRoute = "/reports/overview";
const isOverview = (state) => state.name.startsWith("overview-");
const includesTransfers = (scenario) => scenario.startsWith("transfer-accounting");

const states = [
  ...[1920, 1440, 1280, 1024, 768, 390, 360].map((width) => ({
    name: `overview-${width}`,
    screenshot: `overview-${width}.png`,
    viewport: { width, height: defaultViewportHeight },
    scenario: [1280, 360].includes(width) ? "russian" : "populated",
    language: [1280, 360].includes(width) ? "ru" : "en",
    routePath: width === 1440 ? "/reports" : overviewRoute,
    interaction: width === 1440 ? "open-overview" : undefined,
  })),
  ...[1920, 1440, 1280, 1024, 768, 390, 360].map((width) => ({
    name: `overview-comparison-${width}`,
    screenshot: `overview-comparison-${width}.png`,
    viewport: { width, height: defaultViewportHeight },
    scenario: [1280, 360].includes(width) ? "russian" : "populated",
    language: [1280, 360].includes(width) ? "ru" : "en",
    routePath: overviewRoute,
    interaction: "compare-overview-periods",
  })),
  ...[769, 721].map((width) => ({
    name: `overview-boundary-${width}`,
    screenshot: `overview-boundary-${width}.png`,
    viewport: { width, height: defaultViewportHeight },
    scenario: "russian",
    language: "ru",
    routePath: overviewRoute,
    interaction: "compare-overview-periods",
  })),
  ...[1280, 390, 360].map((width) => ({
    name: `overview-dense-${width}`,
    screenshot: `overview-dense-${width}.png`,
    viewport: { width, height: defaultViewportHeight },
    scenario: "overview-dense",
    routePath: overviewRoute,
    interaction: "compare-overview-periods",
  })),
  {
    name: "overview-comparison-long-russian-360",
    screenshot: "overview-comparison-long-russian-360.png",
    viewport: { width: 360, height: defaultViewportHeight },
    scenario: "russian",
    language: "ru",
    routePath: overviewRoute + "?start=2027-01-15&end=2027-02-14",
    interaction: "compare-overview-periods",
  },
  ...[
    ["previous-month", "?period=previousMonth", "Compared with February 2026"],
    ["custom-period", "?start=2026-04-15&end=2026-04-20", "Compared with April 9–14, 2026"],
  ].map(([name, query, expectedTooltip]) => ({
    name: `overview-comparison-${name}-390`,
    screenshot: `overview-comparison-${name}-390.png`,
    viewport: { width: 390, height: defaultViewportHeight },
    scenario: "populated",
    routePath: overviewRoute + query,
    interaction: "compare-overview-periods",
    expectedTooltip,
  })),
  {
    name: "overview-comparison-disclosures-390",
    screenshot: "overview-comparison-disclosures-390.png",
    viewport: { width: 390, height: defaultViewportHeight },
    scenario: "overview-reference-only",
    routePath: overviewRoute,
    interaction: "compare-overview-periods",
  },
  {
    name: "overview-comparison-elapsed-390",
    screenshot: "overview-comparison-elapsed-390.png",
    viewport: { width: 390, height: defaultViewportHeight },
    scenario: "overview-elapsed",
    routePath: overviewRoute,
    fixedNow: "2026-04-20T12:00:00.000Z",
    interaction: "compare-overview-periods",
  },
  ...[390, 360].map((width) => ({
    name: `overview-calendar-${width}`,
    screenshot: `overview-calendar-${width}.png`,
    viewport: { width, height: defaultViewportHeight },
    scenario: width === 360 ? "russian" : "populated",
    language: width === 360 ? "ru" : "en",
    routePath: overviewRoute,
    interaction: "open-overview-calendar",
  })),
  ...[
    ["custom", 390, "populated", "", "custom-overview-period"],
    ["preset", 1440, "populated", "", "select-overview-preset"],
    ["linked", 1440, "linked", "", "select-linked-account"],
    ["empty", 390, "populated", "?start=2026-03-01&end=2026-03-02"],
    ["missing-rates", 1440, "overview-missing-rates", ""],
  ].map(([name, width, scenario, query, interaction]) => ({
    name: `overview-${name}-${width}`,
    screenshot: `overview-${name}-${width}.png`,
    viewport: { width, height: defaultViewportHeight },
    scenario,
    routePath: overviewRoute + query,
    interaction,
  })),
  ...["category", "budget", "history"].flatMap((report) =>
    [1920, 1440, 1280, 1024, 768, 390, 360].map((width) => ({
      name: `${report}-typography-${width}`,
      screenshot: `${report}-typography-${width}.png`,
      viewport: { width, height: defaultViewportHeight },
      scenario: "populated",
      routePath: report === "history" ? "/reports/history?year=2026" : `/reports/${report}?interval=2026-04`,
      interaction: report === "history" ? "cash-flow-select" : width === 390 ? "change-report-month" : undefined,
    }))),
  ...["hub", "category", "budget", "history"].map((report) => ({
    name: `${report}-russian-360`,
    screenshot: `${report}-russian-360.png`,
    viewport: { width: 360, height: defaultViewportHeight },
    scenario: "russian",
    language: "ru",
    routePath: report === "hub" ? "/reports" : report === "history" ? "/reports/history?year=2026" : `/reports/${report}?interval=2026-04`,
    interaction: report === "history" ? "cash-flow-select" : undefined,
  })),
  ...[
    [320, undefined],
    [430, "cash-flow-touch"],
    [768, undefined],
    [1280, "cash-flow-hover"],
  ].map(([width, interaction]) => ({
    name: `history-chart-${width}`,
    screenshot: `history-chart-${width}.png`,
    viewport: { width, height: interaction === "cash-flow-touch" ? 700 : defaultViewportHeight },
    scenario: "populated",
    routePath: "/reports/history?year=2026",
    ...(interaction === "cash-flow-touch" ? { fixedNow: yearEnd, chartMonths: 12 } : {}),
    interaction,
  })),
  ...[
    ["history-skewed", 320],
    ["history-sub-cent", 390],
  ].map(([scenario, width]) => ({
    name: `${scenario}-${width}`,
    screenshot: `${scenario}-${width}.png`,
    viewport: { width, height: defaultViewportHeight },
    scenario,
    routePath: "/reports/history?year=2026",
    interaction: "cash-flow-select",
  })),
  ...[
    [2025, 12, undefined],
    [2027, 0, "cash-flow-select"],
  ].map(([year, chartMonths, interaction]) => ({
    name: `history-year-${year}-1440`,
    screenshot: `history-year-${year}-1440.png`,
    viewport: { width: 1440, height: defaultViewportHeight },
    scenario: "populated",
    routePath: `/reports/history?year=${year}`,
    chartMonths,
    interaction,
  })),
  {
    name: "history-upcoming-month-390",
    screenshot: "history-upcoming-month-390.png",
    viewport: { width: 390, height: defaultViewportHeight },
    scenario: "populated",
    routePath: "/reports/history?year=2026",
    interaction: "cash-flow-select",
    monthIndex: 4,
  },
  ...[
    ["hub", "/reports"],
    ["category", "/reports/category?interval=2026-04"],
    ["budget", "/reports/budget?interval=2026-04"],
    ["history", "/reports/history?year=2026"],
  ].flatMap(([report, routePath]) => [
    {
      name: `linked-${report}-1440`,
      screenshot: `linked-${report}-1440.png`,
      viewport: { width: 1440, height: 1000 },
      scenario: "linked",
      routePath,
      interaction: "select-linked-account",
    },
    {
      name: `linked-${report}-390`,
      screenshot: `linked-${report}-390.png`,
      viewport: { width: 390, height: defaultViewportHeight },
      scenario: "linked",
      routePath,
      interaction: "select-linked-account",
    },
  ]),
  {
    name: "hub-populated-1440",
    screenshot: "hub-populated-1440.png",
    viewport: { width: 1440, height: 1000 },
    scenario: "populated",
    routePath: "/reports",
  },
  {
    name: "hub-populated-1024",
    screenshot: "hub-populated-1024.png",
    viewport: { width: 1024, height: defaultViewportHeight },
    scenario: "populated",
    routePath: "/reports",
  },
  {
    name: "hub-populated-390",
    screenshot: "hub-populated-390.png",
    viewport: { width: 390, height: defaultViewportHeight },
    scenario: "populated",
    routePath: "/reports",
  },
  {
    name: "hub-populated-360",
    screenshot: "hub-populated-360.png",
    viewport: { width: 360, height: defaultViewportHeight },
    scenario: "populated",
    routePath: "/reports",
  },
  {
    name: "hub-configure-1440",
    screenshot: "hub-configure-1440.png",
    viewport: { width: 1440, height: 1000 },
    scenario: "populated",
    routePath: "/reports",
    interaction: "open-monthly-pdf-configuration",
  },
  {
    name: "hub-configure-390",
    screenshot: "hub-configure-390.png",
    viewport: { width: 390, height: defaultViewportHeight },
    scenario: "populated",
    routePath: "/reports",
    interaction: "open-monthly-pdf-configuration",
  },
  {
    name: "hub-configure-single-account-export-1440",
    screenshot: "hub-configure-single-account-export-1440.png",
    viewport: { width: 1440, height: 1000 },
    scenario: "populated",
    routePath: "/reports",
    interaction: "export-single-configured-account",
  },
  {
    name: "category-report-1440",
    screenshot: "category-report-1440.png",
    viewport: { width: 1440, height: 1000 },
    scenario: "populated",
    routePath: "/reports/category?interval=2026-04",
  },
  ...[360, 390, 768, 1280, 1920].map((width) => ({
    name: `category-distribution-${width}`,
    screenshot: `category-distribution-${width}.png`,
    viewport: { width, height: defaultViewportHeight },
    scenario: "category-distribution",
    routePath: "/reports/category?interval=2026-04",
    interaction: "expand-category",
  })),
  {
    name: "category-empty-390",
    screenshot: "category-empty-390.png",
    viewport: { width: 390, height: defaultViewportHeight },
    scenario: "empty",
    routePath: "/reports/category?interval=2026-04",
  },
  {
    name: "budget-report-390",
    screenshot: "budget-report-390.png",
    viewport: { width: 390, height: defaultViewportHeight },
    scenario: "populated",
    routePath: "/reports/budget?interval=2026-04",
  },
  {
    name: "budget-error-390",
    screenshot: "budget-error-390.png",
    viewport: { width: 390, height: defaultViewportHeight },
    scenario: "budget-error",
    routePath: "/reports/budget?interval=2026-04",
  },
  {
    name: "history-report-1440",
    screenshot: "history-report-1440.png",
    viewport: { width: 1440, height: 1000 },
    scenario: "populated",
    routePath: "/reports/history?year=2026",
  },
  ...[1440, 360].flatMap((width) => [
    { name: `overview-transfer-accounting-${width}`, screenshot: `overview-transfer-accounting-${width}.png`,
      scenario: width === 360 ? "transfer-accounting-russian" : "transfer-accounting",
      language: width === 360 ? "ru" : "en", viewport: { width, height: 1000 }, routePath: overviewRoute, interaction: "compare-overview-periods" },
    { name: `category-transfer-accounting-${width}`, screenshot: `category-transfer-accounting-${width}.png`,
      scenario: width === 360 ? "transfer-accounting-russian" : "transfer-accounting",
      language: width === 360 ? "ru" : "en", viewport: { width, height: 1000 }, routePath: "/reports/category?interval=2026-04" },
  ]),
];

function createApiHandler(fixture, requestLog, unhandledApiRequests, scenarioRef) {
  return createApiFixtureHandler({
    requestLog,
    unhandledApiRequests,
    scenarioRef,
    handleRequest: async ({ url, method, scenario }) => {
      if (url.pathname === "/api/auth/refresh" && method === "POST") {
        return jsonResponse({ accessToken: "visual-qa-token", expiresIn: 3600 });
      }
      if (url.pathname === "/api/auth/me" && method === "GET") {
        return jsonResponse({ ...authUser, languageCode: ["russian", "transfer-accounting-russian"].includes(scenario) ? "ru" : "en",
          internalTransferAccountingMode: includesTransfers(scenario) ? 1 : 0 });
      }
      if (url.pathname === "/api/auth/link-state" && method === "GET") {
        return jsonResponse(scenario === "linked" ? {
          state: "master",
          masterAccount: null,
          linkedAccounts: [{
            id: 2,
            username: "Linked QA",
            email: "linked@example.test",
            baseCurrency: "PLN",
          }],
        } : {
          state: "unlinked",
          masterAccount: null,
          linkedAccounts: [],
        });
      }
      if (url.pathname === "/api/currencies" && method === "GET") {
        return jsonResponse(fixture.reportsVisualFixtureCurrencies);
      }
      if (url.pathname === "/api/accounts" && method === "GET") {
        return jsonResponse({ data: fixture.reportsVisualFixtureAccounts });
      }
      if (url.pathname.startsWith("/api/exchange/rates/") && method === "GET") {
        return jsonResponse({ data: scenario === "overview-missing-rates" ? [] : fixture.reportsVisualFixtureRates });
      }
      if (url.pathname === "/api/categories" && method === "GET") {
        const categories = scenario === "overview-dense" ? fixture.reportsVisualFixtureDenseOverviewCategories
          : scenario === "overview-reference-only" ? fixture.reportsVisualFixtureReferenceOnlyCategories : fixture.reportsVisualFixtureCategories;
        const isScopedOverview = scenario === "linked" && scenarioRef.overview && url.searchParams.get("linkedUserId") === "2";
        return jsonResponse({ data: isScopedOverview
          ? categories.map((category) => ({
            ...category, id: category.id + 1000, parentId: category.parentId == null ? null : category.parentId + 1000,
          }))
          : categories });
      }
      if (url.pathname === "/api/transactions/summary" && method === "GET" && scenarioRef.overview) {
        const startDate = url.searchParams.get("startDate");
        const endDate = url.searchParams.get("endDate");
        const referenceStart = url.searchParams.get("referenceStartDate");
        const referenceEnd = url.searchParams.get("referenceEndDate");
        if (scenario === "overview-elapsed" && referenceEnd === "2026-03-20T23:59:59") await wait(400);
        const linked = url.searchParams.get("linkedUserId") === "2";
        const included = includesTransfers(scenario);
        const ordinary = scenario === "overview-dense" ? fixture.reportsVisualFixtureDenseOverviewTransactions
          : scenario === "overview-reference-only" ? fixture.reportsVisualFixtureReferenceOnlyTransactions
          : linked
          ? fixture.reportsVisualFixtureLinkedOverviewTransactions : fixture.reportsVisualFixtureOverviewTransactions;
        const transfer = { categoryId: 409, accountCurrency: "USD" };
        const transactions = included ? [...ordinary,
          { ...transfer, created: "2026-04-22T12:00:00", amount: -1500 },
          { ...transfer, created: "2026-03-20T12:00:00", amount: 250 },
          { ...transfer, created: "2026-03-21T12:00:00", amount: -250 },
        ] : ordinary.filter((row) => row.categoryId !== 409);
        if (startDate === "2026-04-15T00:00:00") await wait(500);
        const scope = (start, end) => ({
          categoryCashFlowBuckets: categoryCashFlowBuckets(transactions.filter(({ created }) => created >= start && created <= end)),
        });
        return jsonResponse({
          baseCurrency: linked ? "PLN" : "USD",
          internalTransferAccountingMode: included ? 1 : 0,
          currentScope: scope(startDate, endDate),
          previousScope: referenceStart && referenceEnd ? scope(referenceStart, referenceEnd) : null,
        });
      }
      if (url.pathname === "/api/transactions" && method === "GET") {
        return jsonResponse({ data: [], metadata: { totalItems: 0 } });
      }
      if (url.pathname === "/api/transactions/summary" && method === "GET") {
        const typeCounts = { all: 0, income: 0, expense: 0, transfer: 0, internalTransfer: 0, correction: 0 };
        return jsonResponse({
          totalCount: 0, typeCounts, viewTypeCounts: typeCounts, currencySummaries: [], baseCurrency: "USD",
          currentScope: { totalCount: 0, typeCounts, cashFlowBuckets: [], internalTransferBuckets: [] },
          previousScope: null,
        });
      }
      if (url.pathname === "/api/reports/category" && method === "GET") {
        const report = fixture.reportsVisualFixtureCategoryReport;
        const stretch = scenario === "category-distribution";
        return jsonResponse({
          ...report,
          data: scenario === "empty" ? [] : report.data.map((row) => stretch && row.id === 402 ? {
            ...row,
            name: "Groceries, household essentials and recurring family purchases",
            value: -123456789012.125,
          } : row),
          metadata: {
            ...report.metadata,
            currency: scenario === "linked" ? "PLN" : stretch ? "KWD" : report.metadata.currency,
            ...(includesTransfers(scenario) ? {
              internalTransferAccountingMode: 1, internalTransferCategoryId: 409,
              internalTransfers: { amountReceived: 1000, amountSent: 1500, netChange: -500, transactionCount: 2 },
            } : {}),
            ...(scenario === "empty" ? {
              internalTransfers: { amountReceived: 0, amountSent: 0, netChange: 0, transactionCount: 0 },
            } : {}),
          },
        });
      }
      if (url.pathname === "/api/reports/budget/comparison" && method === "GET") {
        if (scenario === "budget-error") {
          return problemResponse("Budget report fixture failure", "Controlled Reports budget failure.", 500);
        }
        return jsonResponse(scenario === "linked" ? {
          ...fixture.reportsVisualFixtureBudgetReport,
          metadata: { ...fixture.reportsVisualFixtureBudgetReport.metadata, currency: "PLN" },
        } : fixture.reportsVisualFixtureBudgetReport);
      }
      if (url.pathname.startsWith("/api/reports/history/") && method === "GET") {
        const report = fixture.reportsVisualFixtureHistoryReport;
        if (url.pathname.endsWith("/2027")) {
          return jsonResponse({
            data: report.data.map((month) => ({ ...month, income: 0, expense: 0, savings: 0 })),
          });
        }
        if (scenario === "history-skewed" || scenario === "history-sub-cent") {
          const amounts = scenario === "history-skewed" ? [
            { income: 1000, expense: 0, savings: 1000 },
            { income: 50, expense: -55, savings: -5 },
            { income: 7.216494845360825, expense: 0, savings: 7.216494845360825 },
            { income: 100.4, expense: -22.5, savings: 77.9 },
          ] : [
            { income: 0.003, expense: -0.004, savings: -0.001 },
          ];
          return jsonResponse({
            data: report.data.map((month, index) => ({
              ...month,
              ...(amounts[index] ?? { income: 0, expense: 0, savings: 0 }),
            })),
          });
        }
        return jsonResponse(report);
      }
      if (url.pathname === "/api/reports/monthly-pdf" && method === "GET") {
        return jsonResponse({ generated: true });
      }
      return null;
    },
  });
}

const cashFlowDetailClearsBottomNav = `(() => {
  const detail = document.querySelector('.cash-flow-chart__detail')?.getBoundingClientRect();
  const bottomNav = document.querySelector('.r-bottom-nav')?.getBoundingClientRect();
  return detail?.top >= 0 && detail.bottom <= bottomNav?.top;
})()`;

function selectedMonthIndex(state) {
  return state.monthIndex ?? (state.scenario === "history-sub-cent" ? 0 : state.scenario === "history-skewed" ? 2 : 3);
}

const overviewHeaderGeometry = `(() => {
  const selectors = ['.inex-page-head__frame', '.inex-page-head__title', '.report-header-back', '.overview-period__preset',
    '.overview-period__range', '.overview-period__compare', '.overview-period__info'];
  return selectors.map((selector) => {
    const { left, top, width, height } = document.querySelector(selector).getBoundingClientRect();
    return [left, top, width, height];
  });
})()`;

const overviewChartSelector = '.overview-distributions .recharts-wrapper, [data-qa="visual-income-stack"]';
const overviewPrimaryGeometry = `(() => {
  const selectors = ['.report-summary', '.report-summary__metrics > div', '.report-summary dt',
    '.report-summary dd:not(.report-summary__detail)', '.overview-distributions > section',
    ${JSON.stringify(overviewChartSelector)}, '.visual-dashboard-donut__center',
    '.overview-distributions .visual-dashboard-legend__name', '.overview-distributions .visual-dashboard-legend__percentage',
    '.overview-distributions .visual-dashboard-legend__amount', '.overview-distributions .visual-dashboard-legend__members button'];
  const rect = ({ left, top, width, height }) => [left, top, width, height];
  return Object.fromEntries(selectors.map((selector) => [selector, [...document.querySelectorAll(selector)].map((element) => {
    if (!element.matches('dt, dd, .visual-dashboard-legend__name, .visual-dashboard-legend__percentage, .visual-dashboard-legend__amount')) {
      return rect(element.getBoundingClientRect());
    }
    const text = document.createRange();
    text.selectNodeContents(element);
    return rect(text.getBoundingClientRect());
  })]));
})()`;

const visibleComparisonTooltip = `[...document.querySelectorAll(".overview-comparison-tooltip [role='tooltip']")]
  .find((tooltip) => tooltip.getClientRects().length > 0)`;

async function triggerComparisonTooltip(client, state, expectedOpen = true) {
  const point = await evaluate(client, `(() => {
    const { x, y, width, height } = document.querySelector('.overview-period__info').getBoundingClientRect();
    return { x: Math.round(x + width / 2), y: Math.round(y + height / 2) };
  })()`);
  if (state.viewport.width <= 768) {
    await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else {
    await client.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
  }
  await waitFor(client, `Boolean(${visibleComparisonTooltip}) === ${expectedOpen}`);
}

async function checkComparisonKeyboard(client) {
  const press = async (key, windowsVirtualKeyCode) => {
    await client.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key, code: key, windowsVirtualKeyCode });
    await client.send("Input.dispatchKeyEvent", { type: "keyUp", key, code: key, windowsVirtualKeyCode });
  };
  await evaluate(client, "document.querySelector('.overview-period__compare input').focus()");
  await press("Tab", 9);
  await waitFor(client, `document.activeElement.matches('.overview-period__info') &&
    (${visibleComparisonTooltip})?.textContent ===
    'Turn on comparison to see changes from the previous period.'`);
  await press("Escape", 27);
  await waitFor(client, `!(${visibleComparisonTooltip}) &&
    document.activeElement.matches('.overview-period__info') &&
    !document.querySelector('.overview-period__compare input').checked`);
}

async function applyInteraction(client, state) {
  if (state.interaction === "compare-overview-periods") {
    await evaluate(client, "document.fonts.ready.then(() => true)", true);
    if (await evaluate(client, "Boolean(document.querySelector('.visual-dashboard-donut'))")) {
      await waitFor(client, "Boolean(document.querySelector('.overview-distributions .recharts-sector'))");
    }
    if (state.scenario === "overview-dense") {
      await evaluate(client, `document.querySelector('.visual-dashboard-expenses [data-category-key="other"]').click()`);
      await waitFor(client, "Boolean(document.querySelector('.visual-dashboard-legend__members button'))");
    }
    if (state.name === "overview-comparison-1440") {
      await checkComparisonKeyboard(client);
    }
    const elapsed = state.name === "overview-comparison-elapsed-390";
    const failures = new Set();
    state.overviewToggleFailures = failures;
    const original = JSON.stringify(await evaluate(client, overviewHeaderGeometry));
    const originalPrimary = await evaluate(client, overviewPrimaryGeometry);
    await evaluate(client, `void (window.overviewCharts = [...document.querySelectorAll(${JSON.stringify(overviewChartSelector)})])`);
    const assertPrimaryGeometry = async () => {
      const current = await evaluate(client, overviewPrimaryGeometry);
      for (const [selector, before] of Object.entries(originalPrimary)) {
        const after = current[selector];
        const changed = before.findIndex((rect, index) => JSON.stringify(rect) !== JSON.stringify(after[index]));
        if (changed >= 0) {
          failures.add(`comparison moved ${selector} (${JSON.stringify(before[changed])} → ${JSON.stringify(after[changed])})`);
        } else if (after.length !== before.length) {
          failures.add(`comparison changed the number of ${selector} elements`);
        }
      }
    };
    const comparisonReady = `document.querySelector('.overview-comparison-status').textContent === ${JSON.stringify(
      state.language === "ru" ? "Сравнение периодов обновлено" : "Period comparison updated",
    )}`;
    const toggle = async (enabled) => {
      await evaluate(client, "document.querySelector('.overview-period__compare input').click()");
      if (enabled && elapsed) {
        await waitFor(client, "document.querySelector('.financial-overview').getAttribute('aria-busy') === 'true'");
        await assertPrimaryGeometry();
      }
      await waitFor(client, enabled ? comparisonReady
        : "!document.querySelector('.overview-period__compare input').checked && Boolean(document.querySelector('.report-summary'))");
      const current = JSON.stringify(await evaluate(client, overviewHeaderGeometry));
      if (current !== original) failures.add("header geometry changed when toggling comparison");
      if (!await evaluate(client, "window.overviewCharts.every((chart) => chart.isConnected)")) {
        failures.add("toggling comparison remounted a chart");
      }
      // The elapsed preset can legitimately change primary amounts and category membership.
      if (!elapsed) await assertPrimaryGeometry();
    };
    await toggle(true);
    if (!elapsed) {
      await toggle(false);
      await toggle(true);
    }
    if (state.scenario === "overview-reference-only") {
      const disclosures = "document.querySelectorAll('.overview-category-disclosure')";
      const closed = await evaluate(client, `[...${disclosures}].map((detail) => !detail.open && detail.querySelector('summary').textContent.endsWith('(1)'))`);
      if (closed.length !== 2 || closed.some((value) => !value)) throw new Error("Expected two collapsed disclosures with one category each");
      await evaluate(client, `${disclosures}[0].querySelector('summary').click()`);
      await assertPrimaryGeometry();
    }
    const beforeOverlay = await evaluate(client, overviewPrimaryGeometry);
    await triggerComparisonTooltip(client, state);
    if (state.name === "overview-comparison-360") {
      await triggerComparisonTooltip(client, state, false);
      await triggerComparisonTooltip(client, state);
    }
    if (JSON.stringify(await evaluate(client, overviewHeaderGeometry)) !== original
        || JSON.stringify(await evaluate(client, overviewPrimaryGeometry)) !== JSON.stringify(beforeOverlay)) {
      failures.add("opening the comparison tooltip moved the report");
    }
    if (!await evaluate(client, "document.querySelector('.overview-period__compare input').checked")) {
      failures.add("opening the comparison tooltip changed the comparison checkbox");
    }
    return;
  }
  if (state.interaction === "open-overview") {
    await evaluate(client, "[...document.querySelectorAll('.reports-hub-card')].find((card) => card.querySelector('h3').textContent === 'Financial Overview').click()");
    await waitFor(client, "location.pathname === '/reports/overview'");
    await waitForOverviewReady(client);
    return;
  }
  if (state.interaction === "open-overview-calendar") {
    await evaluate(client, "document.querySelector('.overview-period__range input').click()");
    await waitFor(client, "Boolean(document.querySelector('.overview-period-popup:not(.ant-picker-dropdown-hidden)'))");
    return;
  }
  if (state.interaction === "select-overview-preset") {
    await selectOverviewPreset(client, "Previous month");
    await waitFor(client, "location.search === '?period=previousMonth'");
    await waitForOverviewReady(client);
    return;
  }
  if (state.interaction === "custom-overview-period") {
    await selectOverviewPreset(client, "Custom range");
    await waitFor(client, "Boolean(document.querySelector('.overview-period-popup .ant-picker-cell[title=\"2026-04-15\"]'))");
    await waitFor(client, "document.activeElement === document.querySelector('.overview-period__range input')");
    await clickOverviewDate(client, "2026-04-15");
    try {
      await waitFor(client, "document.activeElement === document.querySelectorAll('.overview-period__range input')[1]", 2000);
    } catch {
      const selection = await evaluate(client, `({
        path: location.search,
        element: document.activeElement?.outerHTML.slice(0, 500),
        values: [...document.querySelectorAll(".overview-period__range input")].map((input) => input.value),
      })`);
      throw new Error("Selecting the start date did not focus the end date: " + JSON.stringify(selection));
    }
    await clickOverviewDate(client, "2026-04-20");
    await waitFor(client, "location.search === '?start=2026-04-15&end=2026-04-20'");
    await waitFor(client, "Boolean(document.querySelector('.overview-loading')) && !document.querySelector('.report-summary')");
    await waitForOverviewReady(client);
    await evaluate(client, "document.querySelector('[data-category-key=\"401\"]').click()");
    await waitFor(client, "document.querySelector('[data-qa=\"visual-expense-context\"]')?.textContent === 'Living'");
    const share = await evaluate(client, "document.querySelector('[data-category-key=\"402\"] .visual-dashboard-legend__percentage').textContent");
    if (share !== "25.1%") throw new Error("Expense drilldown did not retain the period expense denominator");
    await evaluate(client, "[...document.querySelectorAll('.visual-dashboard-category-controls button')].find((button) => button.textContent === 'Subcategories').click()");
    await waitFor(client, "document.querySelector('[data-category-key=\"402\"] .visual-dashboard-legend__name')?.textContent === 'Living / Groceries' && !document.querySelector('[data-qa=\"visual-expense-context\"]')");
    return;
  }
  if (state.interaction === "expand-category") {
    await evaluate(client, "document.querySelector('.category-report__toggle[aria-label=\"Expand Living\"]').click()");
    await waitFor(client, "document.querySelector('.category-report__toggle[aria-expanded=true]') && document.querySelectorAll('.category-report .ant-table-row-level-1').length === 3");
    return;
  }

  if (state.interaction === "change-report-month") {
    await evaluate(client, "document.querySelector('.report-period-picker input').click()");
    await waitFor(client, "Boolean(document.querySelector('.ant-picker-cell[title=\"2026-03\"]'))");
    await evaluate(client, "document.querySelector('.ant-picker-cell[title=\"2026-03\"] .ant-picker-cell-inner').click()");
    await waitFor(client, "location.search === '?interval=2026-03' && document.querySelector('.report-period-picker input').value === '2026-03'");
    await waitForReportsReady(client, state);
    return;
  }

  if (state.interaction === "cash-flow-select") {
    const monthIndex = selectedMonthIndex(state);
    const monthButton = `document.querySelectorAll('.cash-flow-chart__months button')[${monthIndex}]`;
    await evaluate(client, `(() => { const month = ${monthButton}; month.focus(); month.click(); })()`);
    const assertDetails = monthIndex >= chartMonthCount(state)
      ? `document.activeElement === ${monthButton} && Boolean(document.querySelector('.cash-flow-chart__pending'))
        && !document.querySelector('.cash-flow-chart__detail a')`
      : "document.activeElement === document.querySelector('.cash-flow-chart__detail a')";
    await waitFor(client, `${monthButton}.getAttribute('aria-pressed') === 'true' &&
      Boolean(document.querySelector('.cash-flow-chart__highlight')) && ${assertDetails}`);
    if (state.viewport.width <= 768) await waitFor(client, cashFlowDetailClearsBottomNav);
    return;
  }

  if (state.interaction === "cash-flow-hover") {
    const point = await evaluate(client, `(() => {
      const mark = document.querySelectorAll('.cash-flow-chart__plot .recharts-bar-rectangle path')[3];
      const bounds = mark.getBoundingClientRect();
      return { x: Math.round(bounds.x + bounds.width / 2), y: Math.round(bounds.y + bounds.height / 2) };
    })()`);
    await client.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
    await waitFor(client, "document.querySelector('.cash-flow-chart__detail')?.textContent.includes('1,094.75')");
    await client.send("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", clickCount: 1 });
    await client.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...point, button: "left", clickCount: 1 });
    await waitFor(client, "location.pathname.endsWith('/transactions') && decodeURIComponent(location.search).includes('analyticalFlow:cashflow')");
    await evaluate(client, "history.back()");
    await waitFor(client, `document.querySelectorAll('.cash-flow-chart__values text').length === ${3 * chartMonthCount(state)}`);
    return;
  }

  if (state.interaction === "cash-flow-touch") {
    await client.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
    await evaluate(client, "document.querySelector('.cash-flow-chart__scroll').scrollIntoView({ block: 'center' })");
    const point = await evaluate(client, `(() => {
      const viewport = document.querySelector('.cash-flow-chart__scroll').getBoundingClientRect();
      return { x: Math.round(viewport.right - 35), y: Math.round(viewport.top + 110) };
    })()`);
    await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
    for (const distance of [35, 90, 155, 230]) {
      await client.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ ...point, x: point.x - distance }] });
      await wait(35);
    }
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await waitFor(client, "document.querySelector('.cash-flow-chart__scroll').scrollLeft > 80");
    if (await evaluate(client, "Boolean(document.querySelector('.cash-flow-chart__detail'))")) {
      throw new Error("A chart swipe opened month details");
    }

    await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await waitFor(client, "Boolean(document.querySelector('.cash-flow-chart__detail a[href*=\"/transactions?\"]'))");
    await waitFor(client, cashFlowDetailClearsBottomNav);

    await evaluate(client, "document.querySelectorAll('.cash-flow-chart__legend button')[1].click()");
    await waitFor(client, `document.querySelectorAll('.cash-flow-chart__values text').length === ${2 * chartMonthCount(state)}`);
    await evaluate(client, "document.querySelectorAll('.cash-flow-chart__legend button')[1].click()");
    await waitFor(client, `document.querySelectorAll('.cash-flow-chart__values text').length === ${3 * chartMonthCount(state)}`);
    return;
  }

  if (state.interaction === "select-linked-account") {
    await waitFor(client, "Boolean(document.querySelector('[aria-label=\"Financial workspace\"]'))");
    await evaluate(client, `(() => {
      const selector = document.querySelector('[aria-label="Financial workspace"]');
      if (!selector) return false;
      const trigger = selector.closest('.ant-select')?.querySelector('.ant-select-selector') ?? selector;
      trigger.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
      return true;
    })()`);
    await waitFor(client, "Boolean(document.querySelector('.ant-select-item-option'))");
    await evaluate(client, `(() => {
      const option = Array.from(document.querySelectorAll('.ant-select-item-option'))
        .find((item) => item.textContent.includes('Linked QA'));
      if (!option) return false;
      option.click();
      return true;
    })()`);
    await waitFor(client, "document.body.innerText.includes(\"Linked QA's financial workspace\") && document.body.innerText.includes('read-only mode')");
    if (isOverview(state)) await waitForOverviewReady(client);
    return;
  }

  if (state.interaction !== "open-monthly-pdf-configuration" && state.interaction !== "export-single-configured-account") {
    return;
  }

  await evaluate(client, `(() => {
    const button = Array.from(document.querySelectorAll("button")).find((candidate) => candidate.textContent?.includes("Configure"));
    if (!button) throw new Error("Configure button was not found");
    button.click();
  })()`);
  await waitFor(client, "document.body.innerText.includes('Configure monthly PDF') && document.body.innerText.includes('Daily USD') && document.body.innerText.includes('Savings PLN')");

  if (state.interaction !== "export-single-configured-account") {
    return;
  }

  await evaluate(client, `(() => {
    const savingsSelection = Array.from(document.querySelectorAll(".ant-select-selection-item")).find((item) => item.textContent?.includes("Savings PLN"));
    const removeButton = savingsSelection?.querySelector(".ant-select-selection-item-remove");
    if (!removeButton) throw new Error("Savings PLN selection remove control was not found");
    removeButton.click();
  })()`);
  await waitFor(client, "document.querySelectorAll('.ant-select-selection-item').length === 1");
  await evaluate(client, `(() => {
    const button = Array.from(document.querySelectorAll("button")).find((candidate) => candidate.textContent?.trim() === "Download PDF");
    if (!button) throw new Error("Configured PDF download button was not found");
    button.click();
  })()`);
  await wait(250);
}

async function selectOverviewPreset(client, label) {
  await evaluate(client, `document.querySelector('.overview-period__preset .ant-select-selector')
    .dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))`);
  await waitFor(client, "Boolean(document.querySelector('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option'))");
  await evaluate(client, `[...document.querySelectorAll('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option')]
    .find((option) => option.textContent.trim() === ${JSON.stringify(label)}).click()`);
}

async function clickOverviewDate(client, date) {
  const getDatePoint = `(() => {
    const cell = [...document.querySelectorAll('.overview-period-popup:not(.ant-picker-dropdown-hidden) .ant-picker-cell-in-view')]
      .find((candidate) => candidate.title === ${JSON.stringify(date)});
    if (!cell) return null;
    const rect = cell.getBoundingClientRect();
    const x = rect.x + rect.width / 2;
    const y = rect.y + rect.height / 2;
    return document.elementFromPoint(x, y)?.closest(".ant-picker-cell") === cell ? { x, y } : null;
  })()`;
  await waitFor(client, `Boolean(${getDatePoint})`);
  const point = await evaluate(client, getDatePoint);
  await client.send("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", clickCount: 1 });
  await client.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...point, button: "left", clickCount: 1 });
}

async function waitForOverviewReady(client) {
  await waitFor(client, "Boolean(document.querySelector('.financial-overview .report-summary'))");
}

async function waitForReportsReady(client, state) {
  if (state.routePath.startsWith(overviewRoute)) {
    await waitForOverviewReady(client);
    return;
  }
  if (state.routePath.startsWith("/reports/history")) {
    await waitFor(client, `(() => {
      const plot = document.querySelector('.cash-flow-chart__plot');
      const surface = plot?.querySelector('svg');
      return surface && Math.abs(surface.getBoundingClientRect().width - plot.getBoundingClientRect().width) <= 1 &&
        Math.abs(surface.getBoundingClientRect().height - plot.getBoundingClientRect().height) <= 1 &&
        document.querySelectorAll('.cash-flow-chart__months button').length === 12 &&
        document.querySelectorAll('.cash-flow-chart__values text').length === ${3 * chartMonthCount(state)};
    })()`);
    return;
  }
  if (state.language === "ru") {
    await waitFor(client, state.routePath === "/reports"
      ? "document.querySelectorAll('.reports-hub-card').length === 4"
      : "Boolean(document.querySelector('.report-accessible-summary'))");
    return;
  }
  await waitFor(client, "document.body.innerText.includes('Reports') || document.body.innerText.includes('Category Report') || document.body.innerText.includes('Budget Control') || document.body.innerText.includes('Cash Flow')");

  if (state.routePath === "/reports") {
    await waitFor(client, "document.body.innerText.includes('Category Report') && document.body.innerText.includes('Budget Control') && document.body.innerText.includes('Cash Flow')");
    return;
  }
  if (state.scenario === "budget-error") {
    await waitFor(client, "document.body.innerText.includes('reports.budgetReportError')");
    return;
  }
  if (state.name.startsWith("category-empty")) {
    await waitFor(client, "Boolean(document.querySelector('.category-report__empty') && document.querySelector('.category-report__transfers'))");
    return;
  }
  if (state.routePath.startsWith("/reports/category")) {
    await waitFor(client, "document.body.innerText.includes('Living') && document.querySelectorAll('.category-report__section-toggle').length === 2");
    return;
  }
  if (state.routePath.startsWith("/reports/budget")) {
    await waitFor(client, "document.body.innerText.includes('Groceries') && document.body.innerText.includes('Budget report data summary')");
    return;
  }
}

async function collectMetrics(client, state, apiRequestCount) {
  const overview = isOverview(state) ? await evaluate(client, `(() => {
    const withinViewport = (element) => {
      const rect = element.getBoundingClientRect();
      return rect.left >= -1 && rect.right <= innerWidth + 1 && rect.top >= -1 && rect.bottom <= innerHeight + 1;
    };
    const controls = [...document.querySelectorAll('.overview-period__preset, .overview-period__range, .overview-period__comparison')];
    const popup = document.querySelector('.overview-period-popup:not(.ant-picker-dropdown-hidden) .ant-picker-panel-container');
    const cards = [...document.querySelectorAll('.overview-distributions > section')];
    const legend = [...document.querySelectorAll('.overview-distributions .visual-dashboard-legend > li > button')];
    const centerLabels = [...document.querySelectorAll('.overview-distributions .visual-dashboard-donut__center > span:first-child')];
    const comparisonDates = ${visibleComparisonTooltip};
    const title = document.querySelector('.inex-page-head__title').getBoundingClientRect();
    const nav = document.querySelector('.report-header-back');
    const controlRects = controls.map((control) => control.getBoundingClientRect());
    const navRect = nav.getBoundingClientRect();
    const frame = nav.closest('.inex-page-head__frame').getBoundingClientRect();
    const [preset, range, compare] = controlRects;
    const sameRow = (a, b) => Math.abs(a.top + a.height / 2 - b.top - b.height / 2) <= 1;
    const onRight = (a, b) => a.right <= b.left + 1 && sameRow(a, b);
    const titleAligned = Math.abs(title.left - frame.left) <= 1;
    const navigationAligned = Math.abs(navRect.right - frame.right) <= 1;
    const titleFits = innerWidth > 1200
      ? title.right < preset.left && title.top < preset.bottom && title.bottom > preset.top
      : title.bottom <= preset.top;
    const periodFits = frame.width > 700 ? onRight(preset, range) && onRight(range, compare)
      : preset.bottom < range.top && range.bottom < compare.top;
    const navigationFits = onRight(compare, navRect);
    const expenseDonut = cards[0]?.querySelector('.visual-dashboard-donut')?.getBoundingClientRect();
    const expenseLegend = cards[0]?.querySelector('.visual-dashboard-legend')?.getBoundingClientRect();
    const stack = [...document.querySelectorAll('[data-qa="visual-income-stack"] > button')];
    const incomeSwatches = [...document.querySelectorAll('.overview-distributions .visual-dashboard-income .visual-dashboard-swatch')];
    return {
      hasOverviewTitle: /Financial Overview|Финансовый обзор/.test(document.querySelector("h1")?.textContent ?? ""),
      controlsFit: controls.length === 3 && controls.every(withinViewport) && withinViewport(nav)
        && [...document.querySelectorAll('.overview-period__range input, .overview-period__preset .ant-select-selection-item')]
          .every((control) => control.scrollWidth <= control.clientWidth + 2),
      headerRowsFit: titleAligned && navigationAligned && titleFits && periodFits && navigationFits,
      popupFit: popup ? withinViewport(popup) : null,
      query: location.search,
      dates: [...document.querySelectorAll('.overview-period__range input')].map((input) => input.value),
      summary: [...document.querySelectorAll('.financial-overview .report-summary dd:not(.report-summary__detail)')].map((value) => value.textContent.replace(/\\s+/g, ' ').trim()),
      comparisonDates: comparisonDates?.textContent ?? "",
      comparisonDatesFit: comparisonDates && withinViewport(comparisonDates)
        && comparisonDates.scrollWidth <= comparisonDates.clientWidth + 1
        && !comparisonDates.closest('.inex-page-head'),
      comparisonDeltas: [...document.querySelectorAll('.financial-overview .report-summary__detail:not(:empty)')].map((value) => ({
        text: value.textContent.replace(/\\s+/g, ' ').trim(),
        tone: value.querySelector('[data-tone]')?.dataset.tone,
        fits: value.scrollWidth <= value.clientWidth + 1,
      })),
      categoryChangeCount: legend.filter((row) => row.querySelector('.visual-dashboard-legend__change')?.textContent).length,
      disclosures: [...document.querySelectorAll('.overview-category-disclosure')].map((detail) => ({
        open: detail.open,
        rows: [...detail.querySelectorAll('li')].map((row) => row.textContent.replace(/\\s+/g, ' ').trim()),
        fits: detail.scrollWidth <= detail.clientWidth + 1,
      })),
      cards: cards.map((card) => ({
        top: card.getBoundingClientRect().top,
        left: card.getBoundingClientRect().left,
        right: card.getBoundingClientRect().right,
        width: card.getBoundingClientRect().width,
        height: card.getBoundingClientRect().height,
      })),
      expenseDonut: !!cards[0]?.querySelector('.recharts-sector'),
      incomeDonut: !!cards[1]?.querySelector('.recharts-sector'),
      incomeStackCount: stack.length,
      incomeStackMatchesLegend: stack.length === incomeSwatches.length
        && stack.every((segment, index) => segment.style.background === incomeSwatches[index].style.background)
        && (!stack.length || Math.abs(stack.reduce((sum, segment) => sum + parseFloat(segment.style.width), 0) - 100) < 0.01),
      hasRedundantTotals: !!document.querySelector('.financial-overview [data-qa="visual-flow-bar"], .financial-overview [data-qa="visual-income-total"]'),
      chartAndLegendSeparate: !expenseDonut || !expenseLegend || expenseDonut.right <= expenseLegend.left + 1
        || expenseDonut.bottom <= expenseLegend.top + 1,
      legendsFit: legend.every((row) => [row, ...row.children].every((item) => item.scrollWidth <= item.clientWidth + 1)),
      donutLabelsFit: centerLabels.every((label) => label.scrollHeight <= label.clientHeight + 1),
      amountCount: legend.filter((row) => row.querySelector('.visual-dashboard-legend__amount')?.textContent).length,
      shareCount: legend.filter((row) => row.querySelector('.visual-dashboard-legend__percentage')?.textContent.includes('%')).length,
      expenseEmpty: !!document.querySelector('.overview-distributions .visual-dashboard-empty'),
      incomeEmpty: !!document.querySelector('.overview-distributions .visual-dashboard-income__empty'),
      rateWarning: document.querySelector('.financial-overview .ant-alert-warning')?.textContent,
      accountBalancesVisible: !!document.querySelector('[data-qa="visual-money"]'),
    };
  })()`) : null;

  const reportLayout = await evaluate(client, `(() => {
    const header = document.querySelector('.report-page-header .inex-page-head__frame');
    const summary = document.querySelector('.report-summary');
    const back = document.querySelector('.report-header-back');
    const content = summary?.nextElementSibling;
    if (!header || !summary || !back || !content) return null;
    const title = header.querySelector('h1');
    const titleStyle = getComputedStyle(title);
    const summaryStyle = getComputedStyle(summary);
    const bounds = (element) => element.getBoundingClientRect();
    return {
      left: bounds(summary).left,
      width: bounds(summary).width,
      headerLeft: bounds(header).left,
      headerWidth: bounds(header).width,
      backInset: bounds(header).right - bounds(back).right,
      titleFont: [titleStyle.fontFamily, titleStyle.fontSize, titleStyle.fontWeight, titleStyle.lineHeight],
      summarySurface: [summaryStyle.backgroundColor, summaryStyle.borderColor, summaryStyle.borderRadius],
      controlHeights: [...header.querySelectorAll('.ant-picker, .ant-select, .report-header-back, .overview-period__info, .overview-period__compare')].map((control) => bounds(control).height),
      headerGap: bounds(summary).top - bounds(header).bottom,
      contentGap: bounds(content).top - bounds(summary).bottom,
      summaryTop: bounds(summary).top + scrollY,
      primaryTop: bounds(content).top + scrollY,
    };
  })()`);
  await evaluate(client, "window.scrollTo(0, document.documentElement.scrollHeight)");
  await wait(150);

  const metrics = await evaluate(client, `(() => {
    const documentElement = document.documentElement;
    const body = document.body;
    const bottomNav = document.querySelector(".r-bottom-nav");
    const bottomNavStyle = bottomNav ? window.getComputedStyle(bottomNav) : null;
    const bottomNavVisible = Boolean(bottomNav && bottomNavStyle && bottomNavStyle.display !== "none" && bottomNav.getBoundingClientRect().height > 0);
    const bottomNavRect = bottomNavVisible ? bottomNav.getBoundingClientRect() : null;
    const content = document.querySelector(".reports-route, .reports-workspace, .report-panel");
    const contentRect = content ? content.getBoundingClientRect() : null;
    const drawer = document.querySelector(".ant-drawer-content-wrapper");
    const drawerRect = drawer ? drawer.getBoundingClientRect() : null;
    const modal = document.querySelector(".ant-modal");
    const modalRect = modal ? modal.getBoundingClientRect() : null;
    const reportCards = Array.from(document.querySelectorAll(".reports-hub-card"));
    const reportPanels = Array.from(document.querySelectorAll(".report-panel"));
    const summaryBars = Array.from(document.querySelectorAll(".report-summary"));
    const summaryCells = Array.from(document.querySelectorAll(".report-summary .report-summary__metrics > div"));
    const headerPicker = document.querySelector(".report-period-picker")?.getBoundingClientRect();
    const headerButton = document.querySelector(".report-header-back")?.getBoundingClientRect();
    const tableRows = Array.from(document.querySelectorAll(".report-table .ant-table-row"));
    const categoryReport = document.querySelector(".category-report");
    const categoryTable = categoryReport?.querySelector(".report-table-wrap");
    const categoryRows = tableRows.filter((row) => row.classList.contains("category-report__category-row"));
    const categoryDistribution = categoryReport ? {
      transfersOpen: categoryReport.querySelector("details")?.open,
      categoryScrolls: categoryTable.scrollWidth > categoryTable.clientWidth + 1,
      controlsFit: Array.from(categoryReport.querySelectorAll(".category-report__control"), (control) => {
        const width = control.closest(".category-report__controls").getBoundingClientRect();
        const rect = control.getBoundingClientRect();
        return rect.left >= width.left && rect.right <= width.right;
      }).every(Boolean),
      sections: Array.from(categoryReport.querySelectorAll(".category-report__section-toggle"), (section) => ({
        tone: section.dataset.tone,
        expanded: section.getAttribute("aria-expanded") === "true",
        fits: section.scrollWidth <= section.clientWidth + 1,
      })),
      mobileRows: categoryRows.length > 0 && getComputedStyle(categoryRows[0]).display === "grid",
      rows: categoryRows.map((row) => {
        const name = row.querySelector(".category-report__name > div");
        const amount = row.querySelector(".category-report__amount > div");
        const share = row.querySelector(".category-report__share > div");
        const fill = row.querySelector(".category-report__track > div");
        return {
          label: row.querySelector(".reports-link-button").textContent,
          depth: Number(row.className.match(/ant-table-row-level-([0-9]+)/)?.[1]),
          amount: amount.textContent,
          share: share.textContent,
          fillWidth: parseFloat(fill.style.width),
          tone: fill.dataset.tone,
          rowFits: Math.abs(row.getBoundingClientRect().width - categoryTable.clientWidth) <= 1,
          nameFits: name.scrollWidth <= name.clientWidth + 1,
          amountFits: amount.scrollWidth <= amount.clientWidth + 1 && amount.clientHeight <= parseFloat(getComputedStyle(amount).lineHeight) * 2 + 1,
          shareFits: share.scrollWidth <= share.clientWidth + 1,
          amountAlignment: getComputedStyle(amount.parentElement).textAlign,
        };
      }),
    } : null;
    const chartSurfaces = Array.from(document.querySelectorAll(".recharts-surface"));
    const accessibleSummaries = Array.from(document.querySelectorAll(".report-accessible-summary"));
    const cashFlowScroll = document.querySelector(".cash-flow-chart__scroll");
    const cashFlowValues = Array.from(document.querySelectorAll(".cash-flow-chart__values text"));
    const labelBoxes = cashFlowValues.map((label) => label.getBoundingClientRect());
    const chartBounds = cashFlowScroll?.querySelector("svg")?.getBoundingClientRect();
    const monthBounds = Array.from(cashFlowScroll?.querySelectorAll(".cash-flow-chart__months button") ?? [],
      (button) => button.getBoundingClientRect());
    const netPath = cashFlowScroll?.querySelector(".recharts-line-curve")?.getAttribute("d");
    const overlaps = labelBoxes.flatMap((label, index) => labelBoxes.slice(index + 1).flatMap((other, nextIndex) =>
      label.right > other.left && label.left < other.right && label.bottom > other.top && label.top < other.bottom
        ? [[cashFlowValues[index].textContent, cashFlowValues[index + 1 + nextIndex].textContent]] : []));
    const baseline = cashFlowScroll?.querySelector(".recharts-reference-line-line")?.getBoundingClientRect().top;
    const monthButtons = cashFlowScroll?.querySelector(".cash-flow-chart__months")?.getBoundingClientRect();
    const axisTicks = Array.from(cashFlowScroll?.querySelectorAll(".recharts-yAxis text") ?? []);
    const bars = cashFlowScroll?.querySelectorAll(".recharts-bar") ?? [];
    const barBounds = (bar) => Array.from(bar?.querySelectorAll(".recharts-bar-rectangle path") ?? [], (path) => path.getBoundingClientRect());
    const incomeBars = barBounds(bars[0]);
    const expenseBars = barBounds(bars[1]);
    const allBars = [...incomeBars, ...expenseBars];
    const barsMatchLabels = (key, rectangles, end, labelOffset) =>
      Array.from(cashFlowScroll.querySelectorAll('.cash-flow-chart__values text[data-series="' + key + '"]')).every((label) => {
        const x = chartBounds.left + Number(label.getAttribute("x"));
        const y = chartBounds.top + Number(label.getAttribute("y")) + labelOffset;
        return Math.abs(y - baseline) <= 1 || rectangles.some((bar) =>
          Math.abs(bar.left + bar.width / 2 - x) <= 1 && Math.abs(bar[end] - y) <= 1);
      });
    const plottedMonths = ${chartMonthCount(state)};
    const isMonthlyLine = !plottedMonths ? !netPath : /^M[^CQS]+$/.test(netPath ?? "") &&
      netPath.match(/L/g)?.length === plottedMonths - 1;
    const amountCells = Array.from(document.querySelectorAll(".cash-flow-report .report-summary dd, .cash-flow-chart__detail dd"));
    const detail = document.querySelector(".cash-flow-chart__detail");
    const detailAmounts = Array.from(detail?.querySelectorAll("dd") ?? [], (amount) => amount.textContent);
    const cashFlow = cashFlowScroll ? {
      labels: cashFlowValues.length,
      months: monthBounds.length,
      labelsAlignWithMonths: monthBounds.slice(0, plottedMonths).every((bounds, index) => {
        const label = labelBoxes[index * 3];
        return label && Math.abs(label.left + label.width / 2 - bounds.left - bounds.width / 2) <= 1;
      }),
      overlappingLabels: overlaps,
      clippedLabels: chartBounds ? labelBoxes.some((label) =>
        label.left < chartBounds.left || label.right > chartBounds.right || label.top < chartBounds.top ||
        label.bottom > Math.min(chartBounds.bottom, monthButtons.top)) : true,
      axisClips: chartBounds ? axisTicks.some((tick) => tick.getBoundingClientRect().left < chartBounds.left) : true,
      uniqueTicks: new Set(axisTicks.map((tick) => tick.textContent)).size === axisTicks.length,
      tickValues: axisTicks.map((tick) => tick.textContent),
      labelValues: cashFlowValues.map((label) => label.textContent),
      signedBars: !plottedMonths ? allBars.length === 0 : baseline !== undefined && bars.length === 2 && incomeBars.length > 0 && expenseBars.length > 0 &&
        incomeBars.every((bar) => Math.abs(bar.bottom - baseline) <= 1) &&
        expenseBars.every((bar) => Math.abs(bar.top - baseline) <= 1),
      barsInPlottedMonths: allBars.every((bar) => bar.right <= monthBounds[plottedMonths - 1]?.right),
      consistentBarWidths: allBars.every((bar) => Math.abs(bar.width - allBars[0].width) <= 1),
      barsMatchLabels: Boolean(chartBounds && baseline !== undefined &&
        barsMatchLabels("income", incomeBars, "top", 12) && barsMatchLabels("expense", expenseBars, "bottom", -12)),
      areaCount: cashFlowScroll.querySelectorAll(".recharts-area").length,
      linearPath: isMonthlyLine,
      netMarkers: cashFlowScroll.querySelectorAll("circle.recharts-line-dot").length,
      formattedAmounts: amountCells.every((amount) => /[.,]\\d{2}\\s(?:USD|PLN)$/.test(amount.textContent) && !/^[+−-]0[.,]00\\s/.test(amount.textContent)),
      detailMonth: detail?.querySelector("strong")?.textContent,
      detailAmounts,
      detailFits: Array.from(detail?.querySelectorAll("dt, dd") ?? []).every((item) => item.scrollWidth <= item.clientWidth),
      pendingDetail: detail?.querySelector(".cash-flow-chart__pending")?.textContent,
      selectedMonthBackground: getComputedStyle(cashFlowScroll.querySelector(".cash-flow-chart__months button[aria-pressed='true']") ??
        cashFlowScroll.querySelector(".cash-flow-chart__months button")).backgroundColor,
      chartCurrency: document.querySelector(".cash-flow-chart__currency")?.textContent,
      scrolls: cashFlowScroll.scrollWidth > cashFlowScroll.clientWidth,
      summaryHeight: document.querySelector(".report-summary").getBoundingClientRect().height,
      localizedMonths: cashFlowScroll.querySelector(".cash-flow-chart__months button").textContent,
      titles: document.querySelectorAll(".cash-flow-report h2").length,
    } : null;

    return {
      title: document.title,
      russianLabelsVisible: /отч[её]т/i.test(document.body.innerText),
      scrollWidth: documentElement.scrollWidth,
      clientWidth: documentElement.clientWidth,
      bodyScrollWidth: body.scrollWidth,
      hasHorizontalOverflow: documentElement.scrollWidth > documentElement.clientWidth || body.scrollWidth > body.clientWidth,
      bottomNavVisible,
      bottomNavOccludesLastContent: Boolean(bottomNavVisible && contentRect && contentRect.bottom > bottomNavRect.top - 4),
      bottomNavTop: bottomNavRect ? bottomNavRect.top : null,
      lastContentBottom: contentRect ? contentRect.bottom : null,
      drawerOpen: Boolean(drawer),
      drawerWithinViewport: drawerRect ? drawerRect.left >= 0 && drawerRect.right <= window.innerWidth : null,
      drawerBounds: drawerRect ? { left: drawerRect.left, right: drawerRect.right, width: drawerRect.width } : null,
      modalOpen: Boolean(modal),
      modalWithinViewport: modalRect ? modalRect.left >= 0 && modalRect.right <= window.innerWidth : null,
      modalBounds: modalRect ? { left: modalRect.left, right: modalRect.right, width: modalRect.width } : null,
      reportCardCount: reportCards.length,
      drilldownHeaderButtons: document.querySelectorAll(".report-header-back").length,
      reportPanelCount: reportPanels.length,
      headerControlsAligned: Boolean(headerPicker && headerButton &&
        headerPicker.right <= headerButton.left && headerButton.right <= window.innerWidth &&
        Math.abs(headerPicker.top + headerPicker.height / 2 - headerButton.top - headerButton.height / 2) <= 1),
      summaryBarCount: summaryBars.length,
      summaryMetricCount: summaryCells.length,
      summaryMetricAmounts: summaryCells.map((cell) => cell.querySelector("dd").textContent.replace(/\\s+/g, " ").trim()),
      overflowingSummaryMetrics: summaryCells.filter((cell) => {
        const value = cell.querySelector("dd");
        return value.scrollWidth > value.clientWidth + 1;
      }).length,
      tableRowCount: tableRows.length,
      categoryDistribution,
      transferNote: document.querySelector(".category-report__transfers-note")?.textContent,
      chartSurfaceCount: chartSurfaces.length,
      accessibleSummaryCount: accessibleSummaries.length,
      visibleBottomSummaryCount: accessibleSummaries.filter((summary) => summary.getBoundingClientRect().height > 1).length,
      cashFlow,
      reportCardHeights: reportCards.map((card) => card.getBoundingClientRect().height),
      hubVisible: reportCards.length > 0,
      categoryReportVisible: document.body.innerText.includes("Category report data summary"),
      budgetReportVisible: document.body.innerText.includes("Budget report data summary"),
      historyReportVisible: document.body.innerText.includes("Cash flow chart data summary"),
      reportErrorVisible: document.body.innerText.includes("reports.budgetReportError"),
      emptyReportVisible: document.body.innerText.includes("No data"),
      linkedSelectorVisible: Boolean(document.querySelector('[aria-label="Financial workspace"]')),
      readOnlyNoticeVisible: document.body.innerText.includes("read-only mode"),
      dataModeLabel: ${JSON.stringify("fixture")},
      apiRequestCount: ${apiRequestCount},
      textSample: document.body.innerText.replace(/\\s+/g, " ").trim().slice(0, 1400),
    };
  })()`);

  return {
    name: state.name,
    dataMode: "fixture",
    screenshot: state.screenshot,
    viewport: state.viewport,
    scenario: state.scenario,
    routePath: state.routePath,
    chartMonths: chartMonthCount(state),
    monthIndex: selectedMonthIndex(state),
    fixedNow: state.fixedNow ?? fixtureExports.reportsVisualFixtureMeta.fixedNow,
    timezoneId,
    interaction: state.interaction ?? null,
    expectedTooltip: state.expectedTooltip,
    reportLayout,
    ...metrics,
    ...(overview ? { overview, overviewToggleFailures: [...(state.overviewToggleFailures ?? [])] } : {}),
  };
}

function runState(args) {
  const { state } = args;
  args.scenarioRef.overview = isOverview(state);
  return runBrowserState({
    ...args,
    state: {
      ...state,
      timezoneId,
      screenshotMode: state.interaction === "open-overview-calendar"
        || (state.routePath.startsWith("/reports/history") && state.viewport.width >= 1024) ? "viewport" : undefined,
    },
    routePath: state.routePath,
    initScript: fixedDateInitScript(state.fixedNow ?? args.fixture.reportsVisualFixtureMeta.fixedNow, state.language ?? "en"),
    waitForReady: waitForReportsReady,
    applyInteraction,
    collectMetrics,
  });
}

function collectOverviewFailures(state) {
  const failures = (state.overviewToggleFailures ?? []).map((failure) => `${state.name}: ${failure}`);
  const { overview } = state;
  const check = (condition, message) => { if (!condition) failures.push(state.name + ": " + message); };
  check(overview?.hasOverviewTitle && !overview.accountBalancesVisible, "missing title or the report displays present-day balances");
  check(overview?.controlsFit, "period controls do not fit the viewport");
  check(overview?.headerRowsFit, "title, navigation and period controls do not fit their expected rows");
  if (includesTransfers(state.scenario)) {
    const russian = state.scenario === "transfer-accounting-russian";
    const totals = russian ? ["4 220,25 USD", "3 531,50 USD", "+688,75 USD"] : ["4,220.25 USD", "3,531.50 USD", "+688.75 USD"];
    const deltas = russian ? ["↑3 669,00 USD", "↑3 281,50 USD", "↑387,50 USD"] : ["↑3,669.00 USD", "↑3,281.50 USD", "↑387.50 USD"];
    check(overview?.summary.join() === totals.join(), "transfer-adjusted overview totals differ: " + overview?.summary.join());
    check(overview?.comparisonDeltas.map(({ text }) => text).join() === deltas.join(),
      "transfer-adjusted comparison differs: " + overview?.comparisonDeltas.map(({ text }) => text).join());
    check(overview?.legendsFit && overview?.amountCount === overview?.shareCount, "directional chart legends do not fit or are missing");
    return failures;
  }
  if (state.name === "overview-comparison-long-russian-360") {
    check(overview?.comparisonDatesFit && overview.comparisonDates === "Сравнение: 15 декабря 2026 – 14 января 2027",
      "the localized cross-year label is incorrect or does not fit");
    check(overview?.dates.join() === "2027-01-15,2027-02-14", "the comparison changed the selected range");
    return failures;
  }
  if (state.expectedTooltip) {
    check(overview.comparisonDatesFit && overview.comparisonDates.replace(/\s*–\s*/g, "–") === state.expectedTooltip,
    "comparison tooltip showed the wrong period: " + overview.comparisonDates);
    return failures;
  }
  const isCustom = state.interaction === "custom-overview-period";
  const isPrevious = state.interaction === "select-overview-preset";
  const isLinked = state.scenario === "linked";
  const isMissing = state.scenario === "overview-missing-rates";
  const isEmpty = state.name === "overview-empty-390";
  const isRussian = state.scenario === "russian";
  const isDense = state.scenario === "overview-dense";
  const isComparison = state.interaction === "compare-overview-periods";
  const isElapsed = state.name === "overview-comparison-elapsed-390";
  const [start, end] = isCustom ? ["2026-04-15", "2026-04-20"]
    : isPrevious ? ["2026-03-01", "2026-03-31"]
      : isEmpty ? ["2026-03-01", "2026-03-02"] : ["2026-04-01", isElapsed ? "2026-04-20" : "2026-04-30"];
  const expectedTotals = isDense ? ["10,000.00 USD", "123,457,150.00 USD", "-123,447,150.00 USD"]
    : isCustom ? ["20.00 USD", "2,011.50 USD", "-1,991.50 USD"]
    : isPrevious ? ["301.25 USD", "0.00 USD", "+301.25 USD"]
      : isLinked ? ["650.00 PLN", "150.75 PLN", "+499.25 PLN"]
        : isElapsed ? ["2,470.25 USD", "2,011.50 USD", "+458.75 USD"]
          : isEmpty ? ["0.00 USD", "0.00 USD", "0.00 USD"]
          : isMissing ? ["3,220.25 USD", "Unavailable", "Unavailable"]
            : isRussian ? ["3 220,25 USD", "2 031,50 USD", "+1 188,75 USD"]
              : ["3,220.25 USD", "2,031.50 USD", "+1,188.75 USD"];
  if (state.interaction === "open-overview-calendar") check(overview?.popupFit, "calendar popup does not fit the viewport");
  check(overview?.dates.join() === [start, end].join(), "selected range differs from the input dates");
  check(state.summaryBarCount === 1 && state.summaryMetricCount === 3 && !state.overflowingSummaryMetrics, "expected one unified summary with three unobstructed metrics");
  check(overview?.summary.join() === expectedTotals.join(), "wrong period amounts (" + overview?.summary.join(" | ") + ")");
  const [expenseCard, incomeCard] = overview?.cards ?? [];
  const sideBySide = state.viewport.width >= 1280;
  check(expenseCard && incomeCard && (sideBySide
    ? Math.abs(expenseCard.top - incomeCard.top) < 1 && expenseCard.right < incomeCard.left
      && Math.abs(expenseCard.width / incomeCard.width - 65 / 35) < 0.02
    : Math.abs(expenseCard.left - incomeCard.left) < 1 && expenseCard.top < incomeCard.top), "category cards use the wrong responsive layout");
  if (sideBySide && !isPrevious && !isMissing) {
    check(incomeCard?.height < expenseCard?.height, "income card stretches to match the expense card");
  }
  check(overview?.legendsFit && overview?.amountCount === overview?.shareCount, "category legend amounts and percentage shares do not fit or are missing");
  check(overview?.donutLabelsFit, "a donut center label is clipped");
  check(overview?.chartAndLegendSeparate, "the expense donut and legend overlap");
  check(overview?.expenseDonut === !(isEmpty || isPrevious || isMissing) && !overview?.incomeDonut, "wrong category donut visualization");
  check(overview?.incomeStackMatchesLegend && (isEmpty ? !overview.incomeStackCount : overview.incomeStackCount > 0),
    "income stack is absent or does not match the legend");
  if (isDense) check(overview?.amountCount === 14 && overview.incomeStackCount === 5, "dense chart rows are missing");
  check(overview?.expenseEmpty === (isEmpty || isPrevious) && overview?.incomeEmpty === isEmpty, "incorrect empty state");
  if (isMissing) check(overview.rateWarning?.includes("PLN"), "missing exchange rate warning");
  check(!overview?.hasRedundantTotals, "redundant summary bars or repeated income total are visible");
  const transactions = state.requestLog.filter((request) => request.startsWith("GET /transactions/summary?"));
  const queryAt = (index) => new URL(transactions.at(index)?.replace("GET ", "") ?? "/", "https://fixture.test").searchParams;
  const latest = queryAt(-1);
  check(latest.get("mode") === "active" && latest.get("startDate") === start + "T00:00:00" && latest.get("endDate") === end + "T23:59:59",
    "the last activity request did not include both calendar-day boundaries");
  check(latest.get("linkedUserId") === (isLinked ? "2" : null), "activity request used the wrong workspace");
  check(transactions.length === (isCustom || isPrevious || isLinked || isComparison ? 2 : 1),
    "unexpected repeat activity requests");
  if (isComparison) {
    const reference = queryAt(-1);
    check(reference.get("referenceStartDate") === "2026-03-01T00:00:00"
      && reference.get("referenceEndDate") === (isElapsed ? "2026-03-20T23:59:59" : "2026-03-31T23:59:59"),
      "comparison request did not use the prior month");
    const expectedComparisonDates = isRussian ? "Сравнение: март 2026"
      : isElapsed ? /^Compared with March 1\s*–\s*20, 2026$/ : "Compared with March 2026";
    check(overview.comparisonDatesFit && (typeof expectedComparisonDates === "string"
      ? overview.comparisonDates === expectedComparisonDates : expectedComparisonDates.test(overview.comparisonDates)),
    "comparison tooltip dates are incorrect or the overlay overflows: " + overview.comparisonDates);
    const referenceOnly = state.scenario === "overview-reference-only";
    const expectedDeltas = isDense ? ["↑10,000.00 USD", "↓1,009,876,542,749.00 USD", "↑1,009,876,552,749.00 USD"]
      : referenceOnly ? ["↑2,894.00 USD", "↑1,981.50 USD", "↑912.50 USD"]
      : isElapsed ? ["↑2,470.25 USD", "↑2,011.50 USD", "↑458.75 USD"]
      : isRussian ? ["↑2 919,00 USD", "↑2 031,50 USD", "↑887,50 USD"]
      : ["↑2,919.00 USD", "↑2,031.50 USD", "↑887.50 USD"];
    check(overview.comparisonDeltas.map(({ text }) => text).join() === expectedDeltas.join()
      && overview.comparisonDeltas.map(({ tone }) => tone).join() === (isDense ? "income,income,income" : "income,expense,income")
      && overview.comparisonDeltas.every(({ fits }) => fits), "incorrect or overflowing comparison metrics");
    check(overview.categoryChangeCount === overview.amountCount, "a category row is missing its comparison");
    check(referenceOnly ? overview.disclosures.length === 2 && overview.disclosures[0].open && !overview.disclosures[1].open
      && overview.disclosures.every(({ rows, fits }) => rows.length === 1 && fits) : !overview.disclosures.length,
    "incorrect comparison-only categories or disclosure layout");
  } else {
    check(!overview.comparisonDates && !overview.comparisonDeltas.length && !overview.categoryChangeCount && !overview.disclosures.length,
      "comparison is visible by default");
  }
  check(!state.requestLog.some((request) => /GET \/(?:accounts\/details|transactions\?)/.test(request)),
    "requested current balances or unpaged transactions");
  if (isLinked) check(state.readOnlyNoticeVisible && state.requestLog.includes("GET /categories?mode=ALL&linkedUserId=2"), "missing linked workspace authorization context");
  return failures;
}

function collectAdditionalFailures(stateResults) {
  const failures = [];
  for (const width of [1920, 1440, 1280, 1024, 768, 390, 360]) {
    const pages = ["overview", "category-typography", "budget-typography", "history-typography"]
      .map((name) => stateResults.find((state) => state.name === `${name}-${width}`)?.reportLayout);
    if (pages.some((page) => !page)) {
      failures.push(`${width}px: missing shared report layout measurements`);
      continue;
    }
    const [overview, category] = pages;
    for (const page of pages) {
      if (Math.abs(page.left - overview.left) > 1 || Math.abs(page.width - overview.width) > 1
          || Math.abs(page.left - page.headerLeft) > 1 || Math.abs(page.width - page.headerWidth) > 1
          || Math.abs(page.backInset) > 1 || page.titleFont.join() !== overview.titleFont.join()
          || page.summarySurface.join() !== overview.summarySurface.join()
          || page.controlHeights.some((height) => height !== (width <= 768 ? 44 : 37))
          || page.headerGap !== 20 || page.contentGap !== 20) {
        failures.push(`${width}px: report width, typography, controls, or section spacing differs: ${JSON.stringify(page)}`);
      }
    }
    if (width > 720 && Math.abs(overview.summaryTop - category.summaryTop) > 1) {
      failures.push(`${width}px: Overview summary starts at ${overview.summaryTop}; Category starts at ${category.summaryTop}`);
    }
  }
  for (const state of stateResults) {
    if (isOverview(state)) {
      failures.push(...collectOverviewFailures(state));
      continue;
    }
    if (state.routePath.startsWith("/reports/")) {
      if (state.drilldownHeaderButtons !== 1 || !state.headerControlsAligned) {
        failures.push(`${state.name}: the period picker and All reports button must share one header row`);
      }
      const metricCount = state.routePath.startsWith("/reports/budget") ? 8 : 3;
      if (state.summaryBarCount !== 1 || state.summaryMetricCount !== metricCount) {
        failures.push(`${state.name}: expected one summary bar with ${metricCount} metrics`);
      }
    }
    if (state.interaction === "change-report-month") {
      const expectedRequest = state.routePath.startsWith("/reports/category")
        ? "GET /reports/category?filter=Start:2026-03-01;End:2026-03-31;&currency=USD"
        : "GET /reports/budget/comparison?year=2026&month=3&currency=USD";
      if (!state.requestLog.includes(expectedRequest)) {
        failures.push(`${state.name}: changing the month did not request ${expectedRequest}`);
      }
    }
    if (state.scenario === "russian" && !state.russianLabelsVisible) failures.push(`${state.name}: Russian labels did not load`);
    if (state.name === "budget-russian-360" && (state.summaryMetricAmounts[0] !== "3 200,00 USD"
        || state.summaryMetricAmounts[6] !== "88,1 %")) {
      failures.push(`${state.name}: budget summary amounts are not localized`);
    }
    if (state.visibleBottomSummaryCount > 0) failures.push(`${state.name}: duplicate bottom summary is visible`);
    if (state.overflowingSummaryMetrics > 0) failures.push(`${state.name}: summary metrics overflow their cells`);
    if (state.reportCardHeights.some((height) => height >= 190)) failures.push(`${state.name}: report list card is not compact`);
    if (state.categoryDistribution) {
      const { transfersOpen, categoryScrolls, controlsFit, sections, mobileRows, rows } = state.categoryDistribution;
      if (transfersOpen !== (state.scenario !== "empty")) failures.push(`${state.name}: unexpected default transfer disclosure state`);
      if (categoryScrolls || !controlsFit || sections.some((section) => !section.fits) || rows.some((row) => !row.rowFits || !row.nameFits || !row.amountFits || !row.shareFits)) failures.push(`${state.name}: category distribution does not fit the available width`);
      if (sections.map(({ tone }) => tone).join() !== "income,expense" || sections.some((section) => !section.expanded)) failures.push(`${state.name}: expected two expanded category sections`);
      if (rows.length && mobileRows !== (state.viewport.width <= 768)) failures.push(`${state.name}: incorrect responsive category layout`);
      if (rows.some((row) => row.amountAlignment !== "end")) failures.push(`${state.name}: category amounts are misaligned`);
      if (includesTransfers(state.scenario)) {
        const russian = state.scenario === "transfer-accounting-russian";
        const labels = russian ? ["Входящие внутренние переводы", "Исходящие внутренние переводы"]
          : ["Incoming internal transfers", "Outgoing internal transfers"];
        if (!labels.every((label) => rows.some((row) => row.label === label))) failures.push(`${state.name}: directional category rows are missing`);
        if (!state.transferNote?.includes(russian ? "уже включены" : "already included")) {
          failures.push(`${state.name}: included transfer turnover explanation is missing`);
        }
      }
      if (state.interaction === "expand-category") {
        const [parent, child, tinyRow] = rows.slice(2);
        const [salary, freelance] = rows;
        if (rows.length !== 7 || child?.depth !== 1 || !child.label.startsWith("Groceries,") || child.amount !== "123,456,789,012.125 KWD" ||
            parent.label !== "Living" || parent.tone !== "expense" || parent.share !== "100%" || tinyRow.share !== "0%" || tinyRow.fillWidth <= 0 ||
            salary?.label !== "Salary" || salary.tone !== "income" || salary.share !== "76.6%" || freelance?.label !== "Freelance") {
          failures.push(`${state.name}: incorrect hierarchical distribution or monetary precision`);
        }
      }
    }
    if (state.routePath.startsWith("/reports/history")) {
      const chart = state.cashFlow;
      if (!chart || chart.labels !== 3 * state.chartMonths || chart.months !== 12) failures.push(`${state.name}: chart values do not match the reporting year`);
      if (!chart) continue;
      if (!chart.labelsAlignWithMonths) failures.push(`${state.name}: chart labels do not align with their months`);
      if (chart.overlappingLabels.length || chart.clippedLabels || chart.axisClips) failures.push(`${state.name}: chart or axis labels overlap or are clipped (${JSON.stringify(chart.overlappingLabels)})`);
      if (!chart.signedBars || !chart.consistentBarWidths || !chart.barsInPlottedMonths) failures.push(`${state.name}: expected equal-width bars on opposite sides of zero and no bars in future months`);
      if (!chart.barsMatchLabels) failures.push(`${state.name}: bars do not align with their value labels`);
      if (chart.areaCount) failures.push(`${state.name}: chart still renders area fills`);
      if (!chart.linearPath || chart.netMarkers !== state.chartMonths) failures.push(`${state.name}: expected a straight net cash flow line with a marker for each plotted month`);
      if (!chart.formattedAmounts || !chart.detailFits) failures.push(`${state.name}: summary or detail currency formatting or layout is invalid`);
      if (state.interaction === "cash-flow-select") {
        const year = new URLSearchParams(state.routePath.split("?")[1]).get("year");
        const isUpcoming = state.monthIndex >= state.chartMonths;
        if (!chart.detailMonth?.includes(year) || (isUpcoming ? !chart.pendingDetail || chart.detailAmounts.length : chart.detailAmounts.length !== 3)) {
          failures.push(`${state.name}: selected month details are missing or invalid`);
        }
        if (chart.selectedMonthBackground !== "rgba(0, 0, 0, 0)") failures.push(`${state.name}: selected month button has a background`);
      }
      if (![...chart.labelValues, ...chart.tickValues].every((value) => /^[+−]?\d[\d,\.\s]*$/.test(value) && !/^[+−]0$/.test(value))) {
        failures.push(`${state.name}: chart numbers use invalid formatting`);
      }
      if (!chart.chartCurrency?.includes(state.scenario === "linked" ? "PLN" : "USD")) failures.push(`${state.name}: chart currency is missing`);
      if (state.name === "history-russian-360" && chart.labelValues.slice(0, 6).map((value) => value.replace(/\s/g, " ")).join("|") !== "3 050|−2 320|+730|3 080|−4 390|−1 310") {
        failures.push(`${state.name}: chart values are not localized, grouped, and signed`);
      }
      if (state.name === "history-year-2025-1440" && chart.labelValues.slice(12, 15).join("|") !== "0|0|0") {
        failures.push(`${state.name}: past months without activity must show zero values`);
      }
      if (state.scenario === "history-skewed" && chart.labelValues[8] !== "+7.2") failures.push(`${state.name}: chart values under 10 must round to one decimal place`);
      if (state.scenario === "history-skewed" && chart.labelValues.slice(9, 12).join("|") !== "100|−23|+78") {
        failures.push(`${state.name}: chart values of at least 10 must round to integers`);
      }
      if (state.scenario === "history-sub-cent" && chart.labelValues.some((value) => value !== "0")) {
        failures.push(`${state.name}: sub-cent chart values must round to unsigned zero`);
      }
      if (state.scenario === "history-sub-cent" && chart.detailAmounts.some((amount) => amount !== "0.00 USD")) failures.push(`${state.name}: sub-cent amounts did not round to unsigned zero`);
      if (state.scenario === "history-skewed" && chart.detailAmounts[2] !== "+7.22 USD") failures.push(`${state.name}: net amount was not rounded and signed`);
      if (!chart.uniqueTicks) failures.push(`${state.name}: y-axis tick labels repeat`);
      if (state.viewport.width >= 1024 && chart.scrolls) failures.push(`${state.name}: desktop chart requires horizontal scrolling`);
      if (state.viewport.width < 500 && !chart.scrolls) failures.push(`${state.name}: mobile chart does not scroll`);
      if (chart.summaryHeight > 140 || chart.titles > 0) failures.push(`${state.name}: summary or report chrome exceeds its layout`);
      if (state.scenario === "russian" && !/янв/i.test(chart.localizedMonths)) failures.push(`${state.name}: chart months are not localized`);
    }
  }
  for (const state of stateResults.filter((candidate) => candidate.scenario === "linked" && !isOverview(candidate))) {
    if (!state.linkedSelectorVisible) failures.push(`${state.name}: linked-account selector is not visible`);
    if (!state.readOnlyNoticeVisible) failures.push(`${state.name}: linked read-only notice is not visible`);

    const expectedRequests = ["GET /accounts?mode=active&linkedUserId=2"];
    if (state.routePath.startsWith("/reports/category")) {
      expectedRequests.push(
        "GET /categories?mode=ALL&linkedUserId=2",
        "GET /reports/category?filter=Start:2026-04-01;End:2026-04-30;&currency=PLN&linkedUserId=2",
      );
    } else if (state.routePath.startsWith("/reports/budget")) {
      expectedRequests.push("GET /reports/budget/comparison?year=2026&month=4&currency=PLN&linkedUserId=2");
    } else if (state.routePath.startsWith("/reports/history")) {
      expectedRequests.push("GET /reports/history/2026?currency=PLN&linkedUserId=2");
    }

    for (const expectedRequest of expectedRequests) {
      if (!state.requestLog.includes(expectedRequest)) {
        failures.push(`${state.name}: missing linked-scoped request ${expectedRequest}`);
      }
    }
  }

  if (stateResults.every(isOverview)) return failures;
  const configuredExport = stateResults.find((state) => state.name === "hub-configure-single-account-export-1440");
  if (!configuredExport) {
    return [...failures, "Configured account export visual QA state is missing"];
  }

  const expectedRequest = "GET /reports/monthly-pdf?year=2026&month=4&accountIds=101";
  if (!configuredExport.requestLog.includes(expectedRequest)) {
    failures.push(`Configured account export did not request exactly ${expectedRequest}`);
  }
  return failures;
}

function buildSummary({ stateResults, requestLog, unhandledApiRequests, failures, clientRoot: root }) {
  const fixture = fixtureExports;

  return {
    generatedAt: new Date().toISOString(),
    page: "reports",
    dataMode: "fixture",
    harness: {
      runner: "Node CDP headless browser",
      playwrightInstalled: playwrightInstalled(root),
      note: "Playwright is not installed in this project. This harness uses Chrome DevTools Protocol with request interception; add Playwright in a dedicated dependency PR if a Playwright suite is desired.",
      viteMode: "test",
      apiIsolation: "All /api requests are fulfilled by the harness; unhandled /api requests fail with status 502.",
      realBackendCalled: false,
      fixedNow: fixture.reportsVisualFixtureMeta.fixedNow,
    },
    fixture: {
      source: "inex/ClientApp/src/test/fixtures/reportsVisualFixture.ts",
      baseline: fixture.reportsVisualFixtureMeta.baseline,
      expectedBaseCurrency: fixture.reportsVisualFixtureMeta.expectedBaseCurrency,
      expectedReportCardCount: fixture.reportsVisualFixtureMeta.expectedReportCardCount,
      expectedCategoryReportRows: fixture.reportsVisualFixtureMeta.expectedCategoryReportRows,
      expectedBudgetReportRows: fixture.reportsVisualFixtureMeta.expectedBudgetReportRows,
      expectedHistoryMonths: fixture.reportsVisualFixtureMeta.expectedHistoryMonths,
      nonApplicableStates: fixture.reportsVisualFixtureMeta.nonApplicableStates,
    },
    screenshots: stateResults.map((state) => state.screenshot),
    apiRequests: requestLog,
    unhandledApiRequests,
    states: stateResults,
    checks: buildCommonChecks(stateResults, failures, unhandledApiRequests),
  };
}

const fixtureExports = loadFixture(fixturePath, `Reports fixture is missing: ${fixturePath}`);

export const visualQaConfig = {
  clientRoot,
  repoRoot,
  outputDir,
  defaultPort: 5203,
  fixture: fixtureExports,
  states,
  createApiHandler,
  runState,
  buildSummary,
  collectAdditionalFailures,
  label: "Reports",
  userDataPrefix: "inex-reports-visual-qa",
};

runVisualQaScript(import.meta.url, visualQaConfig);
