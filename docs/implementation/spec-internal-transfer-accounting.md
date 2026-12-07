---
title: Configurable Internal Transfer Accounting
type: feature
created: '2026-12-04'
status: done
baseline_commit: cb6dc94
context: [docs/project-context.md]
---

<frozen-after-approval reason="human-owned intent">

## Intent

Let the financial data owner decide whether incoming and outgoing internal transfers contribute to personal income and expenses. Apply the preference retrospectively to self and authorized linked-owner views.

## Boundaries

Keep the ledger, balances, permissions, ordinary transfers, corrections, budgets, family statistics and consolidated exports on their current rules. Preserve the existing category net rollups, reporting currency, interval and FX policy. Use booked postings, including one-sided and manual postings. Preserve existing type filters and legacy clients.

## Acceptance

- Given 5,000 income, 3,000 expenses, 1,000 received and 1,500 sent, Separate yields 5,000 income, 3,000 expenses and 2,000 result. IncomeAndExpense yields 6,000 income, 4,500 expenses and 1,500 result. Both show the same transfer turnover.
- Given equal received and sent amounts, both directions appear despite zero net. A transfer row keeps its existing journal type.
- Given a viewer and linked owner with different modes, the authorized owner determines the result. Unavailable links return the existing error.
- Given an older profile update that omits the setting, the stored preference persists. New and migrated users default to Separate. Unsupported modes are rejected.
- Given a source aggregate, the journal uses the same eligible postings, scope, interval, currency and rate rules.

</frozen-after-approval>

## Tasks & Acceptance

- [x] `inex.Data/Models/AppUser.cs`, migration and auth records/services/controllers — persist, validate and expose the preference.
- [x] `inex.Services/Services/TransactionService.cs` and typed filters — reuse SQL buckets and expose owner-scoped analytical summaries and direction filters.
- [x] `inex.Services/Services/ReportService.cs` and personal PDF — apply the preference to Category, History and personal exports.
- [x] `inex/ClientApp/src/pages/Profile.tsx`, personal dashboard, reports, journal and their stores — add the setting, reconcile navigation, localize indicators and refresh affected data.
- [x] Existing backend and frontend suites — add mode, authorization, dated FX, compatibility and regression checks.

## Verification

Run focused and broad backend tests, frontend Vitest, build and lint, MySQL verification and responsive fixture visual checks.

Cold-database verification uses the existing opt-in MySQL fixture with an isolated loopback database and TLS. The historical account-visibility migration lacks EF context metadata, so align the disposable baseline with its `account.is_favourite` definition before exercising this feature. Seed a synthetic user before the new migration to check the default on existing rows.

- The backend suite passed 420 tests. The opt-in MySQL 8.0 test also passed with the feature migration applied, synthetic existing and new users defaulting to Separate, and grouped analytical queries matching the physical transfer posting.
- The full frontend suite passed 655 tests. After review, the focused Overview, journal, and transaction-cache rerun passed 74 tests. Production build, type-checking, and lint passed.
- Chromium fixtures passed 16 desktop and mobile states across profile, dashboard, reports, and journal. Both accounting modes rendered correctly in the synthetic monthly PDFs.

## Suggested Review Order

1. Follow source filters and the owner preference through SQL grouping and the comparison periods.
   [TransactionService.cs:90](../../inex.Services/Services/TransactionService.cs#L90)
2. Verify that linked workspaces and reporting currency survive navigation to the journal.
   [Transactions.tsx:94](../../inex/ClientApp/src/pages/Transactions.tsx#L94)
3. Check that the selected profile mode persists and refreshes the affected personal data.
   [AuthService.cs:195](../../inex.Services/Services/Auth/AuthService.cs#L195) · [auth-actions.ts:99](../../inex/ClientApp/src/store/auth/auth-actions.ts#L99)
4. Follow personal and consolidated PDF scopes through the existing export service.
   [ReportService.cs:313](../../inex.Services/Services/ReportService.cs#L313)
5. Review the acceptance amounts, independent turnover, and linked owner restrictions in the API test.
   [TransactionsControllerTests.cs:810](../../inex.Tests/Transactions/TransactionsControllerTests.cs#L810)
