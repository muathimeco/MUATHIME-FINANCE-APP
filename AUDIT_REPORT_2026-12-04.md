# Muathime production audit — 2026-12-04

## Executive result

**NOT READY FOR PRODUCTION CUTOVER.** The repository is a migration workspace, not a working GitHub Pages + Supabase replacement. Keep the existing Apps Script deployment as the production fallback.

## Confirmed findings

1. `public/index.html` calls `google.script.run` in both `callServer()` and `callPublic()`. GitHub Pages does not provide that runtime.
2. `supabase/functions/muathime-api/index.ts` is absent. The required public operations and the API action dispatcher have not been ported.
3. The existing feature migration only creates product batches, suppliers and purchase-order tables. It is not a complete backend migration.
4. The legacy backend depends on server-side Apps Script services: LockService, CacheService, PropertiesService, Utilities, UrlFetchApp and MailApp. These need deliberate replacements.
5. Existing RPC dependencies include `mf_record_sale` and `mf_daily_summary`; their live definitions have not been verified.
6. The frontend and backend are not yet connected through a fetch-based API client.
7. The repository is public. Any credential accidentally committed must be considered exposed and rotated. No secret should be committed to this repository.
8. Existing production records must be preserved. Do not reset or recreate the database.

## Functional scope to port

Public operations: registerOrganisation, recoverCeoCode, loginWithCode, api, getSetupStatus, getServerStatus, testSupabaseConnection.

API actions: bootstrap, logout, saveProduct, deleteProduct, sale, credits, saveCreditAccount, repayCredit, expense, openShift, closeShift, members, createMember, reissueMemberCode, salesActivity, updateMemberRole, revokeMemberCode, sendDigestNow, audit, exportBackup, myCodes, rotateMyCode, myActivity, batches, suppliers, saveSupplier, createPurchaseOrder, receivePurchaseOrder, dailyCloseSummary.

## Non-negotiable security invariants

- Preserve the exact existing MUATHIME_CODE_PEPPER value; changing it can invalidate existing code hashes.
- Keep the Supabase secret/service key server-side only.
- Enforce organisation_id tenant isolation on every database operation.
- Enforce permissions on the server, not just by hiding interface controls.
- Managers must not receive revenue, profit or other restricted financial totals.
- Use database transactions/constraints for concurrent sales and code generation; an in-memory lock is not sufficient.
- Rate-limit login and CEO recovery attempts.
- Show newly generated access codes once only; store only hashes.
- Revoke old codes and sessions on code rotation/recovery.

## Required release gates

- [ ] Complete Edge Function port and database RPC verification.
- [ ] Replace frontend google.script.run transport with fetch().
- [ ] Verify CORS and browser-safe publishable key configuration.
- [ ] Test registration, login, recovery, rotation and logout.
- [ ] Test CEO, Assistant CEO, Manager, Cashier and Stock permissions.
- [ ] Test tenant isolation using two separate test organisations.
- [ ] Test product CRUD, stock movements, sales, receipts, expenses, credits, shifts, suppliers, purchase orders and daily close.
- [ ] Test duplicate/concurrent sale protection and financial calculations.
- [ ] Run syntax, integration and production smoke tests.
- [ ] Confirm backup and rollback before cutover.

## Current disposition

Do not enable GitHub Pages as the production URL yet. The branch is a safe audit/release-gate branch; it does not claim the app has been migrated or repaired. Supabase dashboard credentials and project secrets are not accessible through the connected GitHub integration.

## Follow-up code-side work

- Added `scripts/audit.mjs` to parse the inline browser JavaScript, validate the backend inventory JSON, scan public assets for obvious server-side Supabase credentials, and report migration cutover blockers.
- Wired the static audit into `.github/workflows/muathime-audit.yml`.
- Scoped the public-schema lockdown migration to known Muathime application tables and made optional tables/sequences conditional, avoiding a hard failure solely because an optional sequence is absent.
- Added an explicit warning in the migration plan: do not run the lockdown migration before the replacement Edge Function is deployed and verified.

## Verification status

- GitHub branch comparison confirms these changes are committed on `repair/full-audit-2026-12-04`.
- No GitHub Actions run was returned for the latest commit, so the new CI check is **not yet verified as executed**.
- No live Supabase schema, secrets, Edge Function deployment, or production data were accessible during this audit.
- The frontend still uses `google.script.run`; the Edge Function is still missing. The GitHub Pages replacement is therefore **not ready for production**.
