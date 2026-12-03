# muathime-api Edge Function

This folder is reserved for the production Deno TypeScript API. The function is intentionally not stubbed with fake success responses: all current app actions need a real port from `legacy/Code.gs` before the frontend can be switched to it.

Required production secrets/configuration:

- `MUATHIME_CODE_PEPPER` — the exact existing pepper value, copied securely from the current server configuration; never commit it.
- Supabase project URL and server secret key — use the Edge Function environment values provided by Supabase where available. Never send the secret key to the browser.

Do not deploy an empty function as the production API.