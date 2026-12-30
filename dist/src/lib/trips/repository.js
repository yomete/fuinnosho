export async function insertTrip(supabase, trip) {
    return supabase.from("trips").insert([trip]);
}
export async function updateTripById(supabase, tripId, data, userId) {
    let query = supabase.from("trips").update(data).eq("id", tripId);
    if (userId) {
        query = query.eq("user_id", userId);
    }
    return query;
}
export async function selectTripById(supabase, tripId, userId) {
    let query = supabase.from("trips").select("*").eq("id", tripId);
    if (userId) {
        query = query.eq("user_id", userId);
    }
    return query.single();
}
export async function selectTripTitleById(supabase, tripId, userId) {
    let query = supabase.from("trips").select("title").eq("id", tripId);
    if (userId) {
        query = query.eq("user_id", userId);
    }
    return query.single();
}
export async function listTripsByUserWithFilmQuantities(supabase, userId) {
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
export async function deleteTripById(supabase, tripId, userId) {
    let query = supabase.from("trips").delete().eq("id", tripId);
    if (userId) {
        query = query.eq("user_id", userId);
    }
    return query;
}
export async function selectTripFilmReservation(supabase, userId, tripId, filmId) {
    const { data, error } = await supabase
        .from("trip_films")
        .select("quantity, trips!inner(title), films!inner(name, brand)")
        .eq("trips.user_id", userId)
        .eq("films.user_id", userId)
        .eq("trip_id", tripId)
        .eq("film_id", filmId)
        .maybeSingle();
    if (error)
        throw new Error(error.message);
    return data;
}
export async function insertTripFilmReservation(supabase, tripId, filmId, quantity) {
    return supabase.from("trip_films").insert([{ trip_id: tripId, film_id: filmId, quantity }]);
}
export async function updateTripFilmReservation(supabase, tripId, filmId, quantity) {
    return supabase
        .from("trip_films")
        .update({ quantity })
        .eq("trip_id", tripId)
        .eq("film_id", filmId);
}
export async function deleteTripFilmReservation(supabase, tripId, filmId) {
    return supabase
        .from("trip_films")
        .delete()
        .eq("trip_id", tripId)
        .eq("film_id", filmId);
}
export async function selectTripWithFilms(supabase, tripId, userId) {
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
export async function listFilmsWithAvailabilityByUser(supabase, userId) {
    return supabase
        .from("films_with_availability")
        .select("*")
        .eq("user_id", userId)
        .is("deleted_at", null)
        .order("created_at", { ascending: false });
}
export async function listPastTripsPendingCompletion(supabase, userId, beforeDate) {
    return supabase
        .from("trips")
        .select("id, title, end_date")
        .eq("user_id", userId)
        .neq("status", "completed")
        .lt("end_date", beforeDate);
}
export async function selectFilmAvailabilityById(supabase, filmId, userId) {
    return supabase
        .from("films_with_availability")
        .select("id, name, brand, available_count")
        .eq("id", filmId)
        .eq("user_id", userId)
        .maybeSingle();
}
