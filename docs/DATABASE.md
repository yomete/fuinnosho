# Supabase database

Use an empty Supabase development project with synthetic data. The web app, iOS app and MCP tools use the same PostgreSQL schema. The [setup guide](SETUP.md) covers credentials and sign-in.

## Before you start

Use the Supabase dashboard for your own project. Do not use project references in `supabase/.temp` or run migrations from the command line. For a shared project, ask the maintainer which files they have already applied.

The migrations assume that Supabase provides `auth.users`, `auth.uid()` and the `authenticated` role. They also use `gen_random_uuid()` and PL/pgSQL. An empty PostgreSQL database without Supabase Auth is not sufficient.

Use the project owner's SQL Editor with `public` as the target schema. The SQL uses unqualified object names. Check that the Data API exposes `public` to the app. Do not add real or shared data before reviewing [view permissions](#check-access-before-sharing-data).

## Apply the migrations

**Do not replay the files on an existing schema.** The initial migration adds a named constraint, triggers and policies without checking whether they exist. Both later migrations drop and recreate the availability view.

In the development project's SQL Editor, review and run each complete file once, in order. Stop on the first error. Record the filename and error before consulting the project owner. Do not skip a failed statement or rerun the entire sequence.

| Order | File | Dependencies and result |
| --- | --- | --- |
| 1 | [001_initial_schema.sql](../supabase/migrations/001_initial_schema.sql) | Creates seven tables, their policies and grants, the timestamp function and the first `films_with_availability` view. It adds the `film_usage.trip_id` foreign key after creating `trips`. |
| 2 | [202604130001_fix_bulk_film_availability_view.sql](../supabase/migrations/202604130001_fix_bulk_film_availability_view.sql) | Reads `films`, `trip_films` and `trips` from step 1. Replaces the view to count ready bulk cassettes instead of raw stock. |
| 3 | [202608290001_loaded_films.sql](../supabase/migrations/202608290001_loaded_films.sql) | Requires `films`, `gear`, `auth.users` and `update_updated_at_column()` for `loaded_films`. Rebuilds the view with both trip and camera holds. Keep this version last. |

Step 3 includes the bulk calculation from step 2. Applying step 2 last removes the camera counts from the view, even if `loaded_films` exists. The migrations create no Auth accounts and insert no inventory.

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

**The view can bypass table policies.** The files grant `SELECT` on `films_with_availability` to `authenticated` without setting `security_invoker`. PostgreSQL normally uses the view owner's permissions on the underlying tables. If that owner bypasses RLS, callers can see other users' inventory. The `user_id` filter in the [app query](../src/lib/trips/repository.ts) does not protect direct API access.

Before sharing the project, have the owner review grants to `anon` and `authenticated`. On PostgreSQL 15 or later, ask the owner to set `security_invoker = true` on the final view. Verify that two separate test users can each read only their own rows through the Data API, even without a client filter. Recheck after any view replacement.

The files grant access explicitly to `authenticated`, not `service_role`. If the optional seed or demo reports a permission error, have the owner check the project's default grants. Bypassing RLS does not replace SQL privileges.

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
| `trip_reserved_quantity` | Sum `trip_films.quantity` for trips whose stored status is not `completed`. A past date alone does not release a reservation. |
| `loaded_quantity` | Count `loaded_films` rows with `unloaded_at IS NULL`. |
| `reserved_quantity` | Add the trip and loaded quantities. |
| `available_count` | Subtract `reserved_quantity` from `total_count`, with a minimum of zero. |

Loading a roll reduces availability without consuming stock. The [loaded film service](../src/lib/loaded/service.ts) sets `unloaded_at` and `outcome` together. For `unused`, it releases the hold. For `shot`, it also calls the [film service](../src/lib/films/service.ts) to reduce stock and log usage. No database trigger consumes a roll when you update `outcome` directly.
