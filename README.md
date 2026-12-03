# Muathime Finance — migration workspace

This repository is a **migration workspace**, not a finished replacement deployment.

## Current state

- `public/index.html` is the latest supplied Muathime browser interface snapshot.
- `public/index.html` still calls `google.script.run` for login and application actions. It will **not** work on GitHub Pages until that bridge is replaced with HTTPS `fetch()` calls to the Supabase Edge Function.
- `legacy/Code.gs` is retained only as a migration reference. It is not used by GitHub Pages.
- `supabase/migrations/20261203_feature_tables.sql` is the previously supplied feature-table migration. Review the live database before running it; it is designed to create missing feature tables but does not migrate the backend.
- `public/logo.png` is the supplied Muathime logo asset.

## Target architecture

1. GitHub Pages serves `public/` as a static website.
2. The browser calls `https://<project-ref>.supabase.co/functions/v1/muathime-api` using `fetch()` and the Supabase **publishable** key.
3. Supabase Edge Function `muathime-api` handles registration, login, session validation, permissions, and all business actions.
4. The Edge Function uses the Supabase **secret** key only on the server, never in HTML or GitHub.
5. Existing PostgreSQL tables and business records remain in the existing Supabase project. No database reset is part of this migration.

## Important safety rules

- Do not publish `SUPABASE_SECRET_KEY`, a service-role key, `MUATHIME_CODE_PEPPER`, Firebase service-account JSON, or any `.env` file.
- Keep the GitHub repository **Private** during migration.
- Do not enable GitHub Pages until the frontend bridge and Edge Function are implemented and tested. The current HTML depends on Apps Script.
- Keep the Apps Script deployment online as a fallback until the replacement passes login, sales, inventory, permissions, and data-integrity tests.
- Preserve the exact existing `MUATHIME_CODE_PEPPER` value in Supabase Edge Function secrets during the transition. Changing it will invalidate hashes of existing organisation/member codes.
- Never put the Supabase secret key in `public/`, browser JavaScript, GitHub Actions artifacts, or a public repository.

## Migration work still required

- Port Apps Script functions to asynchronous TypeScript for Deno Edge Functions.
- Replace `google.script.run` wrappers in the frontend with an API client using `fetch()`.
- Port Apps Script-only services: `LockService`, `CacheService`, `Utilities`, `PropertiesService`, `UrlFetchApp`, and `MailApp`.
- Reimplement login throttling/rate limits and atomic code generation safely (prefer PostgreSQL functions/constraints for concurrency).
- Confirm RLS policies and all existing table/RPC definitions before deploying.
- Test each role and action against a staging organisation before switching users.

See `migration/MIGRATION_PLAN.md` and `migration/backend-inventory.json`.

## Supabase Auth rollout (December 2026)

The first Auth integration is deployed to the existing Supabase project:

- Edge Function: `muathime-auth` (code-based member login, Supabase Auth identity provisioning, and a 12-hour application session).
- The browser login now calls the Edge Function and establishes a Supabase Auth session before showing the dashboard.
- Dashboard restore checks the Supabase Auth user again; logout clears both the application session and Supabase Auth.
- Existing member records are linked through `public.members.auth_user_id`. Existing organisation, member, sales, inventory, and finance records are preserved.
- Public/anon/authenticated SQL table grants have been revoked; the backend service key retains access. RLS remains enabled. Do not add broad public RLS policies to these private finance tables.

### One required secret

In Supabase Dashboard → **Edge Functions → Secrets**, add:

- Name: `MUATHIME_CODE_PEPPER`
- Value: the exact same pepper already used by the current Apps Script authentication code.

Do not generate a replacement pepper: existing organisation and employee access-code hashes depend on the original value. Never put this value in GitHub or browser code. Supabase supplies the project URL and API keys to Edge Functions automatically.

After saving, test the function's configuration with a POST request to:

`https://vdzxrywggbnyuhjejlvt.supabase.co/functions/v1/muathime-auth`

JSON body: `{"action":"health"}`

It should return `configured: true`. Then test CEO login with a valid existing personal CEO code. Do not use the organisation code.

### Migration boundary

This is the Auth bridge, not the completed Apps Script migration. The current `callServer()` application actions still use `google.script.run`; the full GitHub Pages release must wait until the remaining finance/team actions are ported to the Edge Function and tested. Keep the Apps Script deployment available as the rollback path. The GitHub repository is currently public, so do not commit credentials, peppers, service/secret keys, or environment files.
