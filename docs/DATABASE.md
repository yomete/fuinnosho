# Supabase database

Use an empty Supabase development project with synthetic data. The web app, iOS app and MCP tools use the same PostgreSQL schema. The [setup guide](SETUP.md) covers credentials and sign-in.

## Before you start

Use the Supabase dashboard for your own project. Do not use project references in `supabase/.temp` or run migrations from the command line. For a shared project, ask the maintainer which files they have already applied.

The migrations assume that Supabase provides `auth.users`, `auth.uid()` and the `authenticated` role. They also use `gen_random_uuid()` and PL/pgSQL. An empty PostgreSQL database without Supabase Auth is not sufficient.

Use the project owner's SQL Editor with `public` as the target schema. The SQL uses unqualified object names. Check that the Data API exposes `public` to the app. Do not add real or shared data before reviewing [view permissions](#check-access-before-sharing-data).

## Apply the migrations

**Do not replay the files on an existing schema.** Check which files the project already uses. Step 4 requires PostgreSQL 15 or later.

In the development project's SQL Editor, review and run each complete file once, in order. Stop on the first error. Record the filename and error before consulting the project owner. Do not skip a failed statement or rerun the entire sequence.

| Order | File | Dependencies and result |
| --- | --- | --- |
| 1 | [001_initial_schema.sql](../supabase/migrations/001_initial_schema.sql) | Creates seven tables, their policies and grants, the timestamp function and the first `films_with_availability` view. It adds the `film_usage.trip_id` foreign key after creating `trips`. |
| 2 | [202604130001_fix_bulk_film_availability_view.sql](../supabase/migrations/202604130001_fix_bulk_film_availability_view.sql) | Reads `films`, `trip_films` and `trips` from step 1. Replaces the view to count ready bulk cassettes instead of raw stock. |
| 3 | [202608290001_loaded_films.sql](../supabase/migrations/202608290001_loaded_films.sql) | Requires `films`, `gear`, `auth.users` and `update_updated_at_column()` for `loaded_films`. Rebuilds the view with both trip and camera holds. |
| 4 | [202612300001_inventory_transactions.sql](../supabase/migrations/202612300001_inventory_transactions.sql) | Adds `record_film_shot` and `finish_loaded_roll`. Checks holds, records outstanding rolls on trip completion and applies the caller's permissions to the view. |

For an upgrade from step 3, pause inventory changes and apply only step 4. Set `MCP_USER_ID` on each MCP server. Update the web app, iOS app and MCP servers before resuming writes. Older clients still make separate stock and history updates. Step 4 does not change past usage or recalculate completed trips.

## Verify the schema

Run these read-only checks in the same SQL Editor. The first result should have eight rows with `relrowsecurity` set to `true`. The second query should succeed even on an empty project.

```sql
SELECT relname, relrowsecurity
FROM pg_catalog.pg_class
WHERE relnamespace = 'public'::regnamespace
  AND relkind = 'r'
  AND relname IN ('films', 'film_usage', 'gear', 'trips', 'trip_films',
                  'trip_gear', 'feature_flags', 'loaded_films')
ORDER BY relname;

SELECT user_id, deleted_at, total_count, trip_reserved_quantity,
       loaded_quantity, reserved_quantity, available_count
FROM public.films_with_availability
LIMIT 0;
```

The SQL Editor uses elevated privileges. These checks do not prove that signed-in users can access the right rows. Continue with the [signed-in app check](SETUP.md#sign-in-and-check-the-database).

## Check access before sharing data

The migrations enable row level security (RLS) on every application table. Supabase uses `auth.uid()` to identify the signed-in user. Policies check ownership directly or through a related film or trip. The service role bypasses RLS. Keep its key off the browser and mobile app.

Step 4 sets `security_invoker = true` on `films_with_availability`. Earlier versions can use the view owner's permissions and bypass row policies. Check the grants for `anon`, `authenticated` and `service_role` before sharing the project. Sign in separately with two test accounts. Verify that each account sees only its own inventory through the Data API without a client filter.

## Tables and relationships

Every table has a UUID primary key named `id`. `films`, `gear`, `trips`, `feature_flags` and `loaded_films` reference `auth.users.id` through `user_id`. Deleting the Auth user cascades to those rows.

| Table | What a row represents |
| --- | --- |
| `films` | One stock entry. `count` tracks regular rolls. Bulk fields include `bulk_quantity`, `bulk_length_meters`, `calculated_rolls`, `bulk_remaining_exposures`, `spooled_cassettes` and `bulk_rolls_used`. A non-null `deleted_at` marks a soft deletion. |
| `film_usage` | A `shoot`, `spool` or `add` event with a quantity. Access follows `film_id`. Deleting a trip clears the optional `trip_id`. Deleting the film permanently removes its usage. |
| `gear` | One item of equipment. Only a lens can have a `camera_id` pointing to another `gear` row. Deleting that row clears the link. |
| `trips` | A trip with a title, description, dates and status. The end date cannot precede the start date. The [trip service](../src/lib/trips/service.ts) derives the display status from dates unless the trip is complete. |
| `trip_films` | One positive `quantity` per unique `(trip_id, film_id)` pair. |
| `trip_gear` | One packed item per unique `(trip_id, gear_id)` pair. |
| `feature_flags` | One `enabled` value per `(user_id, flag_name)` pair. The initial migration provides no delete policy for signed-in users. |
| `loaded_films` | A roll in a camera, with `film_id`, `camera_id`, optional `shot_at_iso`, notes and timestamps. A partial unique index permits one active roll per camera. |

Reservation policies use trip ownership for reads. Inserts also check ownership of the film or gear. Deleting either parent removes its reservation rows. Permanently deleting a camera or film also removes the corresponding load history.

## How availability works

The final `films_with_availability` view reports one row per film. Unlike the initial view, it includes soft-deleted films. Filter for `deleted_at IS NULL` when you need only active stock.

| Column | Calculation |
| --- | --- |
| `total_count` | Use `spooled_cassettes` for bulk film and `count` otherwise. Treat null as zero. |
| `trip_reserved_quantity` | For each incomplete trip, subtract its logged `shoot` quantity from its reservation for this film. Sum the positive balances. |
| `loaded_quantity` | Count `loaded_films` rows with `unloaded_at IS NULL`. |
| `reserved_quantity` | Add the trip and loaded quantities. |
| `available_count` | Subtract `reserved_quantity` from `total_count`, with a minimum of zero. |

Loading a roll reduces availability without consuming stock. Use `finish_loaded_roll` to release the hold. For `shot`, the same transaction also deducts stock and logs usage. For `unused`, it only releases the hold. Use `record_film_shot` for shots outside a camera load. Both functions reject deductions that would use stock held elsewhere.

Reduce reservations for unused rolls before marking a trip `completed`. The status change records the outstanding quantity for each film in one transaction. A failed deduction leaves the trip and all counts unchanged. Reopening a trip does not undo usage.
