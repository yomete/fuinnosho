import type { SupabaseClient } from "@supabase/supabase-js";

const LOADED_SELECT = `
  *,
  camera:gear!loaded_films_camera_id_fkey (
    id, name, brand, model
  ),
  film:films!loaded_films_film_id_fkey (
    id, name, brand, iso, format, type, expiration_date, is_bulk_film
  )
`;

export interface LoadedFilmInsert {
  camera_id: string;
  film_id: string;
  user_id: string;
  shot_at_iso?: number | null;
  notes?: string | null;
}

export async function listActiveLoadedFilmsByUser(
  supabase: SupabaseClient,
  userId: string
) {
  return supabase
    .from("loaded_films")
    .select(LOADED_SELECT)
    .eq("user_id", userId)
    .eq("camera.user_id", userId)
    .eq("film.user_id", userId)
    .is("unloaded_at", null)
    .order("loaded_at", { ascending: false });
}

export async function selectLoadedFilmById(
  supabase: SupabaseClient,
  loadedId: string,
  userId: string
) {
  return supabase
    .from("loaded_films")
    .select(LOADED_SELECT)
    .eq("id", loadedId)
    .eq("user_id", userId)
    .eq("camera.user_id", userId)
    .eq("film.user_id", userId)
    .single();
}

export async function selectActiveLoadForCamera(
  supabase: SupabaseClient,
  cameraId: string,
  userId: string
) {
  return supabase
    .from("loaded_films")
    .select("id")
    .eq("camera_id", cameraId)
    .eq("user_id", userId)
    .is("unloaded_at", null)
    .maybeSingle();
}

export async function insertLoadedFilm(
  supabase: SupabaseClient,
  data: LoadedFilmInsert
) {
  return supabase.from("loaded_films").insert(data).select(LOADED_SELECT).single();
}

export async function listCamerasByUser(
  supabase: SupabaseClient,
  userId: string
) {
  return supabase
    .from("gear")
    .select("id, name, brand, model")
    .eq("user_id", userId)
    .eq("type", "camera")
    .order("name", { ascending: true });
}

export async function selectCameraById(
  supabase: SupabaseClient,
  cameraId: string,
  userId: string
) {
  return supabase
    .from("gear")
    .select("id, name, brand, model, type")
    .eq("id", cameraId)
    .eq("user_id", userId)
    .single();
}

/**
 * Every EI a film stock has been loaded at, newest first. Callers collapse this
 * to one value per film to prefill the next load.
 */
export async function listShotAtIsoHistoryByUser(
  supabase: SupabaseClient,
  userId: string
) {
  return supabase
    .from("loaded_films")
    .select("film_id, shot_at_iso, loaded_at")
    .eq("user_id", userId)
    .not("shot_at_iso", "is", null)
    .order("loaded_at", { ascending: false });
}
