# Run Fuinnosho locally

Use a separate Supabase project with test data. For normal sign-in, you need only the project URL and its public key. You do not need the service role key or sample data.

## Install the web app

Use Node.js 22.13+ on an LTS release and pnpm 10.11.0. [package.json](../package.json) pins the pnpm version. If you use Corepack, run `corepack enable` before the first pnpm command.

```sh
git clone https://github.com/yomete/fuinnosho.git
cd fuinnosho
node --version
pnpm --version
pnpm install --frozen-lockfile
cp .env.example .env.local
```

If you only need the unit tests, run `pnpm test --run` after installation. You can skip Supabase setup for those tests.

## Prepare a development project

1. Create a project in the [Supabase dashboard](https://supabase.com/dashboard). If you already have a development project, confirm its schema version with the owner.
2. Follow the [database setup and checks](DATABASE.md) before opening the app. The first SQL file alone does not support loaded film.
3. Enable email and password sign-in in Supabase Auth. Under **Authentication > Users**, create a test user with a confirmed email and a password of at least eight characters.
4. Open the project's **Connect** dialog or API settings. Copy the project URL and public key into `.env.local` at the repository root.

| Variable | Value |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Use the HTTPS project URL, not a PostgreSQL connection string. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Use the publishable key or legacy `anon` key from the same project. |
| `NEXT_PUBLIC_DEMO_MODE` | Leave this setting at `false` for your own account. |

Next.js exposes `NEXT_PUBLIC_` values to the browser. Never put a secret in these variables. Keep credentials out of Git and [the example file](../.env.example). Restart the server after changing `.env.local`.

## Sign in and check the database

Run `pnpm dev` from the repository root. Open `/login` at the address Next.js prints (normally `http://localhost:3000`). Sign in with the confirmed test account.

1. Open `/films`. A new account should show **Film Inventory** with zero rolls ready to shoot.
2. Add a film with two rolls and a future expiration date. Reload the page to check that the film persists.
3. Add a camera in `/gear`. Load one roll into that camera in `/now`.
4. Return to `/films`. Expect one available roll. Finish the roll as unused in `/now` and check that both rolls are available again.

If `/films` or `/now` reports a missing table or view, check the [migration order](DATABASE.md#apply-the-migrations). For permission errors, verify the session, project and grants. Do not disable row level security or substitute an admin key.

### Test registration by email

Skip this section if you created a confirmed user in the dashboard. To test `/register`, enable new signups and configure email delivery to your test address.

In **Authentication > URL Configuration**, set the Site URL to the local app origin. Allow `http://localhost:3000/auth/confirm` as a redirect URL. Adjust the origin in both places if the port differs.

The [registration form](../src/components/auth/register-form.tsx) requests `/auth/confirm`. The [confirmation handler](../src/app/auth/confirm/route.ts) requires `token_hash` and `type`. A link with only `code` redirects to `/error`. If email confirmation is enabled, use this link in the Supabase **Confirm signup** email template:

```html
<a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&amp;type=email">Confirm email</a>
```

Register with a fresh address and open the confirmation link. The migrations do not configure Auth or email templates.

## Optional demo data

**Use a disposable project only.** `pnpm seed` deletes data even when `NEXT_PUBLIC_DEMO_MODE=false`. Some deletes match fixed IDs without checking the owner. The script does not use a transaction or check the delete results.

1. Complete the database setup first. Check that the project URL and `SUPABASE_SERVICE_ROLE_KEY` both belong to the disposable project.
2. Set the service role key in `.env.local` for the seed script and demo server. Use plain `NAME=value` lines without quotes or inline comments. The script gives nonempty shell variables priority over the file.
3. Run `pnpm seed` from the repository root. Restart `pnpm dev` and open `/demo`, which redirects to `/demo/films`.

[The script](../scripts/seed.ts) creates the fixed demo Auth user if missing. It sets no password. It clears records by seed ID and removes the demo user's trips, gear and films. Related usage, reservations and loaded rolls can disappear through cascading deletes.

[The sample data](../src/lib/seed-data.ts) contains eight films, eight gear items, three trips, six film reservations and seven gear reservations. The script inserts no usage history or loaded rolls. It does not populate your personal account. The [demo reset endpoint](../src/app/api/reset-demo/route.ts) replaces demo data but does not create the Auth user.

All demo visitors share one account. [The proxy](../src/proxy.ts) enables `/demo` routes even when global demo mode is off. Setting `NEXT_PUBLIC_DEMO_MODE=true` also bypasses normal sign-in checks for the app. Remove the admin key and restart the server when you finish testing the demo.

## Other optional settings

Keep these settings on the server or in the relevant script's environment. Leave unused settings commented out.

| Feature | Configuration |
| --- | --- |
| [Inventory API](../src/app/api/inventory/route.ts) | `FILM_API_SECRET` and `SUPABASE_SERVICE_ROLE_KEY`. The API accepts the secret in the `key` query parameter and can read across users. URLs can appear in logs. Without the secret, requests return 401. |
| [Film recommendation action](../src/app/actions/get-film-recommendation.ts) | `OPENAI_API_KEY`. The action creates the OpenAI client on import and includes film data in its request. Normal inventory use does not call it. |
| [MCP client](../src/lib/mcp/supabase.ts) | Set `MCP_USER_ID` to the intended Auth user UUID. Use the project URL and service role key for data access. The fallback public key does not sign in that user. `MCP_QUERY_TIMEOUT_MS` defaults to `10000` per request. |
| [Remote MCP authentication](../src/lib/mcp/oauth.ts) | Set a private `MCP_API_TOKEN`. The server derives its signing key from `MCP_OAUTH_SECRET` if set, otherwise from the token. The [stdio server](../mcp-server.ts) reads its process environment, not `.env.local` automatically. |
| [iOS and mobile checks](../ios/README.md) | Native app configuration is separate. The optional `MOBILE_*` settings in `.env.example` control the scripts. Pass probe and write switches to [the verification script](../scripts/verify-mobile.sh) through the shell. |

## Local checks

Run `pnpm lint` and `pnpm test --run` for a single pass. `pnpm test` starts Vitest in watch mode in an interactive terminal. Use `pnpm build` to check the production build. The [root layout](../src/app/layout.tsx) uses Google Fonts, so the build can require network access.

Only run browser tests against disposable data. Install browsers with `pnpm exec playwright install`, then run `pnpm test:e2e`. [Playwright](../playwright.config.ts) starts or reuses a server on port 3000. The [film](../e2e/film-lifecycle.spec.ts) and [trip](../e2e/trip-planning.spec.ts) login helpers skip tests on a login redirect instead of signing in. Check the skipped count before relying on the results.
