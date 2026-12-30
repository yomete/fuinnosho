import type { SupabaseClient } from "@supabase/supabase-js";
import type { Trip } from "@/lib/trips/types";

type TripMutation = Partial<Omit<Trip, "id" | "created_at" | "user_id">>;

export async function insertTrip(supabase: SupabaseClient, trip: Trip) {
  return supabase.from("trips").insert([trip]);
}

export async function updateTripById(
  supabase: SupabaseClient,
  tripId: string,
  data: TripMutation,
  userId?: string | null
) {
  let query = supabase.from("trips").update(data).eq("id", tripId);

  if (userId) {
    query = query.eq("user_id", userId);
  }

  return query;
}

export async function selectTripById(
  supabase: SupabaseClient,
  tripId: string,
  userId?: string | null
) {
  let query = supabase.from("trips").select("*").eq("id", tripId);

  if (userId) {
    query = query.eq("user_id", userId);
  }

  return query.single();
}

export async function selectTripTitleById(
  supabase: SupabaseClient,
  tripId: string,
  userId?: string | null
) {
  let query = supabase.from("trips").select("title").eq("id", tripId);

  if (userId) {
    query = query.eq("user_id", userId);
  }

  return query.single();
}

export async function listTripsByUserWithFilmQuantities(
  supabase: SupabaseClient,
  userId: string
) {
  return supabase
    .from("trips")
    .select(`
      *,
      trip_films (
        quantity, films!inner(id)
      )
    `)
    .eq("user_id", userId)
    .eq("trip_films.films.user_id", userId)
    .order("start_date", { ascending: true });
}

export async function deleteTripById(
  supabase: SupabaseClient,
  tripId: string,
  userId?: string | null
) {
  let query = supabase.from("trips").delete().eq("id", tripId);

  if (userId) {
    query = query.eq("user_id", userId);
  }

  return query;
}

export async function selectTripFilmReservation(
  supabase: SupabaseClient,
  userId: string,
  tripId: string,
  filmId: string
) {
  const { data, error } = await supabase
    .from("trip_films")
    .select("quantity, trips!inner(title), films!inner(name, brand)")
    .eq("trips.user_id", userId)
    .eq("films.user_id", userId)
    .eq("trip_id", tripId)
    .eq("film_id", filmId)
    .maybeSingle<{
      quantity: number;
      trips: { title: string };
      films: { name: string; brand: string };
    }>();
  if (error) throw new Error(error.message);
  return data;
}

export async function insertTripFilmReservation(
  supabase: SupabaseClient,
  tripId: string,
  filmId: string,
  quantity: number
) {
  return supabase.from("trip_films").insert([{ trip_id: tripId, film_id: filmId, quantity }]);
}

export async function updateTripFilmReservation(
  supabase: SupabaseClient,
  tripId: string,
  filmId: string,
  quantity: number
) {
  return supabase
    .from("trip_films")
    .update({ quantity })
    .eq("trip_id", tripId)
    .eq("film_id", filmId);
}

export async function deleteTripFilmReservation(
  supabase: SupabaseClient,
  tripId: string,
  filmId: string
) {
  return supabase
    .from("trip_films")
    .delete()
    .eq("trip_id", tripId)
    .eq("film_id", filmId);
}

export async function selectTripWithFilms(
  supabase: SupabaseClient,
  tripId: string,
  userId: string
) {
  return supabase
    .from("trip_films")
    .select(`
      quantity,
      films!inner (
        id,
        name,
        brand,
        iso,
        format,
        type
      )
    `)
    .eq("films.user_id", userId)
    .eq("trip_id", tripId);
}

export async function listFilmsWithAvailabilityByUser(
  supabase: SupabaseClient,
  userId: string
) {
  return supabase
    .from("films_with_availability")
    .select("*")
    .eq("user_id", userId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false });
}

export async function listPastTripsPendingCompletion(
  supabase: SupabaseClient,
  userId: string,
  beforeDate: string
) {
  return supabase
    .from("trips")
    .select("id, title, end_date")
    .eq("user_id", userId)
    .neq("status", "completed")
    .lt("end_date", beforeDate);
}

export async function selectFilmAvailabilityById(
  supabase: SupabaseClient,
  filmId: string,
  userId: string
) {
  return supabase
    .from("films_with_availability")
    .select("id, name, brand, available_count")
    .eq("id", filmId)
    .eq("user_id", userId)
    .maybeSingle();
}
