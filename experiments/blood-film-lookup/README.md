# Film inventory lookup in Blood

This experiment is a read-only copy of the `get_film_inventory` MCP tool. It uses [Blood](https://github.com/anomalyco/blood). The TypeScript server does not use it.

> **Warning:** The cryptography and TLS in Blood are unaudited. This program sends your Supabase key over that TLS. Do not deploy it. If you test it with a real `SUPABASE_SERVICE_ROLE_KEY`, use a trusted network.

## Build and test

1. Install Blood 0.0.22. Refer to [Get started](https://github.com/anomalyco/blood#get-started).
2. Run these commands in this folder:

   ```sh
   blood test
   blood build film_lookup.main -o ./film_lookup
   ```

## Compare the two servers

The script asks each server for the inventory, with and without availability data. It reports whether the answers are the same.

1. Run `pnpm install` in the repository root.
2. Load your environment variables, then run the script:

   ```sh
   set -a; . ../../.env.local; set +a
   node compare.mjs
   ```

The program uses the same variables as the TypeScript server: `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (or `NEXT_PUBLIC_SUPABASE_ANON_KEY`), `MCP_USER_ID` and `MCP_QUERY_TIMEOUT_MS`.

## Differences from the TypeScript server

- It has one tool and sends only GET requests.
- It opens a new connection for each call. The TypeScript server can use a connection again.
- The text of a connection error is different.
- It rejects an `include_availability` value that is not `true`, `false` or `null`.
- It accepts plain HTTP only from `127.0.0.1` and `localhost`.

## Dependencies

The `mcp` package is not in the Blood 0.0.22 release. `package.blood` pins it to a commit.
