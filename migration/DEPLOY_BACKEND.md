# Muathime Finance — Supabase migration deployment

## Safety first
- Keep the current Google Apps Script /exec deployment online.
- Do not change or replace MUATHIME_CODE_PEPPER; the original value preserves existing CEO and employee code hashes.
- Do not expose a Supabase service-role key or the pepper in GitHub or browser files.
- This branch is not live until the database compatibility SQL and Edge Function have both been deployed and tested.

## 1. Apply the additive database compatibility patch
Open the Supabase SQL Editor at:
https://supabase.com/dashboard/project/qjgspxeuzlipshmweepo/sql/new

Open migration/COMPATIBILITY_FIX.sql in this repository, copy the entire file, paste it into SQL Editor, and run it once. It is designed to be safe to rerun and does not delete existing business records. It adds missing supplier fields, purchase-order tables, product-batch table, credit-sale detail table, database-backed CEO recovery throttling, and atomic database functions.

Do not run any destructive reset or drop-table script.

## 2. Confirm Edge Function secrets
Open Supabase Project Settings → Edge Functions → Secrets.

Keep the existing MUATHIME_CODE_PEPPER exactly as it is. Supabase provides the project URL and service-role credential to Edge Functions at runtime; never paste those into frontend files.

For daily email digests, optionally add:
- RESEND_API_KEY — secret API key from your Resend account.
- MUATHIME_EMAIL_FROM — sender address on a domain verified with Resend.

Email digest will return a clear configuration error until both email secrets are present and the organisation has a valid owner email.

## 3. Deploy the Edge Function
Deploy the complete file supabase/functions/muathime-api/index.ts as a Supabase Edge Function named exactly muathime-api. Keep verify_jwt = false as configured in supabase/config.toml; the function validates its own hashed application session token.

A GitHub commit does not automatically deploy the function to Supabase. Use Supabase CLI or the Supabase Dashboard function editor. Do not report it as deployed until the dashboard shows a successful deployment.

## 4. Confirm the public browser configuration
public/config.js contains only the project URL and publishable key. Both are safe for browser use. Never put SUPABASE_SERVICE_ROLE_KEY, RESEND_API_KEY, or MUATHIME_CODE_PEPPER in this file.

## 5. Test with a disposable organisation first
Before any production cutover, test:
1. Business and Company registration.
2. CEO login, invalid code, organisation-code rejection, CEO recovery, and code rotation.
3. Create employee, login as employee, reissue code, change role, revoke access.
4. CEO, Assistant CEO, Manager, Cashier, and Stock permissions.
5. Manager operational access without finance totals, credit balances, purchase costs, or audit financial data.
6. Product create/edit/archive, stock movement, sales, receipts, split payments, M-Pesa, credit sales, repayment, expenses and shifts.
7. Suppliers, purchase orders, receiving, batches, daily closing, audit and backup.
8. Duplicate sale retry and simultaneous sales against low stock.
9. Confirm existing organisations and all existing personal access codes still work.

## 6. GitHub Pages
The repository is private. Enable Pages using the committed Actions workflow only if the GitHub plan supports Pages for this private repository. Do not make the repository public without explicit permission.

## Current limitation
The source code is committed, but the Edge Function has not been deployed or exercised against the live Supabase project from this workspace. The compatibility SQL must be run and the function deployed before the migration can be considered operational. Keep Apps Script available for rollback until the full test list passes.
