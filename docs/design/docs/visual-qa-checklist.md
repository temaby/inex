# InEx Visual QA Checklist

Generated: 2026-06-14
Executed by: Codex for Artiom
App version / commit: 89ed8d8
Design guide reference: docs/design/docs/design-implementation-guide.md Section 14

## Legend

- PASS - no blocking visual failure observed.
- FAIL - see notes column for failure description.
- EXCEPTION - accepted known issue with owner-visible rationale.
- SKIPPED - state unavailable or not executed.
- N/A - viewport is not required for this row.

Blocking visual failures are overlap, clipped button text, page-level horizontal overflow, bottom-nav occlusion, chart blankness, and long-label or long-amount overflow.

## QA Commands / Screenshot Capture

Run from `inex/ClientApp` unless noted.

```powershell
# Repo root preflight
powershell -ExecutionPolicy Bypass -File scripts\doctor.ps1 -Ui

# Baseline build before QA
npm run build

# Fixture visual QA harness
npm run visual-qa:transactions
npm run visual-qa:accounts
npm run visual-qa:categories
npm run visual-qa:budgets
npm run visual-qa:hero-consistency
npm run visual-qa:dashboard
npm run visual-qa:visual-dashboard
npm run visual-qa:reports
npm run visual-qa:profile
npm run visual-qa:auth

# Final verification after documentation updates
npm run build
npm run lint
```

- Browser/tool used: committed Node/CDP headless browser fixture harness plus contact-sheet visual inspection.
- Local URL: isolated Vite test server started by each harness command.
- Locale baseline: English for parity; Russian only for long-label stress rows.
- Data mode per row: fixture.
- Viewports captured: 1440px, 1024px, 390px, 360px.
- Screenshot output folder: docs/implementation/visual-qa/{area}/.
- Harness isolation: each current `qa-summary.json` reports `checks.hasFailures=false`, `harness.realBackendCalled=false`, and `unhandledApiRequests=[]`.
- Cross-page top-section check: `visual-qa:hero-consistency` captures Transactions, Accounts, Categories, Budgets, and Dashboard at 1440px and 390px, verifies shared hero selectors and the Dashboard position panel, blocks retired copy from returning, rejects repeated Budgets rollup currency before `/`, and requires the Categories previous-period `Change from ...` row with no standalone `MoM` label.
- Accounts grouped-list check: `visual-qa:accounts` rejects currency-group share bars outside the hero distribution section while preserving the hero distribution bar and legend.
- Notes for Windows/macOS/Linux differences: Vite/esbuild and the CDP harness may need permission to spawn child processes and a Chromium-family browser. If auto-detection fails, set `CHROME_PATH` or `EDGE_PATH`.

## Evidence Summary

### Accounts shares and Dashboard money card — 2026-11-23

Data mode **fixture**. All 27 Accounts states passed at 1440, 1024, 390, and 360px. `populated-1440.png` and `populated-ru-360.png` show matching group and legend shares. `incomplete-rate-360.png` shows the All scope with a muted bar, a missing-rate explanation, and the archived account's native EUR balance. [Accounts fixture harness](../../../inex/ClientApp/visual-qa/accounts.mjs)

All 11 focused Visual Dashboard states passed across the same widths. The money card header has no icon, and the account bar, selection details, favorites, and navigation remain usable. The full 94-state run reported four viewport assertions that reproduced on baseline `a2aee86` in the same browser. These are `month-picker-open-360`, `wallet-tiny-selected-360`, `single-parent-1440-800`, and `linked-russian-1440-900`. Recheck these assertions against the baseline on the same browser when comparing future captures. [Visual Dashboard fixture harness](../../../inex/ClientApp/visual-qa/visual-dashboard.mjs)

### Mobile transaction account/category pickers — 2026-11-06

Data mode: **fixture**. Dedicated QA covers 17 states at 1440/1024/390/360px: account/category selection, nested children, Russian labels, long lists, mouse/touch scrolling, open-popup drawer scrolling, income/transfer creation, editing, and budget multiple selection. Every API request is intercepted. All 17 states PASS, including Tab/Escape dismissal, focus, popup attachment, and viewport bounds.

Run `node visual-qa/mobile-transaction-pickers.mjs` from `inex/ClientApp`. This dedicated output preserves page baselines; the full-suite freshness verifier is not applicable.

| Scope | Evidence | Result |
| --- | --- | --- |
| Account popup and long labels | [390px](../../implementation/visual-qa/mobile-transaction-pickers/account-390.png), [Russian 360px](../../implementation/visual-qa/mobile-transaction-pickers/account-ru-360.png) | PASS: anchored popup, selection, scrolling, wrapped labels |
| Nested categories | [1024px](../../implementation/visual-qa/mobile-transaction-pickers/category-1024.png), [360px](../../implementation/visual-qa/mobile-transaction-pickers/category-360.png) | PASS: inline children and lower-category selection |
| Drawer scrolling | [Account](../../implementation/visual-qa/mobile-transaction-pickers/account-scrolled-360.png), [Category](../../implementation/visual-qa/mobile-transaction-pickers/category-scrolled-360.png) | PASS: open popup stays attached and bounded |
| Shared consumers | [Edit](../../implementation/visual-qa/mobile-transaction-pickers/edit-category-360.png), [Budget](../../implementation/visual-qa/mobile-transaction-pickers/budget-multiple-360.png) | PASS: selection, deselection, keyboard dismissal |

See [measured checks](../../implementation/visual-qa/mobile-transaction-pickers/qa-summary.json). Screenshots were inspected for anchoring, wrapping, nested rows, and clipping.

### Visual dashboard monthly history — 2026-11-05

Data mode: **fixture**. All 87 visual dashboard states and 17 classic dashboard states pass. Every API request is intercepted; no real backend or exchange-rate provider is called. Page-specific harnesses were used, so the full-suite freshness verifier was not applicable.

| Scope | Evidence | Result |
| --- | --- | --- |
| Historical reports and current balances | [1440px](../../implementation/visual-qa/visual-dashboard/month-history-1440.png), [1024px](../../implementation/visual-qa/visual-dashboard/month-history-1024.png), [390px](../../implementation/visual-qa/visual-dashboard/month-history-390.png) | PASS: historical FX produces expenses 200 and income 500; current balances remain 33,465 using separate current-period FX |
| Russian and narrow layout | [Russian 360px](../../implementation/visual-qa/visual-dashboard/month-russian-360.png), [English 360px](../../implementation/visual-qa/visual-dashboard/month-history-360.png) | PASS: localized controls wrap without overlap or horizontal overflow; balances explicitly say Now / Сейчас |
| Calendar, reset and browser history | [Open picker](../../implementation/visual-qa/visual-dashboard/month-picker-open-360.png), [selected month](../../implementation/visual-qa/visual-dashboard/month-picker-390.png), [current reset](../../implementation/visual-qa/visual-dashboard/month-reset-390.png), [reload and Back](../../implementation/visual-qa/visual-dashboard/month-back-refresh-1024.png) | PASS: month/year selection, future-month blocking, URL restoration and unrelated query preservation |
| Empty, missing rates and linked scope | [Empty](../../implementation/visual-qa/visual-dashboard/month-empty-390.png), [missing historical rates](../../implementation/visual-qa/visual-dashboard/month-missing-390.png), [linked](../../implementation/visual-qa/visual-dashboard/month-linked-390.png) | PASS: complete-or-unavailable reporting, current balances remain usable, linked workspace scope preserved |

Final build/typecheck and lint pass. Full frontend regression suite passed 353 tests; the final affected suites passed another 96 tests after minimum-date hardening. Three independent review passes found no confirmed actionable defects.

### Visual Dashboard account distribution and favorites — 2026-10-25

Data mode: **fixture**. All 55 Visual Dashboard states, including a focus-only tooltip, and 17 Classic Dashboard states pass; API requests are intercepted and no backend or exchange-rate provider is called. The Visual balance query now includes all active accounts in the selected workspace, while its native list contains at most five explicitly favorite accounts. Classic retains its existing scope.

| Scope | Evidence | Result |
| --- | --- | --- |
| Five favorites and compact desktop | [1440×800](../../implementation/visual-qa/visual-dashboard/compact-1440-800.png), [1024px](../../implementation/visual-qa/visual-dashboard/populated-1024.png), [360px](../../implementation/visual-qa/visual-dashboard/populated-360.png) | PASS: five stable favorites, native currencies, no viewport or horizontal overflow |
| Non-favorite selection and localized details | [Desktop](../../implementation/visual-qa/visual-dashboard/wallet-selected-1440.png), [mobile](../../implementation/visual-qa/visual-dashboard/wallet-selected-360.png), [Russian](../../implementation/visual-qa/visual-dashboard/wallet-selected-russian-360.png) | PASS: separate persistent details preserve favorite membership and color mapping |
| Hover, tiny share and clearing | [Tooltip](../../implementation/visual-qa/visual-dashboard/wallet-hover-1440.png), [tiny selectable balance](../../implementation/visual-qa/visual-dashboard/wallet-tiny-selected-360.png), [cleared](../../implementation/visual-qa/visual-dashboard/wallet-cleared-390.png) | PASS: named native/converted amounts, explicit currency codes, consistent positive denominator, alternative touch target |
| Empty or fewer favorites | [No favorites](../../implementation/visual-qa/visual-dashboard/report-only-1440.png), [mobile](../../implementation/visual-qa/visual-dashboard/report-only-390.png), [two favorites](../../implementation/visual-qa/visual-dashboard/two-favorites-390.png) | PASS: total and all-account chart remain independent of favorites, management link available |
| Debt, zero and unavailable rates | [Mixed debt](../../implementation/visual-qa/visual-dashboard/negative-wallet-390.png), [debt only](../../implementation/visual-qa/visual-dashboard/debt-wallets-390.png), [zero](../../implementation/visual-qa/visual-dashboard/zero-wallets-390.png), [missing rates](../../implementation/visual-qa/visual-dashboard/missing-rate-390.png) | PASS: debt remains in net total, positive shares exclude debt/zero, incomplete conversions hide chart but preserve native favorites |

Build/typecheck and lint pass; the full frontend suite passed 321 tests, followed by 54 passing Dashboard regressions after review patches. Canonical `visual-qa:verify` reports seven unrelated summaries older than 24 hours; both Dashboard summaries pass. Windows browser-profile cleanup reports a non-blocking temporary-directory warning after successful captures. Earlier dashboard evidence below is historical.

### Visual dashboard income distribution — 2026-10-25

The current visual composition has four cards: expenses on the left, compact wallets and income stacked on the right, and the monthly comparison below. The smaller cards sit side by side at tablet widths and fill one column on phones. Data mode: **fixture**; no real backend or provider calls.

| Scope | Evidence | Result |
| --- | --- | --- |
| Desktop, tablet, mobile, narrow mobile | [1440px](../../implementation/visual-qa/visual-dashboard/populated-1440.png), [1024px](../../implementation/visual-qa/visual-dashboard/populated-1024.png), [390px](../../implementation/visual-qa/visual-dashboard/populated-390.png), [360px](../../implementation/visual-qa/visual-dashboard/populated-360.png) | Full-width phone cards, compact readable legends, proportional charts, one period label |
| Income adaptations | [Two](../../implementation/visual-qa/visual-dashboard/income-two-390.png), [four](../../implementation/visual-qa/visual-dashboard/income-four-390.png), [single parent](../../implementation/visual-qa/visual-dashboard/income-single-parent-390.png), [children](../../implementation/visual-qa/visual-dashboard/income-children-1440.png), [Other expanded](../../implementation/visual-qa/visual-dashboard/income-other-390.png), [tiny segment](../../implementation/visual-qa/visual-dashboard/income-tiny-390.png) | Single category uses a summary; child drill-down and underlying Other values remain accessible; tiny positive shares use <0.1% and exact segment geometry |
| Russian and long amounts | [Russian](../../implementation/visual-qa/visual-dashboard/russian-390.png), [long amounts](../../implementation/visual-qa/visual-dashboard/long-amounts-russian-360.png) | Localized text and amounts wrap within cards |

Result: **PASS**, all 28 visual states and all 17 Classic Dashboard states. Build/typecheck, lint, and all 294 frontend tests pass. No page overflow, blank charts, hidden-account disclosure, unhandled API requests, or final-content navigation occlusion. The canonical verifier fails only on seven unrelated stale summaries; both dashboard summaries pass.

The earlier three-card evidence below is historical. Financial inputs, the Classic Dashboard, and the feature flag are unchanged. The existing fixture's independently authored category rows and summary values differ; see [implementation notes](../../implementation/spec-visual-dashboard-income-distribution.md) for the preserved inputs and validation details.

### Alternative visual dashboard — 2026-10-25

Follow-up: personalized headings (“Мои расходы”, “Мои деньги”; EN equivalents) and replaced expense donut/legend greens with coral, amber, rose and lavender/blue. Account colors retain their existing mapping. Re-ran all 22 visual-dashboard fixture states and inspected desktop and Russian mobile captures: PASS. Settings persistence capture now reloads through full navigation to the current URL to avoid a recurring CDP `Page.reload` stall.

Data mode: **fixture**. `visual-qa:visual-dashboard` passes 22 states, `visual-qa:dashboard` passes all 17 classic states, and `visual-qa:profile` passes all 8 Settings states. All API calls are intercepted; no real backend or exchange-rate providers were called.

| Scope | Evidence | Result |
| --- | --- | --- |
| New composition, 1440 / 1024 / 390 / 360px | [Desktop](../../implementation/visual-qa/visual-dashboard/populated-1440.png), [tablet](../../implementation/visual-qa/visual-dashboard/populated-1024.png), [mobile](../../implementation/visual-qa/visual-dashboard/populated-390.png), [narrow mobile](../../implementation/visual-qa/visual-dashboard/populated-360.png) | PASS: three cards, readable donut/legend/flow, no overflow, blank charts or final-content navigation occlusion |
| Russian and long amounts | [Russian](../../implementation/visual-qa/visual-dashboard/russian-390.png), [long amounts](../../implementation/visual-qa/visual-dashboard/long-amounts-russian-360.png) | PASS: labels and original currencies remain readable |
| Error and incomplete data | [Missing rates](../../implementation/visual-qa/visual-dashboard/missing-rate-390.png), [account error](../../implementation/visual-qa/visual-dashboard/accounts-error-390.png) | PASS: incomplete totals unavailable; failed scope never appears as zero activity |
| Negative wallet outside preview | [Negative wallet](../../implementation/visual-qa/visual-dashboard/negative-late-wallet-390.png) | PASS: no misleading shares, direct full-account details link |
| Flag and existing experience | [Settings](../../implementation/visual-qa/profile/populated-390.png), [persisted visual view](../../implementation/visual-qa/visual-dashboard/settings-switch-390.png), [classic default](../../implementation/visual-qa/visual-dashboard/classic-default-1440.png) | PASS: user-scoped local switch, reload persistence, classic default preserved |

The new harness is included in `visual-qa:all` and `visual-qa:verify`. Canonical verification currently fails only because seven unrelated summaries are older than 24 hours; Dashboard, Visual Dashboard and Profile summaries pass. Existing below-baseline results remain historical evidence.

| Area | Generated | Screenshots | Summary |
| --- | --- | ---: | --- |
| Transactions | 2026-08-04T10:29:25.226Z | 41 | PASS: fixture, no failures, no backend calls |
| Accounts | 2026-09-13T15:00:18.479Z | 18 | PASS: fixture, no failures, no backend calls |
| Categories | 2026-09-11T14:44:18.564Z | 11 | PASS: fixture, no failures, no backend calls |
| Budgets | 2026-06-14T08:44:57.420Z | 11 | PASS: fixture, no failures, no backend calls |
| Hero consistency | 2026-10-05T12:59:30.747Z | 10 | PASS: fixture, current Dashboard position-panel contract, no failures, no backend calls; one documented page-specific legend exception |
| Dashboard | 2026-10-05T12:55:06.296Z | 15 | PASS: fixture, four-area geometry and responsive order verified, no failures, no backend calls |
| Reports | 2026-06-14T08:45:48.855Z | 11 | PASS: fixture, no failures, no backend calls |
| Profile | 2026-09-09T20:59:18.859Z | 8 | PASS: fixture, no failures, no backend calls; linked-account status covered |
| Auth | 2026-06-14T08:46:45.410Z | 12 | PASS: fixture, no failures, no backend calls |

### 2026-07-28 Page-Frame Update

- Data mode: fixture.
- Commands: `npm run visual-qa:all`, `npm run visual-qa:verify`, `npm run build`, and `npm run lint`.
- Result: PASS. The verifier found 9 canonical folders, 94 fresh screenshots, and no blocking failures.
- Manual review: the updated Accounts, Transactions, Categories, Budgets, Profile, and authentication screenshots were inspected for frame alignment, management value adjacency, overflow, and bottom-nav clearance.

### 2026-08-04 Transactions Ledger State Update

- Data mode: fixture; all `/api` requests were intercepted, with `realBackendCalled: false` and no unhandled API requests.
- Captured 41 Transactions screenshots, including populated, initial loading, initial error, first-use empty, filter-empty, missing-rate, progressive loading, refresh error, and long-range pagination states.
- The required populated, empty, missing-rate, loading, and pagination matrix covers 1440px, 1024px, 390px, and 360px; initial and refresh failure recovery are also captured. The summary reports no page-level horizontal overflow or bottom-navigation occlusion.
- The full-repository freshness verifier remains red only because the eight unrelated visual-QA summaries are older than its 24-hour window. The Transactions summary passes the canonical manifest with the normal safety checks.

### 2026-09-09 Linked-Account Profile Status

- Data mode: fixture; the new `GET /api/auth/link-state` request was intercepted for every Profile state, with no unhandled API requests or real backend calls.
- Result: PASS. Eight screenshots cover desktop, 390px, and 360px Profile states; the summary reports no horizontal overflow and no bottom-navigation occlusion.

### 2026-09-11 Five-Item Distribution Legends

- Data mode: fixture; Accounts and Categories visual QA passed with no unhandled API requests or real backend calls.
- Desktop and mobile captures show four leading segments plus localized Other when a remainder exists; bars and legends each contain five matching items.
- Manual inspection of populated 1440px and 390px captures found no overlap, clipping, page-level horizontal overflow, or bottom-navigation occlusion.

### 2026-09-13 Accounts Currency Tree

- Data mode: fixture; 18 Accounts screenshots cover grouped and flat views at 1440px, 1024px, 390px, and 360px without unhandled API requests or real backend calls.
- The grouped list uses continuous currency branches with keyboard-accessible disclosure. Captures include collapsed, filtered, expanded-edit, protected edit/collapse, disabled zero-balance, and incomplete-rate states.
- Result: PASS. The summary reports no page-level horizontal overflow or mobile bottom-navigation occlusion.

### 2026-09-13 Accounts Currency Tree Visual Alignment (#371)

- Data mode: fixture; all API requests were intercepted, with no unhandled requests or real backend calls.
- The refreshed 18 screenshots cover plain currency branch titles, shared branch/leaf color markers, depth-one leaf connectors, aggregate metadata, expanded and collapsed branches at desktop and mobile widths.
- Result: PASS. `qa-summary.json` reports no horizontal overflow or mobile bottom-navigation occlusion. The repository-wide freshness verifier remains red only for seven unrelated stale page summaries.

### 2026-10-05 Dashboard Four-Area Layout

- Data mode: fixture; all `/api` requests were intercepted, with no unhandled requests or real backend calls.
- Fifteen screenshots cover the populated 1440px, 1024px, 390px, and 360px layouts plus category drill-down, empty, one-sided, missing-rate, panel-error, and linked-account states.
- Result: PASS. At 1440px the cash-flow/position and expense/income pairs have matching bounds; below 1200px the visual and DOM order is position, cash flow, expenses, income. Expense and income charts share no exact palette color.
- Manual inspection of the four populated viewport captures found no overlap, clipping, blank charts, page-level horizontal overflow, or bottom-navigation occlusion.
- The refreshed hero-consistency harness also passes at 1440px and 390px using the current four-panel Dashboard and combined position-panel selectors.

### 2026-10-05 Dashboard Compact Top Cards

- Data mode: fixture; all `/api` requests were intercepted, with no unhandled requests or real backend calls.
- Seventeen screenshots cover collapsed and expanded account lists plus populated, linked, empty, one-sided, missing-rate, panel-error, and category drill-down states at 1440px, 1024px, 390px, and 360px.
- Result: PASS. At 1440px the compact cash-flow and position cards retain matching bounds; the cash-flow chart consumes the available body height with no excessive trailing gap. Desktop initially shows five of seven accounts and mobile initially shows three, with an accessible expansion control.
- Positive account balances have no leading plus. The negative fixture remains visible, uses the expense color, and retains a minus sign; explicit Russian locale formatting is covered by the `Num` primitive test.
- Manual inspection of collapsed/expanded 1440px and populated 390px/360px captures found no overlap, clipping, blank charts, page-level horizontal overflow, or bottom-navigation occlusion.
- The refreshed hero-consistency harness passes. Repository-wide `visual-qa:verify` remains red only because seven unrelated page summaries are older than the 24-hour freshness limit.

## Desktop QA Results

| Route | State | 1440px | 1024px | Screenshot | Notes |
| --- | --- | --- | --- | --- | --- |
| `/transactions` | populated | PASS | PASS | `transactions/populated-1440.png`; `transactions/populated-1024.png` | dataMode: fixture; no overflow or clipping observed. |
| `/transactions` | empty | PASS | N/A | `transactions/first-use-empty-390.png` | dataMode: fixture; state-specific empty evidence is mobile fixture; desktop shell/route baseline passed at 1440. |
| `/transactions` | filter-empty | PASS | N/A | `transactions/filter-empty-390.png` | dataMode: fixture; filter-empty state passed visual and overflow checks. |
| `/transactions` | drawer-open | PASS | PASS | `transactions/expanded-row-1440.png`; `transactions/drawer-open-390.png`; `transactions/drawer-open-360.png` | dataMode: fixture; add/edit drawer remains within viewport. |
| `/transactions` | filter drawer open | PASS | PASS | `transactions/filter-empty-390.png`; `transactions/populated-1024.png` | dataMode: fixture; filter controls render without clipping; no separate filter drawer screenshot exists in current harness. |
| `/accounts` | populated | PASS | PASS | `accounts/populated-1440.png`; `accounts/populated-1024.png`; `accounts/populated-flat-1024.png` | dataMode: fixture; continuous currency branches and flat account layout inspected; grouped currency sections do not render per-group share bars. |
| `/accounts` | empty | PASS | N/A | `accounts/first-use-empty-390.png` | dataMode: fixture; empty-state affordance clears bottom nav. |
| `/accounts` | create and edit drawer | PASS | PASS | `accounts/drawer-open-1440.png`; `accounts/edit-drawer-1024.png`; `accounts/edit-drawer-390.png`; `accounts/edit-drawer-information-ru-360.png` | dataMode: fixture; both modes checked at 1440, 1024, 390, and 360. The editor is 460 px on desktop and full width on mobile. Account information starts collapsed, currency group state and row order persist, and Russian controls fit at 360 px. |
| `/categories` | populated (tree) | PASS | PASS | `categories/populated-1440.png`; `categories/populated-390.png`; `categories/populated-360.png` | dataMode: fixture; tree view inspected across desktop and mobile widths. |
| `/categories` | populated (by-spend) | PASS | N/A | `categories/populated-spend-1024.png` | dataMode: fixture; by-spend view passed at operational desktop width. |
| `/categories` | expanded-row | PASS | PASS | `categories/expanded-row-1440.png`; `categories/expanded-row-390.png` | dataMode: fixture; expanded detail does not break row layout. |
| `/categories` | empty | PASS | N/A | `categories/first-use-empty-390.png` | dataMode: fixture; empty-state button remains visible above mobile nav. |
| `/budgets` | populated | PASS | PASS | `budgets/populated-1440.png`; `budgets/populated-amount-1024.png` | dataMode: fixture; long amount stress covered by 1024 screenshot. |
| `/budgets` | empty | PASS | N/A | `budgets/first-use-empty-390.png` | dataMode: fixture; empty-state layout inspected. |
| `/budgets` | drawer-open | PASS | PASS | `budgets/drawer-open-390.png`; `budgets/drawer-open-360.png` | dataMode: fixture; drawer content remains within viewport. |
| `/dashboard` | populated | PASS | PASS | `dashboard/populated-1440.png`; `dashboard/populated-expanded-1440.png`; `dashboard/populated-1024.png` | dataMode: fixture; compact top cards align at 1440px, account expansion grows both desktop cards without overlap, and 1024px stacks in the accessible source order. |
| `/reports` (hub) | populated | PASS | PASS | `reports/hub-populated-1440.png`; `reports/hub-populated-1024.png` | dataMode: fixture; report cards and actions inspected. |
| `/reports` (drill-down) | report drill-down | PASS | PASS | `reports/category-report-1440.png`; `reports/history-report-1440.png`; `reports/budget-report-390.png`; `reports/heatmap-report-390.png` | dataMode: fixture; drill-down chrome, actions, and chart/table areas inspected. |
| `/profile` | populated | PASS | PASS | `profile/populated-1440.png`; `profile/populated-1024.png` | dataMode: fixture; settings forms inspected. |
| `/login` | default | PASS | N/A | `auth/login-1440.png`; `auth/login-1024.png` | dataMode: fixture; desktop split auth layout inspected. |
| `/register` | default | PASS | N/A | `auth/register-1440.png`; `auth/register-1024.png` | dataMode: fixture; registration form fits desktop layout. |
| Any route | long labels (RU) | PASS | N/A | `transactions/drawer-open-360.png`; `auth/register-360.png` | dataMode: fixture; long translated labels in generated screenshots do not clip blocking controls. |
| Any route (amounts) | long amounts | PASS | N/A | `transactions/populated-1440.png`; `accounts/populated-flat-1024.png`; `budgets/populated-amount-1024.png` | dataMode: fixture; five-digit+ amounts preserve tabular alignment and do not force page overflow. |

## Mobile QA Results

| Route | State | 390px | 360px | Screenshot | Notes |
| --- | --- | --- | --- | --- | --- |
| `/transactions` | populated | PASS | N/A | `transactions/populated-390.png`; `transactions/populated-360.png` | dataMode: fixture; no page-level horizontal overflow; bottom nav clear. |
| `/transactions` | empty | PASS | N/A | `transactions/first-use-empty-390.png` | dataMode: fixture; empty-state action remains visible. |
| `/transactions` | filter-empty | PASS | N/A | `transactions/filter-empty-390.png` | dataMode: fixture; filter-empty copy and controls fit. |
| `/transactions` | drawer-open | PASS | N/A | `transactions/drawer-open-390.png`; `transactions/drawer-open-360.png` | dataMode: fixture; drawer within viewport. |
| `/accounts` | grouped states | PASS | PASS | `accounts/populated-390.png`; `accounts/populated-360.png`; `accounts/collapsed-group-390.png`; `accounts/filtered-group-390.png`; `accounts/disabled-zero-balance-390.png`; `accounts/incomplete-rate-360.png` | dataMode: fixture; account rows and branch controls fit without page overflow. |
| `/accounts` | empty | PASS | N/A | `accounts/first-use-empty-390.png` | dataMode: fixture; empty-state button clear of bottom nav. |
| `/categories` | populated | PASS | PASS | `categories/populated-390.png`; `categories/populated-360.png` | dataMode: fixture; required 360px route passes. |
| `/categories` | empty | PASS | PASS | `categories/first-use-empty-390.png`; `categories/populated-360.png` | dataMode: fixture; empty-state screenshot at 390 and route baseline at 360 show no blocking mobile failures. |
| `/categories` | expanded-row | PASS | PASS | `categories/expanded-row-390.png`; `categories/populated-360.png` | dataMode: fixture; expanded detail fits mobile row layout. |
| `/budgets` | populated | PASS | PASS | `budgets/populated-390.png`; `budgets/populated-360.png` | dataMode: fixture; required 360px route passes. |
| `/budgets` | empty | PASS | PASS | `budgets/first-use-empty-390.png`; `budgets/populated-360.png` | dataMode: fixture; empty-state screenshot at 390 and route baseline at 360 show no blocking mobile failures. |
| `/dashboard` | populated | PASS | PASS | `dashboard/populated-390.png`; `dashboard/populated-expanded-390.png`; `dashboard/populated-360.png` | dataMode: fixture; three accounts show initially, expansion remains usable, cards stack in order, charts render, and bottom nav is clear. |
| `/reports` (hub) | populated | PASS | N/A | `reports/hub-populated-390.png`; `reports/hub-populated-360.png` | dataMode: fixture; report cards remain scannable. |
| `/reports` (drill-down) | drill-down | PASS | N/A | `reports/budget-report-390.png`; `reports/heatmap-report-390.png`; `reports/category-empty-390.png` | dataMode: fixture; drill-down actions and chart/table areas inspected. |
| `/profile` | populated | PASS | N/A | `profile/populated-390.png`; `profile/populated-360.png`; `profile/profile-form-edit-390.png`; `profile/security-form-filled-390.png` | dataMode: fixture; forms wrap without clipped submit buttons. |
| `/login` | default | PASS | N/A | `auth/login-390.png`; `auth/login-360.png` | dataMode: fixture; mobile auth form fits. |
| `/register` | default | PASS | N/A | `auth/register-390.png`; `auth/register-360.png`; `auth/register-form-filled-390.png` | dataMode: fixture; long registration form scrolls without hidden submit action. |
| Bottom nav check | all routes | PASS | PASS | All authenticated 390/360 screenshots and `qa-summary.json` metrics | dataMode: fixture; `bottomNavOccludesLastContent=false` for current authenticated mobile states. |

## Expense donut detail QA — 2026-10-26

Data mode: fixture. Visual dashboard harness passed all 64 states, including nine new expense detail captures. Segment hover and legend focus show the category name, amount and localized expense share in a fixed center; blur restores the total. The expense tooltip is absent. Desktop hover and narrow Russian label/large-expense and expanded Other screenshots were inspected for overlap and readability.

Evidence under `docs/implementation/visual-qa/visual-dashboard/`: `expense-hover-1440.png`, `expense-focus-{1440,1024,390,360}.png`, `expense-restored-390.png`, `expense-russian-360.png`, `expense-long-label-360.png`, and `expense-other-member-390.png`. The harness blocks backend/provider access and checks stable center bounds, correct displayed details, page overflow and final-content bottom-nav clearance. Existing category drill-down and Other states pass.

The aggregate summary verifier reports stale baselines for eight unrelated page groups; the updated visual-dashboard summary passes.

## Income donut detail QA - 2026-10-26

Data mode: fixture. The visual-dashboard harness passed all 75 states, including eleven new income inspection captures. Income hover and keyboard focus replace the center total with category name, amount and localized share. Expanded Other members highlight their containing slice; tiny positive shares retain <0.1% formatting. Blur restores the total, and the income tooltip is absent.

Inspected desktop hover, compact desktop large/Russian labels, narrow Russian and large-income, expanded Other and tiny-share screenshots. Evidence under `docs/implementation/visual-qa/visual-dashboard/`: `income-focus-{1440,1024,390,360}.png`, `income-hover-1440.png`, `income-restored-390.png`, `income-other-member-390.png`, `income-tiny-inspected-390.png`, `income-russian-inspected-360.png`, and `income-long-inspected-{1440,360}.png`. Center bounds and child containment passed with no page overflow or final-content bottom-nav occlusion. Backend/provider calls were blocked. The single-category ringless summary and existing drill-down states passed. The aggregate verifier reports eight stale unrelated summaries; the updated visual-dashboard summary passes.

## Failures Found

| ID | Route | Viewport | State | Failure Type | Description | Status | Fixed in commit |
| --- | --- | --- | --- | --- | --- | --- | --- |
| None | | | | | No blocking visual failures found in the 2026-06-14 fixture run. | N/A | |

## Known Exceptions

| Route | Viewport | Issue | Rationale | Accepted by | Date |
| --- | --- | --- | --- | --- | --- |
| `/budgets` | 1440px, 390px | Burn-rate legend remains above the bars instead of matching Accounts/Categories distribution legend placement. | Budgets presents burn-rate progress and budget status, not a category distribution summary. Keeping the legend above the bars preserves scan order for planned/spent/remaining values while the hero still follows the shared page title, action, metric, and mobile overflow contract. | Product/Design | 2026-06-14 |

## Summary

- Total fixture screenshots inspected: 102.
- Required route groups covered: 10.
- Passes: 42 checklist rows.
- Failures fixed: 0.
- Exceptions accepted: 1.
- Skipped: 0.


## 2026-11-06 - Dashboard overview account scope

Data mode: fixture. Visual Dashboard QA passed all 87 states at 1440, 1024, 390 and 360 pixels, including EN/RU, own/linked workspaces, empty overview selection, account selection, debt, currencies and historical months. Money totals, account counts, picker and positive distribution include only enabled accounts explicitly selected for overviews. Monthly reports continue to include all active accounts. Desktop fixture total is USD 23,865 across seven displayed accounts; the hidden reserve is excluded. With no displayed accounts, the balance and distribution are absent while report activity remains usable.

Inspected `wallet-selected-1440.png`, `wallet-selected-russian-360.png` and `report-only-390.png` under `docs/implementation/visual-qa/visual-dashboard/`. No horizontal overflow, clipped money controls or final-content bottom-navigation occlusion was reported. All API calls were intercepted; no backend or exchange-rate provider was called. The aggregate verifier passes Visual Dashboard and Classic Dashboard; eight unrelated page summaries exceed the 24-hour freshness limit. The default QA port could not bind; `INEX_VISUAL_QA_PORT=15211` allowed the existing harness to run.


## 2026-11-06 - Visual Dashboard readability

Data mode: fixture. PASS: all 89 Visual Dashboard states at 1440, 1024, 390 and 360 pixels, including EN/RU, long labels/amounts, own/linked workspaces, historical months, account selection, empty/error states and native keyboard selection of a tiny balance segment. Primary body text uses 16px and secondary labels and list amounts use at least 14px. The main account balance uses whole-unit display rounding; explicit up/down captures verify nearest-unit rounding. Account-row balances keep cents. The account dropdown and Positive balances currency caption are absent. The compact 1440x800 and 1440x900 states retain viewport fit without reducing the new text sizes.

Inspected desktop, compact desktop, narrow Russian, long-income inspection and mobile evidence under `docs/implementation/visual-qa/visual-dashboard/`. The enlarged income-donut hole keeps the Russian share inside the ring; independent review found and verified this correction. No horizontal overflow, missing chart, clipped controls or final-content bottom-navigation occlusion was reported. All API traffic was intercepted; no backend or exchange-rate provider was called. Build/typecheck, lint and all 66 Dashboard tests passed.

Suggested tooling follow-up: add an optional named-state filter to the visual QA runner so a geometry correction can be checked before replacing the full screenshot baseline.


## 2026-11-07 - Transaction creation quick entry

Data mode: fixture. PASS: 20 feature states in `docs/implementation/visual-qa/transaction-quick-entry/qa-summary.json`. Expense and Income at 1440/1024/390/360px; Russian Expense/Income/Correction/Internal transfer at 360px; 390px transfer, correction, internal transfer, nested category search, date picker, expanded comment, currency change and successful expense save. The browser intercepted every API request and verified the expense POST account/category/sign/date. No backend or exchange provider was called.

Inspected the contact sheet and individual desktop, narrow Russian, correction, transfer and date screenshots. No page overflow, clipped type buttons, out-of-bounds controls or popup overflow. Account precedes amount, category suggestions remain unselected until chosen, selected shortcuts match the picker, required correction reason stays visible, and currency feedback preserves the entered number. Keyboard More-menu and picker behavior are covered by component tests. Existing edit/default-account regression tests pass.

History recommendations use one bounded 500-row request for today and the previous 29 local calendar dates. Suggestions are hidden if the result is incomplete or fails; the category selector remains available. Save and add another was omitted because the existing success callback closes the drawer.

Build/typecheck, lint and the full 430-test suite passed. Independent follow-up review found no remaining blocking defects. The complete shared-picker regression matrix also passed 17 states, including editing and budget multiple selection. The aggregate summary verifier reports FAIL only for ten stale canonical page baselines (over 24 hours); this feature summary has zero failures. The default QA port was blocked; the documented alternate port 53147 worked. The fixture interactions now wait for picker close animations before selecting from another overlay, preventing stale-popup selection in future runs.


## 2026-11-07 - Transaction comment autocomplete

Data mode: fixture. PASS12/12 states in `docs/implementation/visual-qa/transaction-comment-autocomplete/qa-summary.json`: tags at 1440/1024/390/360px, Russian references at 360px, empty/error lookups, keyboard selection, physical touch selection and required correction reason, long markers at 360x480, keyboard scrolling and an actual form save asserting the selected comment payload. All API requests were intercepted; no real backend or exchange provider calls. Popup options remain above the footer, within the viewport, with at least 44px touch targets and no text clipping or horizontal overflow. Native input events exercise caret tracking. Selection preserves focus and the comment; Escape closes the popup while retaining the drawer.

Inspected desktop, 390px, narrow Russian, touch, empty and correction screenshots. Build/typecheck, lint, final full frontend suite445 tests pass. Backend suite375 tests passes with one existing opt-in MySQL test skipped; provider translation and read-only MySQL SELECT/EXPLAIN plus synthetic CTE checks pass. The aggregate verifier fails solely for ten unrelated stale canonical page summaries; this feature summary has zero failures. Browser startup required authorized escalation for the isolated fixture process.

Independent review fixes preserve Shift+Tab, reopen on refocus, retain a valid refreshed highlight and bound popup height to available space. Uppercase-only historical TAG/REF keys are saved without catalog duplication and can subsequently be replaced. Follow-up acceptance review found no remaining blockers.


## 2026-11-07 - Transactions favorite accounts sidebar

Data mode: fixture. PASS 21/21 states in `docs/implementation/visual-qa/favorite-accounts-sidebar/qa-summary.json`. Covers drawer and pinned presentations at 1440/1024/390/360px; canonical account selection with a stable favorites total; 17 favorites in a bounded scrolling list; Russian long names and 190,860,318.79 UZS; neutral negatives/zeros; loading, empty, error, retry and unavailable conversion; Escape closes the menu while retaining the drawer and returning trigger focus. Every API request was intercepted, with no real backend/provider calls or unhandled requests. All generated geometry and presentation checks pass.

Inspected desktop selected, tablet drawer, narrow selected, desktop stress, Russian pinned and Russian drawer stress screenshots. The separate Russian drawer screenshot exposes the complete large UZS balance without the fixed-navigation capture overlay in the full-page pinned screenshot. Names wrap, amounts remain readable, and the summary/footer stay outside the scrolling account list. Keyboard pressed state, Enter/Space activation, menu navigation, Escape isolation and pluralization also have component coverage.

Build/typecheck, lint and 65 focused frontend tests pass. Three review layers found one keyboard propagation defect, now fixed and covered by component/CDP regression; follow-up reviewer confirmed closure. The aggregate visual verifier reports FAIL solely for ten untouched canonical summaries older than 24 hours. This fresh feature summary has zero failures. The documented alternate QA port and authorized browser process escalation resolved local runtime restrictions.

### Follow-up: natural-height favorite list

The user replaced the bounded-list requirement with downward expansion. Refreshed fixture QA passes all 21 favorite-sidebar states at 1440/1024/390/360px, including all 17 stress accounts without internal list scrolling. The total and All accounts link follow the complete list. Page and drawer scrolling remain available. Inspected desktop stress, Russian pinned mobile and Russian drawer captures in `docs/implementation/visual-qa/favorite-accounts-sidebar/`. The full-page mobile capture includes the existing fixed-navigation overlay at the initial viewport position; content remains reachable through page scrolling. Build/typecheck and lint pass; every API request was intercepted and no backend/provider was called.

## 2026-11-08 - Favorite accounts Soft Banking polish

Data mode: fixture. PASS 31/31 states in `docs/implementation/visual-qa/favorite-accounts-sidebar/qa-summary.json`. Refreshed rail, inline and drawer states at 1440/1024/390/360px; added nine-account EN/RU panels and separate hover, selected, keyboard-focus and reduced-motion captures. Numeric count badges retain localized accessible account-count labels. Rows have 44px minimum touch targets, natural list height, full native balances, medium tabular amounts, secondary currency codes and neutral negative balances. Persistent selection has mint fill, a teal edge and the existing check. The total stacks its label over the same converted amount in a 76px mint summary.

Inspected desktop nine-account, narrow Russian, Russian stress drawer, selected, hover and keyboard-focus screenshots. All row bounds, non-overlap, count badge, touch-target, selection, summary geometry and motion checks pass. The existing fixed mobile navigation is included at the initial viewport position in full-page captures; page and drawer scrolling retain access to the complete list and footer. All API requests were intercepted; no backend or exchange-rate provider was called and no unhandled request remains. Build/typecheck, lint and 52 focused component, page and balance-utility tests pass. Three independent review layers found no introduced product defects.

Tooling observation: cropped CDP selector capture can disturb browser hover/focus after capture. The hover assertion now runs before capture and the keyboard state uses viewport capture, preserving the visible row outline. Proposed durable follow-up: document viewport capture as the default for interaction-focus evidence in the shared visual QA guide. Browser startup required the documented sandbox escalation; temporary browser-profile cleanup warnings do not affect the passing checks.

## 2026-11-08 - Personal dashboard internal transfers

Data mode: fixture. PASS 17/17 states in `docs/implementation/visual-qa/personal-dashboard-transfers/qa-summary.json`: desktop/tablet/390/360px, incoming/outgoing/balanced/empty, transfer-only months, dated historical conversion, missing transfer-only FX, selected linked user, EN/RU and long amounts. Real system-category ledger rows accompany summary buckets; missing transfer rates preserve valid ordinary category/cash-flow totals. Fractional balanced transfers display unsigned zero. The new summary stays within the monthly-flow card, uses neutral transfer styling and leaves ordinary income/expense/result unchanged. Inspected desktop and Russian card captures and the fractional-zero screenshot. All API requests were intercepted; no real backend or provider calls occurred.

Classic regression passes 17/17 states. The 94-state Visual regression completes with four existing geometry failures: two 360px frame-width checks and compact desktop height overruns of 4px/16px. An isolated source-baseline comparison reproduces all four with identical measurements on `a53194d`; evidence and deferred follow-up are in `docs/implementation/visual-qa/personal-dashboard-transfers-regression/`. Existing canonical screenshots were preserved; the aggregate verifier reports ten stale untouched baselines while the new feature summary passes. Backend build/tests, frontend build/typecheck/lint and full/focused frontend tests pass; one existing opt-in MySQL lifecycle suite remains skipped. New SQL aggregation was checked through read-only MySQL MCP, including synthetic decimal/date inputs.

## 2026-11-11 - Cash Flow report

The fixture-only Reports harness passed 42 states, including 14 Cash Flow states from 320px to 1440px. The chart checks cover all 36 monthly labels, label and axis bounds, signed bars, a straight net cash flow path, desktop fit, mobile scroll, series toggling, desktop drill-through, and exact amounts after tapping on a 430×700 viewport. Russian month labels, a 320px long FX amount, sub-cent axis ticks, and linked workspace scope also passed.

Run `npm run visual-qa:reports` to regenerate `qa-summary.json` and the screenshots. Inspected captures include `history-typography-1440.png`, `history-russian-360.png`, `history-skewed-320.png` and `history-sub-cent-390.png`. Build, lint and nine focused report tests passed.

### Follow-up for the Cash Flow area chart

Fixture QA passed 43 area states and 42 bar states, including 15 and 14 Cash Flow states respectively. Both variants passed checks for 36 labels, signed geometry, compact axis ticks, month selection and drill-through, mobile scrolling, and selected details above the bottom navigation. The summary and selected details passed locale and precision checks for USD and PLN, including unsigned zero for sub-cent amounts. The fixture harness intercepted every API request.

### Cash Flow bar and line chart

Run `npm run visual-qa:reports` to check the cash flow bars and net cash flow line. Review `history-typography-1440.png` for the selected desktop state and `history-russian-360.png` for the narrow Russian layout. The full-page mobile capture places the fixed bottom navigation at its initial position. The interaction check verifies that selection scrolls the details above it.

## 2026-11-15 - Category Report

The Reports fixture harness passed all 50 states, including 14 Category Report states. The Category Report checks covered expanded rows, very small shares, long labels, large KWD amounts with three decimal places, month changes, linked PLN scope, and the default transfer disclosure states. The mobile report fit without horizontal scrolling. The harness intercepted all API requests.

- Expanded distribution at [360px](../../implementation/visual-qa/category-report/category-distribution-360.png), [390px](../../implementation/visual-qa/category-report/category-distribution-390.png), [768px](../../implementation/visual-qa/category-report/category-distribution-768.png), [1280px](../../implementation/visual-qa/category-report/category-distribution-1280.png), and [1920px](../../implementation/visual-qa/category-report/category-distribution-1920.png).
- [Populated USD report](../../implementation/visual-qa/category-report/category-report-1440.png), [Russian layout](../../implementation/visual-qa/category-report/category-russian-360.png), and [empty period with collapsed transfers](../../implementation/visual-qa/category-report/category-empty-390.png).

Run `npm run visual-qa:reports` to reproduce the suite. Full-page mobile captures show the navigation at its initial fixed position. The harness also checks that scrolling to the end clears the final content above the navigation.

## 2026-11-21 - Transaction editor alignment

Data mode: fixture. PASS 17/17 states in `docs/implementation/visual-qa/transaction-edit/qa-summary.json`: expense at 1440/1024/390/360px, Russian 360px, income, transfer, correction, nested category search, account currency change, date picker, comment disclosure, delete confirmation, successful update, failure, retry and confirmed deletion. All app API requests were intercepted; no real backend or exchange provider was called. Update payload assertions retain the original signed amount, historical date, account and category. Update and delete return focus to the ledger after the closing animation.

Inspected desktop, tablet, mobile and Russian captures plus correction, category-search, calendar, delete-confirmation and update-failure screenshots. The editor follows Account, Amount, Category, Date, Comment order, reuses the prominent amount and compact optional fields, and retains read-only system categories and visible required correction reasons. No horizontal overflow, out-of-bounds drawer controls or clipped footer actions was found. Existing comments are expanded; empty optional comments and record switching have component coverage.

Build/typecheck, lint and 51 focused editor/shared-field, creation and ledger tests pass. The aggregate `visual-qa:verify` reports FAIL because all 12 untouched canonical page summaries exceed the 24-hour freshness limit; this feature summary has zero failures. Browser launch required the documented sandbox escalation. Fixture focus assertions wait for the expected focused ledger element after drawer closure, rather than testing immediately after form unmount.

## 2026-11-21 - Transactions journal and summary refinement

All 15 Chromium fixture states passed. Checks covered the pinned and hidden Favorite Accounts layouts at 1440, 1024, 390, and 360px, plus the pin preference, month navigation, search, pagination, drawers, and cached currency equivalents. The five primary toolbar controls had matching heights. No horizontal overflow, final-content navigation occlusion, or unhandled API requests were reported.

The captures show the unsigned expense total, signed ledger amounts, category and tag separation, and the localized scope for a filter without dates. [Pinned desktop](../../implementation/visual-qa/transactions-refinement/account-overview-pinned-desktop-1440.png) · [Russian mobile with favorites hidden](../../implementation/visual-qa/transactions-refinement/journal-localized-360.png) · [Russian mobile with all active dates](../../implementation/visual-qa/transactions-refinement/journal-all-dates-360.png)

## 2026-12-04 - Financial Overview comparison layout

All 76 Reports browser fixtures passed. The Financial Overview checks measure the header, summary cards, chart bounds, and category text before and after toggling comparison at widths from 360px to 1920px. They cover expanded Other rows, a trillion-dollar delta, and a cross-year comparison label in Russian. Previous-period-only rows expand below both distributions. The elapsed-period check verifies that the primary report stays in place while the new range loads. The fixture harness intercepts all API requests.

- 1440px desktop with [comparison off](../../implementation/visual-qa/financial-overview-toggle/overview-1440.png) and [comparison on](../../implementation/visual-qa/financial-overview-toggle/overview-comparison-1440.png).
- 390px mobile with [comparison off](../../implementation/visual-qa/financial-overview-toggle/overview-390.png) and [comparison on](../../implementation/visual-qa/financial-overview-toggle/overview-comparison-390.png).
- [Large comparison values and expanded Other at 360px](../../implementation/visual-qa/financial-overview-toggle/overview-dense-360.png) and [previous-period-only rows at 390px](../../implementation/visual-qa/financial-overview-toggle/overview-comparison-disclosures-390.png).

## 2026-12-07 - Shared report page layout

The Chromium fixture suite measures the four report headers and primary summaries at 360, 390, 768, 1024, 1280, 1440, and 1920px. All four use the analytics frame and a 20px gap above and below the summary. At phone widths, Overview's date controls stack when their group needs more room. Russian fixture checks at 721 and 769px exercise the two sides of the shell's padding transition. [Layout measurements](../../implementation/visual-qa/report-page-layouts/layout-verification.json)

The comparison tooltip shows the existing reference period in English and Russian. The checks cover repeated toggles, keyboard focus and Escape, hover, touch activation and dismissal, long cross-year dates, and large monetary changes. A compact detail area within each Overview metric keeps chart positions steady while the visible deltas update.

| Report | Before | After |
| --- | --- | --- |
| Financial Overview, 1440px | [Screenshot](../../implementation/visual-qa/report-page-layouts/before-overview-1440.png) | [Screenshot](../../implementation/visual-qa/report-page-layouts/after-overview-1440.png) |
| Category Report, 1440px | [Screenshot](../../implementation/visual-qa/report-page-layouts/before-category-typography-1440.png) | [Screenshot](../../implementation/visual-qa/report-page-layouts/after-category-typography-1440.png) |
| Budget Control, 1440px | [Screenshot](../../implementation/visual-qa/report-page-layouts/before-budget-typography-1440.png) | [Screenshot](../../implementation/visual-qa/report-page-layouts/after-budget-typography-1440.png) |
| Cash Flow, 1440px | [Screenshot](../../implementation/visual-qa/report-page-layouts/before-history-typography-1440.png) | [Screenshot](../../implementation/visual-qa/report-page-layouts/after-history-typography-1440.png) |
| Financial Overview comparison in Russian, 360px | [Screenshot](../../implementation/visual-qa/report-page-layouts/before-overview-comparison-360.png) | [Screenshot](../../implementation/visual-qa/report-page-layouts/after-overview-comparison-360.png) |

Run `npm run visual-qa:reports` to reproduce the fixture checks. [Comparison off at 360px](../../implementation/visual-qa/report-page-layouts/after-overview-360.png) · [Cross-year tooltip at 360px](../../implementation/visual-qa/report-page-layouts/after-overview-cross-year-360.png)

## 2026-12-15 — Family report categories

The fixture checks passed at 1440, 1024, 390, and 360 px. They cover the grouped list, effective coverage, unmapped categories, the shared Drawer in English and Russian, participant selection, full-path search, inherited coverage, and adding a branch. [QA summary](../../implementation/visual-qa/family-report-categories/qa-summary.json)

| View | Evidence |
| --- | --- |
| Category list, 1440 px | [Screenshot](../../implementation/visual-qa/family-report-categories/list-1440.png) |
| Picker, 390 px | [Screenshot](../../implementation/visual-qa/family-report-categories/picker-390.png) |
| Editor in Russian, 360 px | [Screenshot](../../implementation/visual-qa/family-report-categories/edit-ru-360.png) |

Run `npm run visual-qa:family-report-categories` from `inex/ClientApp`.
