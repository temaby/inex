import path from "node:path";
import { clientRoot, createDashboardFixtureApiHandler, dashboardFixture, repoRoot } from "./dashboard-fixture.mjs";
import {
  buildCommonChecks, evaluate, fixedDateInitScript, jsonResponse, problemResponse,
  runBrowserState, runVisualQaScript, wait, waitFor,
} from "./harness.mjs";

const fixedNow = "2026-04-30T12:00:00.000Z";
const outputDir = path.join(repoRoot, "docs/implementation/visual-qa/family-dashboard");
const states = [
  ...[1920, 1440, 1280, 1024, 768, 390, 360].map((width) => ({ name: `populated-${width}`, scenario: "populated", width })),
  { name: "west-1440", scenario: "west", width: 1440, timezoneId: "America/Los_Angeles" },
  { name: "month-boundary-390", scenario: "month-boundary", width: 390, timezoneId: "Europe/Warsaw", fixedNow: "2026-05-01T00:30:00+02:00" },
  { name: "trailing-slash-390", scenario: "trailing-slash", width: 390, routePath: "/dashboard/" },
  { name: "expense-expanded-1440", scenario: "expense-expanded", width: 1440 },
  { name: "expense-expanded-360", scenario: "expense-expanded", width: 360 },
  { name: "many-members-1024", scenario: "many-members", width: 1024 },
  { name: "many-members-360", scenario: "many-members", width: 360 },
  { name: "expense-only-360", scenario: "expense-only", width: 360 },
  { name: "transfer-help-keyboard-1440", scenario: "transfer-help-keyboard", width: 1440 },
  { name: "transfer-help-touch-390", scenario: "transfer-help-touch", width: 390 },
  { name: "refresh-390", scenario: "refresh", width: 390 },
  { name: "month-picker-390", scenario: "month-picker", width: 390 },
  ...["russian", "historical", "empty", "balance-missing", "flow-missing", "error", "loading", "self", "individual", "route-reset", "revoked"].map((scenario) => ({
    name: `${scenario}-${scenario === "russian" ? 360 : 390}`, scenario, width: scenario === "russian" ? 360 : 390,
    ...(scenario === "loading" ? { settleDelayMs: 1800 } : {}),
  })),
].map((state) => ({ ...state, screenshot: `${state.name}.png`, viewport: { width: state.width, height: state.width >= 1024 ? 1000 : 900 } }));

const totals = (balance, income, expenses) => ({ balance, income, expenses, surplus: income - expenses, balanceComplete: true, cashFlowComplete: true });
const expenseAmounts = [
  [800.37, 400, 200, 99.63],
  [500, 300.19, 90, 9.81],
  [60, 25, 10.77, 4.23],
];
const expensePaths = [
  "Home / Groceries", "Transport / Fuel", "Housing / Utilities", "Other",
];
const expensePathsRu = [
  "Дом / Продукты и повседневные покупки", "Транспорт / Топливо", "Жильё / Коммунальные услуги", "Прочее",
];

function familyFixture(scenario, month) {
  const historical = month !== 4;
  const empty = scenario === "empty";
  const russian = scenario === "russian";
  const names = russian
    ? ["Артём", "Анна — участник семьи с длинным именем", "Михаил"]
    : ["QA", "Anna", "Michael"];
  if (scenario === "many-members") names.push("Charlotte Thompson", "Jonathan McKenzie", "Elizabeth Stevenson", "Catherine Fitzgerald");
  if (scenario === "expense-only") names.pop();
  const participants = names.map((username, index) => ({
    userId: index + 1, username, isMaster: index === 0,
    totals: empty ? totals(0, 0, 0) : totals(
      [24000, 6000, 1500][index] ?? 100,
      (scenario === "expense-only" ? 0 : (historical ? [2000, 1200, 300][index] : [4000, 2500, 500][index])) ?? 0,
      [1500, 900, 100][index] ?? 0,
    ),
  }));
  const categories = (income) => empty ? [] : participants.flatMap((participant, index) => {
    const category = (categoryId, path, amount) => ({ userId: participant.userId, username: participant.username, categoryId, path, amount });
    if (!income) return (expenseAmounts[index] ?? []).map((amount, expenseIndex) => (
      category(100 + expenseIndex, (russian ? expensePathsRu : expensePaths)[expenseIndex], amount)
    ));
    if (!participant.totals.income) return [];
    const salary = russian ? "Доходы / Основная работа" : "Income / Salary";
    return index === 0
      ? [category(200, salary, participant.totals.income - 0.01), category(201, russian ? "Проценты" : "Interest", 0.01)]
      : [category(200, salary, participant.totals.income)];
  }).sort((left, right) => right.amount - left.amount);
  const result = {
    year: 2026, month, currency: scenario === "expense-only" ? "PLN" : "USD", balanceDate: "2026-04-30T00:00:00Z",
    totals: totals(participants.reduce((sum, p) => sum + p.totals.balance, 0), participants.reduce((sum, p) => sum + p.totals.income, 0), participants.reduce((sum, p) => sum + p.totals.expenses, 0)),
    participants, incomeCategories: categories(true), expenseCategories: categories(false), missingRates: [],
  };
  if (scenario === "balance-missing") {
    result.totals.balance = null;
    result.totals.balanceComplete = false;
    result.participants[1].totals.balance = null;
    result.participants[1].totals.balanceComplete = false;
    result.missingRates = [{ scope: "balance", currency: "PLN", date: "2026-04-30T00:00:00" }];
  }
  if (scenario === "flow-missing") {
    for (const value of [result.totals, result.participants[1].totals]) {
      value.income = null; value.expenses = null; value.surplus = null; value.cashFlowComplete = false;
    }
    result.incomeCategories = null; result.expenseCategories = null;
    result.missingRates = [{ scope: "cashFlow", currency: "EUR", date: "2026-04-03T00:00:00" }];
  }
  return result;
}

function createApiHandler(fixture, requestLog, unhandledApiRequests, scenarioRef) {
  const fallback = createDashboardFixtureApiHandler(fixture, requestLog, unhandledApiRequests, scenarioRef);
  let linkReads = 0;
  let lastScenario;
  return async (event, client) => {
    if (lastScenario !== scenarioRef.current) { linkReads = 0; lastScenario = scenarioRef.current; }
    const url = new URL(event.request.url);
    let response;
    if (url.pathname === "/api/auth/link-state") {
      linkReads++;
      response = jsonResponse(scenarioRef.current === "revoked" && linkReads > 1
        ? { state: "unlinked", masterAccount: null, linkedAccounts: [] }
        : { state: "master", masterAccount: null, linkedAccounts: [
          { id: 2, username: "Anna", email: null, baseCurrency: "EUR" },
          ...(scenarioRef.current === "expense-only" ? [] : [{ id: 3, username: "Michael", email: null, baseCurrency: "PLN" }]),
          ...(scenarioRef.current === "many-members" ? familyFixture("many-members", 4).participants.slice(3)
            .map(({ userId, username }) => ({ id: userId, username, email: null, baseCurrency: "USD" })) : []),
        ] });
    } else if (url.pathname === "/api/auth/me") {
      response = jsonResponse({ id: 1, username: "QA", email: "qa@example.test", currencyId: 1, languageCode: scenarioRef.current === "russian" ? "ru" : "en" });
    } else if (url.pathname === "/api/reports/family") {
      if (scenarioRef.current === "loading" || scenarioRef.current === "refresh") await wait(1500);
      response = scenarioRef.current === "error" ? problemResponse("Family unavailable", "Controlled fixture failure.", 500)
        : scenarioRef.current === "revoked" ? problemResponse("Not found", "Requested family is unavailable.", 404)
          : jsonResponse(familyFixture(scenarioRef.current, Number(url.searchParams.get("month"))));
    } else if (url.pathname === "/api/currencies") {
      response = jsonResponse([{ id: 1, key: "USD", name: "US Dollar" }]);
    }
    if (!response) return fallback(event, client);
    requestLog.push(`${event.request.method} ${url.pathname.replace("/api", "")}${url.search}`);
    await client.send("Fetch.fulfillRequest", { requestId: event.requestId, ...response });
  };
}

async function chooseWorkspace(client, value) {
  await evaluate(client, `(() => {
    const trigger = document.querySelector('.inex-linked-account-select .ant-select-selector');
    trigger?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
  })()`);
  await waitFor(client, "Boolean(document.querySelector('.ant-select-item-option'))");
  await evaluate(client, `(() => {
    const option = [...document.querySelectorAll('.ant-select-item-option')].find(item => item.textContent.includes(${JSON.stringify(value)}));
    if (!option) throw new Error('Workspace option missing'); option.click();
  })()`);
}

async function pressEnter(client) {
  const key = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 };
  await client.send("Input.dispatchKeyEvent", { ...key, type: "keyDown", text: "\r" });
  await client.send("Input.dispatchKeyEvent", { ...key, type: "keyUp" });
}

async function applyInteraction(client, state) {
  await client.send("Page.bringToFront");
  await chooseWorkspace(client, state.scenario === "russian" ? "Семья" : "Family");
  if (state.scenario === "revoked") {
    await waitFor(client, "!document.querySelector('[data-qa=family-dashboard]') && Boolean(document.querySelector('.inex-linked-account-alert'))");
    return;
  }
  await waitFor(client, "Boolean(document.querySelector('[data-qa=family-dashboard]'))");
  if (state.scenario === "loading") return;
  await waitFor(client, state.scenario === "error"
    ? "document.querySelector('[data-qa=family-dashboard]')?.getAttribute('aria-busy') === 'false' && Boolean(document.querySelector('[data-qa=family-dashboard] [role=alert]'))"
    : "Boolean(document.querySelector('[data-qa=family-summary]'))");
  if (state.scenario === "historical") {
    await evaluate(client, "document.querySelector('[data-qa=family-month-previous]').click()");
    await waitFor(client, "location.search.includes('month=2026-03') && !document.querySelector('[data-qa=family-month-next]').disabled && Boolean(document.querySelector('[data-qa=family-summary]'))");
  } else if (state.scenario === "month-picker") {
    await evaluate(client, "document.querySelector('[data-qa=family-month-picker]').closest('.ant-picker').click()");
    await waitFor(client, "Boolean(document.querySelector('.ant-picker-cell[title=\"2026-02\"]'))");
    await evaluate(client, "document.querySelector('.ant-picker-cell[title=\"2026-02\"] .ant-picker-cell-inner').click()");
    await waitFor(client, "location.search.includes('month=2026-02') && Boolean(document.querySelector('[data-qa=family-summary]'))");
    await evaluate(client, "document.querySelector('[data-qa=family-month-next]').click()");
    await waitFor(client, "location.search.includes('month=2026-03') && Boolean(document.querySelector('[data-qa=family-summary]'))");
  } else if (state.scenario === "expense-expanded") {
    await evaluate(client, "document.querySelector('[data-qa=visual-expenses] [data-qa=distribution-expand]').focus()");
    await pressEnter(client);
    await waitFor(client, "document.querySelector('[data-qa=visual-expenses] [data-qa=distribution-expand]')?.getAttribute('aria-expanded') === 'true'");
  } else if (state.scenario === "transfer-help-keyboard" || state.scenario === "transfer-help-touch") {
    if (state.scenario === "transfer-help-keyboard") {
      await evaluate(client, "document.querySelector('[data-qa=family-transfer-info]').focus()");
      await pressEnter(client);
    } else {
      const point = await evaluate(client, `(() => {
        const { x, y, width, height } = document.querySelector('[data-qa=family-transfer-info]').getBoundingClientRect();
        return { x: x + width / 2, y: y + height / 2 };
      })()`);
      await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
      await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    }
    await waitFor(client, "Boolean(document.querySelector('[data-qa=family-transfer-note]')?.getClientRects().length)");
  } else if (state.scenario === "refresh") {
    await evaluate(client, "document.querySelector('[data-qa=family-refresh]').click()");
    await waitFor(client, "document.querySelector('[data-qa=family-dashboard]').getAttribute('aria-busy') === 'true' && !document.querySelector('[data-qa=family-summary]')");
    await waitFor(client, "document.querySelector('[data-qa=family-dashboard]').getAttribute('aria-busy') === 'false' && Boolean(document.querySelector('[data-qa=family-summary]'))");
  } else if (state.scenario === "self" || state.scenario === "individual") {
    await chooseWorkspace(client, state.scenario === "self" ? "My data" : "Anna");
    await waitFor(client, "!document.querySelector('[data-qa=family-dashboard]') && Boolean(document.querySelector('[data-qa=visual-money]'))");
  } else if (state.scenario === "route-reset") {
    await evaluate(client, "document.querySelector('.r-bottom-nav__item:nth-child(3)').click()");
    await waitFor(client, "location.pathname === '/accounts'");
    await evaluate(client, "document.querySelector('.r-bottom-nav__item:first-child').click()");
    await waitFor(client, "location.pathname === '/dashboard' && !document.querySelector('[data-qa=family-dashboard]') && Boolean(document.querySelector('[data-qa=visual-money]'))");
  }
  await wait(100);
}

async function collectMetrics(client, state) {
  await evaluate(client, "window.scrollTo(0, document.documentElement.scrollHeight)");
  await wait(100);
  const metrics = await evaluate(client, `(() => {
    const node = (qa, root = document) => root?.querySelector('[data-qa="' + qa + '"]');
    const bounds = (element) => element?.getBoundingClientRect();
    const visible = (element) => Boolean(bounds(element)?.width);
    const nav = document.querySelector('.r-bottom-nav');
    const rect = bounds(nav);
    const style = nav ? getComputedStyle(nav) : null;
    const bottomNavVisible = Boolean(nav && style.display !== 'none' && rect.height > 0);
    const family = node('family-dashboard');
    const summary = node('family-summary');
    const balanceDate = node('family-balance-date');
    const expense = node('visual-expenses', family);
    const income = node('visual-income', family);
    const expenseBounds = bounds(expense);
    const incomeBounds = bounds(income);
    const expenseChartBounds = bounds(expense?.querySelector('.visual-dashboard-donut__chart'));
    const expenseLegendBounds = bounds(expense?.querySelector('.visual-dashboard-legend'));
    const distributionsSideBySide = Boolean(expense && income && Math.abs(expenseBounds.top - incomeBounds.top) < 2);
    const expenseShare = distributionsSideBySide ? expenseBounds.width / (expenseBounds.width + incomeBounds.width) : null;
    const legend = (panel) => [...(panel?.querySelectorAll('[data-distribution-key]') ?? [])].map((row) => ({
      key: row.dataset.distributionKey,
      category: row.querySelector('.visual-dashboard-legend__name')?.textContent,
      owner: row.querySelector('.visual-dashboard-legend__participant')?.textContent,
      share: row.querySelector('.visual-dashboard-legend__percentage')?.textContent,
      amount: row.querySelector('.visual-dashboard-legend__amount [role=text]')?.getAttribute('aria-label'),
    }));
    const participants = node('family-participants');
    const table = participants?.querySelector('table');
    const tableContainer = table?.parentElement;
    const tableVisible = visible(table);
    const tableHeadings = tableVisible ? [...table.querySelectorAll('thead th')].map((cell) => cell.textContent.trim()) : [];
    const tableScrolls = tableVisible && tableContainer.scrollWidth > tableContainer.clientWidth + 1
      && ['auto', 'scroll'].includes(getComputedStyle(tableContainer).overflowX);
    let metricLabelsStayVisible = null;
    if (tableScrolls) {
      tableContainer.scrollLeft = tableContainer.scrollWidth;
      metricLabelsStayVisible = [...table.querySelectorAll('tbody th')].every((cell) =>
        Math.abs(bounds(cell).left - bounds(tableContainer).left) < 2);
      tableContainer.scrollLeft = 0;
    }
    const memberCards = [...(participants?.querySelectorAll('.family-dashboard-member') ?? [])].filter(visible);
    const participantText = tableVisible ? table.textContent : memberCards.map((card) => card.textContent).join(' ');
    const content = family ?? document.querySelector('.visual-dashboard-workspace');
    const totals = Object.fromEntries(['balance', 'income', 'expenses', 'surplus'].map((key) => {
      const amount = node('family-' + key + '-total');
      return [key, amount?.getAttribute('aria-label') ?? amount?.textContent ?? null];
    }));
    return {
      hasHorizontalOverflow: document.documentElement.scrollWidth > innerWidth + 1,
      bottomNavVisible,
      bottomNavOccludesLastContent: Boolean(bottomNavVisible && content && bounds(content).bottom > rect.top + 1),
      familyVisible: Boolean(family), loading: family?.getAttribute('aria-busy') === 'true',
      summaryVisible: visible(summary),
      totals,
      balanceAvailable: Boolean(totals.balance),
      flowAvailable: Boolean(totals.income),
      balanceScope: balanceDate?.getAttribute('title') ?? balanceDate?.textContent ?? '',
      expenseChartVisible: Boolean(expense?.querySelector('.recharts-sector')),
      expenseChartAlongsideLegend: Boolean(expenseChartBounds && expenseLegendBounds && expenseChartBounds.right <= expenseLegendBounds.left + 1),
      expenseShare,
      independentDistributionHeights: !distributionsSideBySide || Math.abs(expenseBounds.height - incomeBounds.height) > 2,
      incomeStackSegments: node('visual-income-stack', income)?.children.length ?? 0,
      incomeDonutVisible: Boolean(income?.querySelector('.recharts-sector')),
      repeatedIncomeTotal: Boolean(node('visual-income-total', income)),
      expenseLegend: legend(expense),
      incomeLegend: legend(income),
      tableVisible,
      tableHeadings,
      tableRows: tableVisible ? table.querySelectorAll('tbody tr').length : 0,
      tableScrolls,
      metricLabelsStayVisible,
      mobileMemberCards: memberCards.length,
      participantText,
      transferNoteVisible: visible(node('family-transfer-note')),
      mutationCount: family?.querySelectorAll('a[href*="/transactions"]').length ?? 0,
      selectedWorkspace: document.querySelector('.inex-linked-account-select .ant-select-selection-item')?.textContent ?? '',
      pageText: document.body.innerText,
    };
  })()`);
  return { name: state.name, page: "family-dashboard", route: "/dashboard", dataMode: "fixture", screenshot: state.screenshot, scenario: state.scenario, viewport: state.viewport, ...metrics };
}

function collectAdditionalFailures(results) {
  const failures = [];
  for (const state of results) {
    const returnedToPersonal = ["self", "individual", "route-reset", "revoked"].includes(state.scenario);
    if (returnedToPersonal) {
      if (state.familyVisible) failures.push(`${state.name}: family context was not cleared`);
      if (state.scenario !== "individual" && state.selectedWorkspace && state.selectedWorkspace !== "My data") failures.push(`${state.name}: expected personal workspace`);
      continue;
    }
    if (!state.familyVisible) failures.push(`${state.name}: family dashboard missing`);
    if (state.scenario === "loading") {
      if (!state.loading || state.balanceAvailable) failures.push(`${state.name}: loading displayed stale values`);
      continue;
    }
    if (state.scenario === "error") {
      if (state.summaryVisible || state.balanceAvailable) failures.push(`${state.name}: error displayed stale values`);
      continue;
    }
    const month = ["historical", "month-picker"].includes(state.scenario) ? 3 : 4;
    const expected = familyFixture(state.scenario, month);
    const locale = state.scenario === "russian" ? "ru" : "en";
    const amountFormatter = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const shareFormatter = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
    const normalizeSpaces = (value) => value?.replace(/\s+/g, " ").trim();
    const formattedAmount = (value) => normalizeSpaces(amountFormatter.format(Math.abs(value)));
    if (!state.summaryVisible || Object.entries(state.totals).some(([key, amount]) => {
      const value = expected.totals[key];
      return value == null ? amount !== null : !normalizeSpaces(amount)?.includes(formattedAmount(value)) || !amount.includes(expected.currency);
    })) failures.push(`${state.name}: summary values or reporting currency differ from fixture`);
    if (expected.totals.surplus < 0 && !/[-−]/.test(state.totals.surplus ?? "")) failures.push(`${state.name}: negative result lost its sign`);
    const familyTotalLabel = locale === "ru" ? "Всего" : "Family total";
    if (state.viewport.width <= 390 && (state.tableVisible || state.mobileMemberCards !== expected.participants.length + 1)) {
      failures.push(`${state.name}: expected compact member and family total cards`);
    } else if (state.viewport.width >= 768 && (!state.tableVisible || state.tableHeadings.length !== expected.participants.length + 2 || state.tableRows !== 4)) {
      failures.push(`${state.name}: expected a comparison table with four metric rows and a total column`);
    }
    if (expected.participants.some(({ username }) => !state.participantText.includes(username))
      || !state.participantText.includes(familyTotalLabel)) failures.push(`${state.name}: family identities or family total missing`);
    if (state.scenario === "many-members" && state.viewport.width === 1024 && (!state.tableScrolls || !state.metricLabelsStayVisible)) {
      failures.push(`${state.name}: large family table should scroll internally and keep row labels visible`);
    }
    if (state.mutationCount) failures.push(`${state.name}: mixed-owner navigation exposed`);
    if (state.scenario === "west" && !state.balanceScope.includes('Apr 30, 2026')) failures.push(`${state.name}: UTC balance date shifted in local timezone`);
    if (state.scenario === "month-boundary" && !state.requestLog.some((route) => route.startsWith('GET /reports/family?') && route.includes('month=4'))) failures.push(`${state.name}: family requested a future UTC month`);
    if (state.scenario === "balance-missing" && (state.balanceAvailable || !state.flowAvailable)) failures.push(`${state.name}: balance completeness not independent`);
    if (state.scenario === "flow-missing" && (!state.balanceAvailable || state.flowAvailable)) failures.push(`${state.name}: cash-flow completeness not independent`);
    if (Boolean(expected.expenseCategories?.length) !== state.expenseChartVisible) failures.push(`${state.name}: expense donut and fixture disagree`);
    if (state.incomeDonutVisible || state.repeatedIncomeTotal || state.incomeStackSegments !== (expected.incomeCategories?.length ?? 0)) {
      failures.push(`${state.name}: expected only an income stack with one segment per category`);
    }
    const expectedExpenseRows = state.scenario === "expense-expanded" ? expected.expenseCategories : expected.expenseCategories?.slice(0, 8);
    for (const [actual, categories, total, kind] of [
      [state.expenseLegend, expectedExpenseRows ?? [], expected.totals.expenses, "expense"],
      [state.incomeLegend, expected.incomeCategories ?? [], expected.totals.income, "income"],
    ]) {
      if (actual.length !== categories.length || actual.some((row, index) => {
        const category = categories[index];
        const share = category.amount / total;
        const formattedShare = normalizeSpaces(shareFormatter.format(Math.max(share, 0.001)));
        return row.key !== `${category.userId}:${category.categoryId}`
          || !row.category?.includes(category.path) || !row.owner?.includes(category.username)
          || !normalizeSpaces(row.amount)?.includes(formattedAmount(category.amount))
          || !normalizeSpaces(row.share)?.includes(formattedShare) || (share < 0.001 && !row.share.includes("<"));
      })) failures.push(`${state.name}: ${kind} legend lost category identity, owner, amount, share or order`);
    }
    if (state.scenario === "populated" && state.viewport.width >= 1280
      && (!state.expenseChartAlongsideLegend || !(state.expenseShare >= 0.6 && state.expenseShare <= 0.7) || !state.independentDistributionHeights)) {
      failures.push(`${state.name}: expected a wider expense card with an adjacent legend and independent heights`);
    }
    if (state.viewport.width <= 768 && state.expenseShare !== null) failures.push(`${state.name}: expected stacked distribution cards`);
    if (state.transferNoteVisible !== state.scenario.startsWith("transfer-help-")) failures.push(`${state.name}: transfer help visibility differs from the requested state`);
    if (state.scenario === "refresh" && state.requestLog.filter((request) => request.startsWith("GET /reports/family?")).length !== 2) {
      failures.push(`${state.name}: manual refresh expected exactly one extra family statistics read`);
    }
  }
  return failures;
}

export const visualQaConfig = {
  clientRoot, repoRoot, outputDir, defaultPort: 53147,
  fixture: dashboardFixture, states, createApiHandler, collectAdditionalFailures,
  runState: (args) => runBrowserState({
    ...args, routePath: args.state.routePath ?? "/dashboard",
    initScript: fixedDateInitScript(args.state.fixedNow ?? fixedNow, args.state.scenario === "russian" ? "ru" : "en"),
    waitForReady: (client) => waitFor(client, "Boolean(document.querySelector('.inex-linked-account-select')) && Boolean(document.querySelector('[data-qa=visual-money]'))"),
    applyInteraction, collectMetrics,
  }),
  buildSummary: ({ stateResults, requestLog, unhandledApiRequests, failures }) => ({
    generatedAt: new Date().toISOString(), page: "family-dashboard", dataMode: "fixture",
    harness: { runner: "Node CDP headless browser", viteMode: "test", realBackendCalled: false, fixedNow, apiIsolation: "All API requests fulfilled with synthetic fixtures; unhandled calls fail." },
    screenshots: stateResults.map((state) => state.screenshot), apiRequests: requestLog, unhandledApiRequests,
    states: stateResults, checks: buildCommonChecks(stateResults, failures, unhandledApiRequests),
  }),
  label: "Family Dashboard", userDataPrefix: "inex-family-dashboard-visual-qa",
};
runVisualQaScript(import.meta.url, visualQaConfig);
