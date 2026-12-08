# Muathime Finance

Muathime Finance is a static web app served from GitHub Pages, with its business logic and database access handled by Supabase Edge Functions and PostgreSQL.

## Current architecture

- **Frontend:** `public/index.html` and static assets.
- **API:** `supabase/functions/muathime-api/index.ts`, deployed as the `muathime-api` Edge Function.
- **Database:** existing Supabase project `vdzxrywggbnyuhjejlvt`; existing organisation, member, product, sale, expense, stock, credit and audit records are preserved.
- **Authentication:** personal CEO/employee access codes are SHA-256 hashed with the existing `MUATHIME_CODE_PEPPER`; the API creates 12-hour application sessions and validates each session server-side.
- **Permissions:** role checks remain on the server. Employees without finance permission receive no cost/revenue figures in the finance payloads.
- **Security:** private finance tables have RLS enabled; browser access is routed through the Edge Function. The publishable key is public by design; secret/service-role keys and the code pepper remain server-only.

The GitHub Pages frontend no longer depends on `google.script.run`. Registration, CEO code recovery, login and all dashboard actions use HTTPS requests to `muathime-api`.

## Business actions served by the API

Bootstrap, logout, product create/update/archive, checkout, credit accounts, repayments, expenses, shift open/close, team listing/creation/role changes/code reissue/revocation, sales activity, audit, backup export, personal codes/activity, batches, suppliers, purchase orders, receiving stock and daily close summary.

Checkout continues to use the PostgreSQL `mf_record_sale` RPC so the stock/sale/payment transaction is committed atomically. Finance summary and daily summary use the existing database RPCs.

## Edge Function secrets

Supabase provides `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to Edge Functions. The function also accepts `SUPABASE_SECRET_KEY` if a project secret key is configured.

Required:
- `MUATHIME_CODE_PEPPER`: exact original pepper used to hash existing organisation and employee access codes. Do not rotate it unless you intentionally migrate all hashes.

Optional email digests:
- `RESEND_API_KEY`
- `EMAIL_FROM`: verified sender address/domain in Resend.

Never commit any of these values. Never put a secret key or pepper in browser code or GitHub.

## Deployment workflow

`.github/workflows/pages.yml` deploys the contents of `public/` to GitHub Pages after a push to `main`. The workflow runs a static frontend check and checks the API health endpoint before publishing. In the GitHub repository, Pages must be configured to use **GitHub Actions** once.

API health URL:
`https://vdzxrywggbnyuhjejlvt.supabase.co/functions/v1/muathime-api`

A healthy response must include `configured: true`. This only confirms required environment variables exist; it does not replace live login and workflow tests.

## Accounting and ledgers

Muathime's accounting workspace includes a chart of accounts, double-entry journals, General Ledger, Trial Balance, Profit & Loss, Balance Sheet, and quick control-account views for cash, bank, mobile money, customer receivables, inventory, supplier payables, tax, fixed assets, payroll liabilities, loans and equity.

New businesses receive a standard 29-account chart, a current-year open accounting period, and accounting settings in the same database transaction as workspace creation. Existing workspaces were given the missing sales-returns account and safe default accounting settings.

### Automatic double-entry posting

The database posts future events to balanced journals when the owner has verified opening balances and enabled automatic posting. Covered events are:
- Completed sales, including split tenders, customer credit and cost of goods sold.
- Recorded expenses, including split payment methods.
- Customer credit repayments.
- Received purchase orders and supplier payables.
- Supplier payments.
- Refunds, tax reversals and returned stock cost reversals.

Automatic posting is deliberately **off by default**. It must not silently treat a new business as having zero opening balances or backdate historical transactions. The owner should first reconcile and enter opening balances, verify the chart and active period, then approve automatic posting. Transactions with missing product costs or invalid accounting setup remain recorded operationally and are listed as posting exceptions rather than generating misleading profit figures.

### Offline accounting

The last synchronized accounting reports are saved in the device's offline workspace snapshot. Manual journals can be prepared and queued while offline; they are clearly marked **pending** and are not treated as posted until the server confirms them. When the device reconnects, the outbox submits the journal with an idempotency key and refreshes the reports. A browser cache is not a substitute for a server-posted ledger or a verified backup.

### Important accounting boundaries

Quick ledger shortcuts are control-account views, not yet full party-level customer/supplier statements. Bank-statement matching, a fixed-asset register with depreciation schedules, payroll calculations, budgets, cash-flow forecasting, tax-return filing and formal period-lock workflows still require dedicated modules. Do not use unreconciled reports as signed financial statements or tax returns.

## Verification and release checks

GitHub Actions now runs the following checks on updates to the main branch:

- JavaScript syntax checks for every inline frontend script, the service worker and the Supabase Edge Function.
- Browser smoke tests for the login screen, overview, sales, stock, expenses, sales history, staff, reports, accounting, Manu AI, mobile layout and uncaught browser errors.
- CodeQL analysis for JavaScript and TypeScript.
- A GitHub Pages build and deployment of the contents of `public/`.

The latest frontend smoke run passed, the offline-first validation passed, and the Pages deployment completed successfully. The deployed Edge Function source matches the repository source. Recent Edge Function logs show successful health requests and no server-side 5xx responses.

Automated tests use isolated fixtures; they do not sign in to a real business or create live sales. Before switching a real business over, run a staging check: sign in with a dedicated test CEO code, create a test product, complete a test sale, verify stock and receipt, record an expense, test each role, revoke a test member, and confirm the revoked session stops working. Do not use a real business's access code as a test credential.

Email digests need the optional Resend secrets above. A missing email provider is not a core checkout/login failure.

## Legacy files

- `legacy/Code.gs` is retained as a reference and rollback aid; GitHub Pages no longer calls it.
- `muathime-auth` is an older authentication bridge and is not called by the current frontend.
- No database reset or deletion of existing business records is part of this migration.

## Receipt verification

New Muathime receipts include a short Code 128 barcode and a unique per-sale verification code. Staff with sales or sales-activity access can open **Receipt check** and scan the code using a USB/Bluetooth barcode scanner, the camera scanner, or manual entry. The API checks the code against the original sale within the signed-in organisation and returns the recorded items, cashier, timestamp, total and transaction status.

Offline cash receipts carry a locally generated code marked **PENDING SYNC**. After the queued sale synchronises, the API stores the code and the receipt becomes verifiable. Receipts printed before this feature was deployed do not have a verification code.

The code is stored on the sales row and protected by a per-organisation unique index. Receipt verification is authenticated and tenant-scoped; it does not expose the service key or allow one organisation to query another organisation's receipts.
