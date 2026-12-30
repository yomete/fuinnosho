# Fuinnosho MCP server

Connect an assistant to your Supabase inventory through the Model Context Protocol (MCP). Choose [local stdio](#local-setup-with-claude-desktop) or [remote HTTP](#remote-setup-with-oauth). Both offer the same [30 tools](#tool-reference) for film, cameras, trips and gear.

Use a trusted client and a single owner's inventory. Both connections allow changes, including deletions. Neither uses the account signed into the web app.

## Server environment and access

Set the variables on the machine running the MCP server. Local stdio uses the Node process environment. Remote HTTP uses the Next.js deployment environment. Never put the service role key, API token or signing secret in a `NEXT_PUBLIC_` variable.

| Variable | When to set it |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Required for database access. Use the URL of the Supabase project that holds your inventory. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Required unless you provide a service role key. The server connects anonymously, so database policies can hide rows or reject writes. |
| `SUPABASE_SERVICE_ROLE_KEY` | Alternative to the anon key. It takes precedence if both are present and bypasses row level security (RLS). Keep it private. |
| `MCP_USER_ID` | Set this to the owner's Supabase Auth UUID for both connections. The server can start without it, but the behavior differs below. |
| `MCP_QUERY_TIMEOUT_MS` | Optional. Each Supabase request times out after 10,000 milliseconds by default. One tool call can make several requests. |
| `MCP_API_TOKEN` | Required for remote access only. Use a long, random secret for the authorization page and direct bearer access. |
| `MCP_OAUTH_SECRET` | Optional, remote only. The server derives its OAuth signing key from this secret or, by default, from `MCP_API_TOKEN`. |

`MCP_USER_ID` selects an owner for tools that check it. It does not authenticate a Supabase user or limit the database key's permissions. For example, `filter_films` does not filter by owner, and `edit_trip` updates by trip ID alone. Do not use a service role key to isolate users in a shared database.

If you omit `MCP_USER_ID`:

- **Local:** On the first tool call other than `ping`, the server looks up one visible `trips.user_id` and keeps it for the process. The query has no sort order, so it can select the wrong owner. If the lookup fails or finds no ID, the call fails, even for reads. The local server refuses writes without a resolved ID.
- **Remote:** The HTTP route passes an empty user ID to the tools. It does not look up a trip or apply the local write check. Some queries can read or change records without an owner filter. Loaded film tools reject the call.

## Local setup with Claude Desktop

Claude Desktop starts a Node process and communicates over standard input and output. You do not need a web server or OAuth credentials.

1. Use Node.js 22.13 or newer and pnpm 10.11.0. Run these commands from the repository root:

   ```sh
   pnpm install --frozen-lockfile
   pnpm build:mcp
   ```

2. Create a private `fuinnosho.env` file outside the repository. Restrict access to your account. Replace the placeholders with values from your project:

   ```dotenv
   NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=<project-anon-key>
   MCP_USER_ID=<owner-uuid>
   ```

   The anon key does not grant access to rows that require a signed-in user. For a trusted, single-owner setup that needs privileged access, replace the anon key line with `SUPABASE_SERVICE_ROLE_KEY=<private-service-role-key>`.

3. Open Claude Desktop's developer settings and edit `claude_desktop_config.json`. Merge the server entry from [the example config](claude_desktop_config_example.json) into `mcpServers`. Replace both absolute paths with the paths to your private file and `dist/mcp-server.js`. If Claude cannot find `node`, use the absolute path to the Node executable.
4. Fully quit and reopen Claude Desktop. Repeat after each build or configuration change.

Node reads the private file through `--env-file`. Existing process variables take precedence. The local server does not automatically load the web app's `.env.local`.

## Remote setup with OAuth

The deployed Next.js app serves Streamable HTTP at `https://your-app.example/api/mcp/mcp`. Replace `your-app.example` with your deployment's HTTPS host. Keep both `mcp` path segments. You do not need the local build or desktop config.

1. Set the database variables, `MCP_USER_ID` and `MCP_API_TOKEN` on the deployment. Redeploy after changing them.
2. In Claude, open Settings, then Connectors, then Add custom connector. Enter the endpoint URL. Leave the advanced OAuth fields empty and select Connect.
3. Verify the HTTPS host and the requesting client on the Fuinnosho authorization page. Enter `MCP_API_TOKEN` there and select Allow access. Never enter a Supabase key or the OAuth signing secret.

Fuinnosho supports OAuth discovery, dynamic client registration and the authorization code flow with PKCE (S256). The connector receives access and refresh tokens, not a Supabase session. All authorized clients use the same server configuration. OAuth does not provide per-user or read-only access.

A trusted client that supports custom headers can instead send `Authorization: Bearer <MCP_API_TOKEN>` over HTTPS. Use its secret store. Keep credentials out of chat, URLs, shell history and tracked files.

To revoke direct bearer access, rotate `MCP_API_TOKEN` and redeploy. By default, that also invalidates OAuth tokens. If you configured `MCP_OAUTH_SECRET`, rotate it too to invalidate existing OAuth tokens. Reconnect clients after rotation.

## Check the connection

Ask the client to call `ping` with `{}`. It returns `ok` and `server_version` without querying Supabase. Local `ping` can succeed in test mode without database credentials. Remote requests still require authentication and server configuration.

Next, ask for `get_film_inventory` with `{"include_availability": true}`. Check that you recognize the inventory before approving any changes. If the result is empty or unexpected, check the project, owner ID and database permissions. If a write times out, check the records before retrying. The database may already have applied the change.

## Tool reference

Both [stdio](mcp-server.ts) and [HTTP](src/app/api/mcp/%5Btransport%5D/route.ts) register the tools in [`TOOL_DEFINITIONS`](src/lib/mcp/tools.ts). Use the client's tool list for the full input schemas.

| Task | Read | Write |
| --- | --- | --- |
| Server status | `ping` | None |
| Film inventory | `get_film_inventory`, `filter_films`, `check_low_stock`, `get_film_stats` | `create_film`, `edit_film`, `delete_film` |
| Film usage and bulk stock | `get_film_usage_history` | `update_film_quantity`, `spool_bulk_film` |
| Loaded rolls | `get_loaded_films` | `load_film`, `unload_film` |
| Trips | `list_trips`, `get_trip_details` | `create_trip`, `edit_trip`, `delete_trip` |
| Film reservations | `get_films_with_availability` | `reserve_film_for_trip`, `update_film_reservation_quantity`, `remove_film_reservation` |
| Gear | `list_gear`, `get_gear_stats` | `create_gear`, `edit_gear`, `delete_gear` |
| Gear reservations | See trip details or the gear list. | `reserve_gear_for_trip`, `remove_gear_reservation` |

## Example requests

Use IDs from the read tools rather than guessing. Ask the client to confirm the records and quantities before it writes.

- **Check stock:** "Show me 35mm film at ISO 400 or faster with at least one roll in stock." Use `filter_films` with `{"format":"35mm","iso_min":400,"in_stock_only":true}`. Stock can include rolls already loaded or reserved. Check `available_count` in `get_films_with_availability` before reserving rolls.
- **Check gear:** "Which cameras have I already reserved for trips?" Use `list_gear` with `{"type":"camera","include_trip_reservations":true}`.
- **Pack for a trip:** "Find my Kyoto trip. Show the reserved gear and check whether I can add two rolls of Portra 400." Use `list_trips`, `get_trip_details` and `get_films_with_availability`. `reserve_film_for_trip` adds rolls to an existing reservation. `update_film_reservation_quantity` sets the new total.
- **Finish a roll:** "Which roll is in my F3? Ask before marking it as shot." Use the `loaded_id` from `get_loaded_films` with `unload_film`. The `shot` outcome consumes one roll and logs usage. The `unused` outcome releases the hold without changing the count.
- **Correct a count:** "I counted five rolls of Tri-X, not four. Correct the count without logging a shoot." Use `edit_film` with `count: 5`. For rolls shot outside the loaded film workflow, use `update_film_quantity` with `film_id`, a positive `quantity` and a `usage_note`. Do not record a roll again after unloading it as shot.
- **Spool bulk film:** "I spooled 72 exposures into two cassettes. Show me the bulk stock before recording the change." Use `spool_bulk_film` with the selected `film_id`, `exposures_to_spool: 72`, `cassettes_created: 2` and a `spool_note`.
