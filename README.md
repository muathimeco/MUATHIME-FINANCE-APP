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

## Known verification limits

The code and frontend syntax have been statically checked, the Edge Function is deployed, and the rate-limit table is protected by RLS. This environment cannot execute a real browser session or verify the Edge Function's live health response. Before switching real businesses over, test with a dedicated staging organisation: register, sign in, create a product, complete a test sale, verify stock and receipt, record an expense, test each role, revoke a member, and confirm the revoked session stops working.

Email digests need the optional Resend secrets above. Do not treat a missing email provider as a core checkout/login failure.

## Legacy files

- `legacy/Code.gs` is retained as a reference and rollback aid; GitHub Pages no longer calls it.
- `muathime-auth` is an older authentication bridge and is not called by the current frontend.
- No database reset or deletion of existing business records is part of this migration.

## Receipt verification

New Muathime receipts include a short Code 128 barcode and a unique per-sale verification code. Staff with sales or sales-activity access can open **Receipt check** and scan the code using a USB/Bluetooth barcode scanner, the camera scanner, or manual entry. The API checks the code against the original sale within the signed-in organisation and returns the recorded items, cashier, timestamp, total and transaction status.

Offline cash receipts carry a locally generated code marked **PENDING SYNC**. After the queued sale synchronises, the API stores the code and the receipt becomes verifiable. Receipts printed before this feature was deployed do not have a verification code.

The code is stored on the sales row and protected by a per-organisation unique index. Receipt verification is authenticated and tenant-scoped; it does not expose the service key or allow one organisation to query another organisation's receipts.
