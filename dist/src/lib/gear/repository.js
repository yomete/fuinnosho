export async function insertGear(supabase, data) {
    return supabase.from("gear").insert(data).select().single();
}
export async function updateGearById(supabase, gearId, data, userId) {
    return supabase.from("gear").update(data).eq("id", gearId).eq("user_id", userId);
}
export async function selectGearById(supabase, gearId, userId) {
    return supabase
        .from("gear")
        .select("*")
        .eq("id", gearId)
        .eq("user_id", userId)
        .single();
}
export async function selectGearSummaryById(supabase, gearId, userId) {
    return supabase
        .from("gear")
        .select("id, name, brand, type")
        .eq("id", gearId)
        .eq("user_id", userId)
        .single();
}
export async function listGearByUser(supabase, userId) {
    return supabase
        .from("gear")
        .select("*")
        .eq("user_id", userId)
        .order("type", { ascending: true })
        .order("brand", { ascending: true })
        .order("name", { ascending: true });
}
export async function deleteGearById(supabase, gearId, userId) {
    return supabase.from("gear").delete().eq("id", gearId).eq("user_id", userId);
}
export async function selectGearReservations(supabase, gearId, userId) {
    return supabase
        .from("trip_gear")
        .select("trips!inner(title, start_date, end_date)")
        .eq("trips.user_id", userId)
        .eq("gear_id", gearId);
}
export async function selectTripGearReservation(supabase, tripId, gearId) {
    return supabase
        .from("trip_gear")
        .select("*")
        .eq("trip_id", tripId)
        .eq("gear_id", gearId)
        .single();
}
export async function insertTripGearReservation(supabase, tripId, gearId) {
    return supabase
        .from("trip_gear")
        .insert({ trip_id: tripId, gear_id: gearId })
        .select()
        .single();
}
export async function deleteTripGearReservation(supabase, tripId, gearId) {
    return supabase
        .from("trip_gear")
        .delete()
        .eq("trip_id", tripId)
        .eq("gear_id", gearId);
}
export async function selectGearForTrip(supabase, tripId, userId) {
    return supabase
        .from("trip_gear")
        .select("*, gear!inner(*)")
        .eq("gear.user_id", userId)
        .eq("trip_id", tripId);
}
