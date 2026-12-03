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