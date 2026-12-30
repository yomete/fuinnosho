import type { SupabaseClient } from "@supabase/supabase-js";
import type { Gear } from "@/lib/gear/types";
import type {
  GearToolHandlers,
  MCPToolResult,
  ToolArgumentsByName,
} from "@/lib/mcp/tool-types";
import {
  createGearForUser,
  deleteGearForUser,
  getGearForUser,
  getGearStatsForUser,
  getGearSummaryForUser,
  removeGearReservationForUser,
  reserveGearForTripForUser,
} from "@/lib/gear/service";
import { getTripByIdForUser } from "@/lib/trips/service";

function jsonResult(data: unknown): MCPToolResult {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  };
}

export function createGearToolHandlers(
  supabase: SupabaseClient,
  userId: string
): GearToolHandlers {
  async function createGear(
    args: ToolArgumentsByName["create_gear"]
  ): Promise<MCPToolResult> {
    const {
      name,
      brand,
      type,
      model,
      serial_number,
      purchase_date,
      purchase_price,
      condition = "good",
      notes = "",
    } = args;

    if (!name || !brand || !type || !condition) {
      throw new Error("Missing required fields: name, brand, type, condition");
    }

    const gear = await createGearForUser(supabase, userId, {
      name,
      brand,
      type: type as Gear["type"],
      model,
      serial_number,
      purchase_date,
      purchase_price,
      condition: condition as Gear["condition"],
      notes,
    });

    return jsonResult({
      success: true,
      message: "Gear created successfully",
      gear,
    });
  }

  async function listGear(
    args: ToolArgumentsByName["list_gear"]
  ): Promise<MCPToolResult> {
    const { type, brand, condition, include_trip_reservations = false } = args;

    const gear = await getGearForUser(supabase, userId, { type, brand, condition });

    if (include_trip_reservations && gear && gear.length > 0) {
      // One query for every gear item instead of one round trip per item.
      const { data: reservations, error: reservationsError } = await supabase
        .from("trip_gear")
        .select("gear_id, trips!inner(id, title, start_date, end_date)")
        .eq("trips.user_id", userId)
        .in(
          "gear_id",
          gear.map((item: Gear) => item.id)
        );

      if (reservationsError) {
        throw new Error(
          `Failed to fetch gear reservations: ${reservationsError.message}`
        );
      }

      const reservationsByGear = new Map<string, unknown[]>();
      for (const row of (reservations || []) as Array<{
        gear_id: string;
        trips: unknown;
      }>) {
        const list = reservationsByGear.get(row.gear_id) || [];
        list.push({ trips: row.trips });
        reservationsByGear.set(row.gear_id, list);
      }

      for (const item of gear) {
        (item as Gear & { trip_reservations?: unknown[] }).trip_reservations =
          reservationsByGear.get(item.id) || [];
      }
    }

    const totalValue =
      gear?.reduce(
        (sum: number, item: Gear) => sum + (item.purchase_price || 0),
        0
      ) || 0;
    const gearByType =
      gear?.reduce((acc: Record<string, number>, item: Gear) => {
        acc[item.type] = (acc[item.type] || 0) + 1;
        return acc;
      }, {}) || {};

    return jsonResult({
      summary: {
        total_gear: gear?.length || 0,
        total_value: totalValue,
        gear_by_type: gearByType,
        filters_applied: { type, brand, condition, include_trip_reservations },
      },
      gear: gear || [],
    });
  }

  async function editGear(
    args: ToolArgumentsByName["edit_gear"]
  ): Promise<MCPToolResult> {
    const { gear_id } = args;
    if (!gear_id) {
      throw new Error("gear_id is required");
    }

    const updateData = {
      name: args.name,
      brand: args.brand,
      type: args.type,
      model: args.model,
      serial_number: args.serial_number,
      purchase_date: args.purchase_date,
      purchase_price: args.purchase_price,
      condition: args.condition,
      notes: args.notes,
    };
    const cleanedData = Object.fromEntries(
      Object.entries(updateData).filter(([, value]) => value !== undefined)
    );

    if (Object.keys(cleanedData).length === 0) {
      throw new Error("No fields to update");
    }

    const { data: gear, error } = await supabase
      .from("gear")
      .update(cleanedData)
      .eq("id", gear_id)
      .eq("user_id", userId)
      .select()
      .single();

    if (error) {
      throw new Error(`Failed to update gear: ${error.message}`);
    }
    if (!gear) {
      throw new Error("Gear not found");
    }

    return jsonResult({
      success: true,
      message: "Gear updated successfully",
      gear,
    });
  }

  async function deleteGear(
    args: ToolArgumentsByName["delete_gear"]
  ): Promise<MCPToolResult> {
    const { gear_id } = args;
    if (!gear_id) {
      throw new Error("gear_id is required");
    }

    const gear = await getGearSummaryForUser(supabase, userId, gear_id);

    if (!gear) {
      throw new Error("Gear not found");
    }

    await deleteGearForUser(supabase, userId, gear_id);

    return jsonResult({
      success: true,
      message: `Gear "${gear.brand} ${gear.name}" (${gear.type}) deleted successfully`,
      deleted_gear: {
        id: gear_id,
        name: gear.name,
        brand: gear.brand,
        type: gear.type,
      },
    });
  }

  async function getGearStats(
    args: ToolArgumentsByName["get_gear_stats"]
  ): Promise<MCPToolResult> {
    const { group_by = "type" } = args;

    const { gear, stats } = await getGearStatsForUser(
      supabase,
      userId,
      group_by as keyof Gear
    );

    const totalValue =
      gear?.reduce(
        (sum: number, item: Gear) => sum + (item.purchase_price || 0),
        0
      ) || 0;
    const totalGear = gear?.length || 0;

    return jsonResult({
      grouped_by: group_by,
      total_categories: Object.keys(stats).length,
      overall_summary: {
        total_gear: totalGear,
        total_value: totalValue,
        average_value: totalGear > 0 ? totalValue / totalGear : 0,
      },
      statistics: stats,
    });
  }

  async function reserveGearForTrip(
    args: ToolArgumentsByName["reserve_gear_for_trip"]
  ): Promise<MCPToolResult> {
    const { trip_id, gear_id } = args;

    if (!trip_id || !gear_id) {
      throw new Error("trip_id and gear_id are required");
    }

    const trip = await getTripByIdForUser(supabase, userId, trip_id);
    const gear = await getGearSummaryForUser(supabase, userId, gear_id);

    if (!trip) {
      throw new Error("Trip not found");
    }

    if (!gear) {
      throw new Error("Gear not found");
    }

    const reservation = await reserveGearForTripForUser(
      supabase,
      userId,
      trip_id,
      gear_id
    );

    return jsonResult({
      success: true,
      message: `${gear.brand} ${gear.name} (${gear.type}) reserved for trip "${trip.title}"`,
      reservation: {
        id: reservation.id,
        trip_title: trip.title,
        gear: `${gear.brand} ${gear.name}`,
        gear_type: gear.type,
      },
    });
  }

  async function removeGearReservation(
    args: ToolArgumentsByName["remove_gear_reservation"]
  ): Promise<MCPToolResult> {
    const { trip_id, gear_id } = args;

    if (!trip_id || !gear_id) {
      throw new Error("trip_id and gear_id are required");
    }

    type GearReservationRow = {
      trips: { title: string } | null;
      gear: { name: string; brand: string; type: string } | null;
    };

    const { data: reservation, error: fetchError } = await supabase
      .from("trip_gear")
      .select("trips!inner(title), gear!inner(name, brand, type)")
      .eq("trips.user_id", userId)
      .eq("gear.user_id", userId)
      .eq("trip_id", trip_id)
      .eq("gear_id", gear_id)
      .single<GearReservationRow>();

    if (fetchError || !reservation) {
      throw new Error("Gear reservation not found for this trip");
    }

    const tripTitle = reservation.trips?.title || "";
    const gearName = reservation.gear?.name || "";
    const gearBrand = reservation.gear?.brand || "";
    const gearType = reservation.gear?.type || "";

    await removeGearReservationForUser(supabase, userId, trip_id, gear_id);

    return jsonResult({
      success: true,
      message: `Removed ${gearBrand} ${gearName} (${gearType}) from trip "${tripTitle}"`,
      removed_reservation: {
        gear: `${gearBrand} ${gearName}`,
        gear_type: gearType,
        trip: tripTitle,
      },
    });
  }

  return {
    createGear,
    listGear,
    editGear,
    deleteGear,
    getGearStats,
    reserveGearForTrip,
    removeGearReservation,
  };
}
