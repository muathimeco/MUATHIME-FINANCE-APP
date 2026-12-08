# muathime-api

This is the production Supabase Edge Function used by the GitHub Pages frontend.

## Runtime

- Deployed function: `muathime-api`
- Runtime: Supabase Edge Functions (Deno)
- Current implementation: asynchronous port of the reviewed server-side business rules in `legacy/Code.gs`
- Public browser transport: HTTPS POST to this function with the Supabase publishable key
- The function itself validates the custom 12-hour application session before dispatching dashboard actions. It does not trust a client-supplied organisation or role.

## Routes

- `GET /`: health response; reports only whether required environment variables are present.
- `POST { action: "registerOrganisation", payload }`
- `POST { action: "loginWithCode", payload, ... }`
- `POST { action: "recoverCeoCode", payload }`
- `POST { action: "api", token, apiAction, payload }`

Business actions include dashboard bootstrap, inventory, checkout, credits, repayments, expenses, shifts, team management, reports, audit, backup, suppliers, purchase orders, batches, accounting reports and manual journal posting, and logout.

## Required Edge Function environment

Supabase provides `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. The function accepts `SUPABASE_SECRET_KEY` as an override if configured.

- `MUATHIME_CODE_PEPPER`: exact original value used for existing access-code hashes. Do not replace it without a planned hash migration.
- `APP_TIME_ZONE`: optional; defaults to `Africa/Nairobi`.

Optional email digest integration:
- `RESEND_API_KEY`
- `EMAIL_FROM`

Never commit server keys, provider keys or the pepper. The frontend uses only the public publishable key.

## Security

- Private business tables use RLS and have no direct `anon` or `authenticated` table grants.
- API requests use the server key only inside this Edge Function.
- Application access codes are hashed with SHA-256 plus the existing pepper.
- Login attempts and CEO recovery attempts are throttled in `public.security_rate_limits`, which has RLS enabled and is service-role-only.
- Checkout writes are delegated to the existing transactional `mf_record_sale` PostgreSQL RPC.
- CORS is restricted to the GitHub Pages origin and local development origins.

## Health and release checks

Health URL:
`https://vdzxrywggbnyuhjejlvt.supabase.co/functions/v1/muathime-api`

A healthy response must include `configured: true`. This checks configuration only; complete a staging login, checkout, stock, expense and role-permission test before switching real users.

## Kenya-first ERP accounting rollout

The accounting module is being connected in controlled steps:

- The existing chart of accounts and accounting periods are retained.
- Ledger reports read posted journal entries only.
- Manual journals are validated and posted atomically through a service-role-only database RPC.
- Posted entries must balance, belong to an open accounting period, and cannot be edited or deleted; corrections use reversals.
- The current POS history is not silently converted into opening balances or journals. Historical conversion and live auto-posting must be separately reconciled and verified before these statements are treated as complete accounts.
- Kenyan defaults use KES and Africa/Nairobi. VAT, PAYE, NSSF, SHIF, housing levy and eTIMS settings must remain configurable and be checked against current KRA and statutory requirements before production tax filings.
