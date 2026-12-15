import path from "node:path";
import { clientRoot, repoRoot, dashboardFixture, createDashboardFixtureApiHandler } from "./dashboard-fixture.mjs";
import {
  buildCommonChecks, evaluate, fixedDateInitScript, jsonResponse, runBrowserState, runVisualQaScript, waitFor,
} from "./harness.mjs";

const route = "/dashboard/family-categories";
const outputDir = path.join(repoRoot, "docs/implementation/visual-qa/family-report-categories");
const fixedNow = "2026-04-30T12:00:00.000Z";
const states = [
  ...[1440, 1024, 390, 360].map((width) => ({ name: `list-${width}`, scenario: "list", width })),
  { name: "edit-1440", scenario: "edit", width: 1440 },
  { name: "picker-390", scenario: "picker", width: 390 },
  { name: "branch-390", scenario: "branch", width: 390 },
  { name: "edit-ru-360", scenario: "russian", width: 360 },
].map((state) => ({
  ...state, viewport: { width: state.width, height: state.width >= 1024 ? 1000 : 900 },
  screenshot: `${state.name}.png`,
}));

function configuration(ru) {
  const source = (id, name, overrides = {}) => ({
    id, name, path: name, parentId: null, isActive: true, hasIncome: false, hasExpense: true,
    explicitFamilyCategoryId: null, effectiveFamilyCategoryId: null, inheritedFromCategoryId: null, ...overrides,
  });
  const shopping = ru ? "Покупки и повседневные расходы" : "Shopping";
  const groceries = ru ? "Продукты и товары для дома" : "Groceries";
  const copy = {
    master: ru ? "Артём" : "QA",
    linked: ru ? "Анна — участник семьи с длинным именем" : "Anna",
    household: ru ? "Повседневные семейные покупки" : "Household shopping",
    income: ru ? "Доход от основной работы" : "Salary",
  };
  return {
    categories: [
      { id: 21, revision: "fixture-expense", name: copy.household, type: 2, sortOrder: 0, isActive: true, mappings: [
        { sourceUserId: 1, sourceCategoryId: 11, includeDescendants: false },
        { sourceUserId: 2, sourceCategoryId: 12, includeDescendants: true },
      ] },
      { id: 22, revision: "fixture-income", name: copy.income, type: 1, sortOrder: 1, isActive: false, mappings: [] },
    ],
    participants: [
      { userId: 1, username: copy.master, isMaster: true, categories: [
        source(11, ru ? "Супермаркет" : "Supermarket", { explicitFamilyCategoryId: 21, effectiveFamilyCategoryId: 21 }),
      ] },
      { userId: 2, username: copy.linked, isMaster: false, categories: [
        source(12, shopping, { explicitFamilyCategoryId: 21, effectiveFamilyCategoryId: 21 }),
        source(13, groceries, { path: `${shopping} → ${groceries}`, parentId: 12, effectiveFamilyCategoryId: 21, inheritedFromCategoryId: 12 }),
        source(14, ru ? "Аптеки и медицинские услуги" : "Pharmacy"),
        source(15, copy.income, { hasIncome: true, hasExpense: false, isActive: false }),
      ] },
    ],
    coverage: { mappedCount: 3, totalCount: 5 },
  };
}

function createApiHandler(fixture, log, unhandled, scenarioRef) {
  const fallback = createDashboardFixtureApiHandler(fixture, log, unhandled, scenarioRef);
  return async (event, client) => {
    const url = new URL(event.request.url);
    const ru = scenarioRef.current === "russian";
    const data = configuration(ru);
    let response;
    if (url.pathname === "/api/auth/link-state") {
      response = jsonResponse({ state: "master", masterAccount: null, linkedAccounts: [
        { id: 2, username: data.participants[1].username, baseCurrency: "USD", email: null },
      ] });
    } else if (url.pathname === "/api/auth/me") {
      response = jsonResponse({ id: 1, username: data.participants[0].username, currencyId: 1, languageCode: ru ? "ru" : "en" });
    } else if (url.pathname === "/api/family-report-categories" && event.request.method === "GET") {
      response = jsonResponse(data);
    } else if (url.pathname === "/api/reports/family" && event.request.method === "GET") {
      const totals = { balance: 0, income: 0, expenses: 0, surplus: 0, balanceComplete: true, cashFlowComplete: true };
      response = jsonResponse({
        year: 2026, month: 4, currency: "USD", balanceDate: "2026-04-30T00:00:00Z",
        totals, incomeCategories: [], expenseCategories: [], missingRates: [],
        participants: data.participants.map(({ userId, username, isMaster }) => ({ userId, username, isMaster, totals })),
      });
    }
    if (!response) return fallback(event, client);
    log.push(`${event.request.method} ${url.pathname.replace("/api", "")}`);
    await client.send("Fetch.fulfillRequest", { requestId: event.requestId, ...response });
  };
}

async function clickText(client, selector, text) {
  const element = `[...document.querySelectorAll(${JSON.stringify(selector)})].find(node => node.textContent.trim() === ${JSON.stringify(text)})`;
  await waitFor(client, `Boolean(${element})`);
  await evaluate(client, `(${element}).click()`);
}

function openSelect(client, id) {
  return evaluate(client, `document.getElementById(${JSON.stringify(id)}).closest('.ant-select')
    .querySelector('.ant-select-selector').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))`);
}

async function applyInteraction(client, state) {
  if (state.name === "list-1440") {
    await clickText(client, ".family-category-header-actions button", "Family");
    await waitFor(client, "Boolean(document.querySelector('[data-qa=family-dashboard]'))");
    await clickText(client, ".family-dashboard-header button", "Family categories");
    await waitFor(client, "document.querySelectorAll('.family-category-workspace tbody tr').length === 2");
  }
  await evaluate(client, "document.querySelector('.family-category-coverage details').open = true");
  if (state.scenario === "list") return;
  if (state.scenario === "picker" || state.scenario === "branch") {
    await clickText(client, "button", "Add family category");
    await clickText(client, "button", "Add categories");
    await openSelect(client, "family-mapping-participant");
    await clickText(client, ".ant-select-item-option-content", "Anna");
    await openSelect(client, "family-mapping-source");
    await waitFor(client, "document.querySelector('.ant-select-tree-list')?.innerText.includes('Shopping')");
    await evaluate(client, "document.getElementById('family-mapping-source').focus()");
    const search = state.scenario === "branch" ? "Shopping → Groceries" : "Groceries";
    await client.send("Input.insertText", { text: search });
    await waitFor(client, `document.getElementById('family-mapping-source').value === ${JSON.stringify(search)}`);
    await waitFor(client, "[...document.querySelectorAll('.ant-select-tree-title')].some(title => title.innerText.includes('Covered by a parent'))");
    if (state.scenario === "branch") {
      await evaluate(client, `[...document.querySelectorAll('.ant-select-tree-title')]
        .find(node => node.innerText.includes('Groceries')).closest('.ant-select-tree-treenode')
        .querySelector('.ant-select-tree-checkbox').click()`);
      await evaluate(client, "document.querySelector('[aria-labelledby] .family-category-picker-actions input').click()");
      await clickText(client, "button", "Add selected");
      await waitFor(client, "document.querySelector('.family-category-mapping input')?.checked === true");
      await evaluate(client, `(() => {
        document.getElementById('family-mapping-source').blur();
        document.querySelector('.family-category-mapping').scrollIntoView({ block: 'center' });
      })()`);
    }
    return;
  }
  await clickText(client, ".family-category-row-button", configuration(state.scenario === "russian").categories[0].name);
  await waitFor(client, "document.querySelectorAll('.family-category-mapping').length === 2");
}

async function collectMetrics(client, state) {
  const metrics = await evaluate(client, `(() => {
    const viewportWidth = document.documentElement.clientWidth;
    const drawer = document.querySelector('.ant-drawer-content-wrapper')?.getBoundingClientRect();
    const nav = document.querySelector('.r-bottom-nav');
    const navBounds = nav?.getBoundingClientRect();
    const content = document.querySelector('.family-category-workspace');
    const pageBottom = content?.getBoundingClientRect().bottom + scrollY;
    const footer = document.querySelector('.form-drawer-footer');
    return {
      hasHorizontalOverflow: document.documentElement.scrollWidth > viewportWidth + 1,
      bottomNavVisible: Boolean(navBounds?.height && navBounds?.width),
      bottomNavOccludesLastContent: navBounds?.height ? pageBottom > document.documentElement.scrollHeight - navBounds.height + 1 : false,
      drawerOpen: Boolean(drawer?.width),
      drawerFits: !drawer || (drawer.left >= -1 && drawer.right <= viewportWidth + 1 && drawer.width <= 460),
      footerFits: !footer || footer.scrollWidth <= footer.clientWidth + 1,
      rows: content?.querySelectorAll('tbody tr').length,
      mappingRows: document.querySelectorAll('.family-category-mapping').length,
      branchSelected: document.querySelector('.family-category-mapping input')?.checked ?? false,
      coverageVisible: content?.innerText.includes(${JSON.stringify(state.scenario === "russian" ? "Сопоставлено 3 из 5" : "Mapped 3 of 5")}),
      inheritedVisible: document.querySelector('.ant-select-tree-list')?.innerText.includes('Covered by a parent') ?? false,
    };
  })()`);
  return { name: state.name, page: "family-report-categories", route, dataMode: "fixture", screenshot: state.screenshot,
    scenario: state.scenario, viewport: state.viewport, ...metrics };
}

export const visualQaConfig = {
  clientRoot, repoRoot, outputDir, defaultPort: 53147, states,
  fixture: dashboardFixture, label: "Family report categories", userDataPrefix: "inex-family-report-categories-qa",
  createApiHandler,
  runState: (args) => runBrowserState({
    ...args, routePath: route, initScript: fixedDateInitScript(fixedNow, args.state.scenario === "russian" ? "ru" : "en"),
    waitForReady: (client) => waitFor(client, "document.querySelectorAll('.family-category-workspace tbody tr').length === 2"),
    applyInteraction, collectMetrics,
  }),
  collectAdditionalFailures: (results) => results.flatMap((state) => {
    const isEdit = state.scenario === "edit" || state.scenario === "russian";
    return state.rows !== 2 || !state.coverageVisible || !state.drawerFits || !state.footerFits
      || state.drawerOpen !== (state.scenario !== "list") || (isEdit && state.mappingRows !== 2)
      || (state.scenario === "picker" && !state.inheritedVisible) || (state.scenario === "branch" && !state.branchSelected)
      ? [`${state.name}: category list, coverage, or editor did not match the fixture`] : [];
  }),
  buildSummary: ({ stateResults, requestLog, unhandledApiRequests, failures }) => ({
    generatedAt: new Date().toISOString(), page: "family-report-categories", dataMode: "fixture",
    harness: { runner: "Node CDP headless browser", viteMode: "test", realBackendCalled: false, fixedNow },
    screenshots: stateResults.map((state) => state.screenshot), states: stateResults,
    apiRequests: requestLog, unhandledApiRequests, checks: buildCommonChecks(stateResults, failures, unhandledApiRequests),
  }),
};

runVisualQaScript(import.meta.url, visualQaConfig);
