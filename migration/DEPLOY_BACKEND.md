# Muathime migration deployment

## Important status
The frontend has been switched from `google.script.run` to the Supabase Edge Function endpoint. The initial Edge Function currently implements organisation registration, personal-code login, session validation, dashboard bootstrap, product create/update/archive, and team listing. Other application actions deliberately return a migration-in-progress error. Do not switch off the old Apps Script deployment yet.

## 1. Configure Edge Function secrets
In Supabase Dashboard → Project Settings → Edge Functions → Secrets, add:
- `SUPABASE_URL` = `https://qjgspxeuzlipshmweepo.supabase.co`
- `SUPABASE_SERVICE_ROLE_KEY` = your current service-role secret (server-side only)
- `MUATHIME_CODE_PEPPER` = the exact existing pepper used by the Apps Script deployment. Do not rotate it during migration or old access-code hashes will stop matching.

Never put the service-role key or pepper in GitHub files, frontend config, or chat.

## 2. Deploy the function
Deploy `supabase/functions/muathime-api/index.ts` as the function named `muathime-api`. The Supabase project is configured in `supabase/config.toml`. If using the Supabase Dashboard editor, create the function with that exact name and paste the complete TypeScript file.

## 3. Configure the public browser key
Edit `public/config.js` and replace `PASTE_SUPABASE_ANON_KEY_HERE` with the project's anon/public publishable key from Supabase Project Settings → API. This key is intentionally public. Never use the service-role key here.

## 4. Test before cutover
Test registration with a disposable organisation, CEO login, dashboard loading, add/edit/archive product, and logout. Test with a non-CEO role to confirm financial figures remain hidden. Then test the remaining modules only after their backend actions are ported.

## 5. GitHub Pages
Enable Pages for this repository/branch using GitHub Actions and the workflow at `.github/workflows/pages.yml`. Private-repository Pages availability depends on the GitHub plan. Do not make the repository public without the owner's explicit approval.
