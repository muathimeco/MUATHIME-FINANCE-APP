# Muathime Finance — safe migration plan

## Phase 0 — Preserve production

- Keep the current Apps Script `/exec` deployment running.
- Do not reset, recreate, or bulk-edit the existing Supabase database.
- Make a Supabase database backup/export before schema changes.
- Work from a private GitHub repository.

## Phase 1 — Static source control

- Commit `public/index.html`, `public/logo.png`, the migration SQL, and this documentation.
- Keep `legacy/Code.gs` as a private reference only.
- Do not publish the current HTML yet: it still calls `google.script.run`.

## Phase 2 — Edge Function backend

Create `supabase/functions/muathime-api/index.ts` as a Deno TypeScript HTTP API. It must implement these public operations:

- `registerOrganisation(payload)`
- `recoverCeoCode(payload)`
- `loginWithCode(code)`
- `api(sessionToken, action, payload)`

The `api` dispatcher must preserve the action names listed in `backend-inventory.json`. It must preserve tenant isolation, role checks, existing response shapes, session expiry, one-time display of generated codes, and the current hash algorithm/pepper compatibility.

Store `MUATHIME_CODE_PEPPER` as a Supabase Edge Function secret. Use the project's Edge Function-provided Supabase secret key (or a separately named server secret) only inside the function. Never expose it to the browser.

Port Apps Script runtime services deliberately:

- `UrlFetchApp` → `fetch()` or Supabase server client.
- `PropertiesService` → Edge Function environment variables.
- `Utilities.computeDigest` → Web Crypto SHA-256 with byte-for-byte compatibility tests.
- `Utilities.getUuid` → `crypto.randomUUID()`.
- `LockService` → database transaction/unique constraints/RPC; do not replace with an in-memory lock.
- `CacheService` → database-backed throttling or a managed rate limiter; do not rely on per-instance memory.
- `MailApp` → a transactional email provider or omit the digest email feature until configured.

## Database lockdown warning

`supabase/migrations/20261205_public_schema_lockdown.sql` is a cutover migration, not a setup migration. Do not run it while the GitHub Pages frontend still depends on Apps Script or before the replacement Edge Function is deployed and verified. It enables RLS and revokes direct `anon`/`authenticated` table access for the known application tables. The Edge Function must use a server-side secret key and must never send that key to the browser. The migration has been made conditional for optional tables/sequences, but it still requires a verified database backup and a staging test before production use.

## Phase 3 — Frontend API bridge

Replace the current `callPublic()` and `callServer()` implementations with a shared `fetch()` client. It should:

- POST JSON to `/functions/v1/muathime-api`.
- Send the publishable key as `apikey` (safe for browser use) and JSON content type.
- Send the session token in the request body or an authorization header, never in a URL.
- Normalize errors and preserve the existing UI's expected response structures.
- Store session tokens carefully; provide logout and expiry handling.

Do not change every screen at once. Keep UI functions intact while replacing only the transport layer first.

## Phase 4 — Verification before cutover

Use a separate test organisation and verify:

1. Business and Company registration.
2. CEO login, employee login, invalid code, organisation-code rejection, recovery, and code rotation.
3. CEO, Assistant CEO, Manager, Cashier, and Stock permissions.
4. Manager operational access without financial totals or revenue exposure.
5. Product create/edit/archive, stock movements, sales, receipts, expenses, credits, shifts, batches, suppliers, purchase orders, daily close, audit, export.
6. Multiple concurrent sales and code creation.
7. Existing organisation records remain unchanged and accessible.

Only switch the production URL after all tests pass. Keep Apps Script available for rollback until the new system has been stable.

## Phase 5 — GitHub Pages

- Configure Pages to deploy from the `main` branch and `/public` folder (or use a GitHub Actions Pages workflow).
- Add only the Supabase project URL and publishable key to the public frontend configuration.
- Confirm the Edge Function CORS allowlist includes the GitHub Pages origin.
- Do not add any secret key to GitHub Pages.