import { describe, it, expect, vi, afterEach } from "vitest";
import {
  createConfiguredToolRunner,
  createToolHandlers,
  runTool,
  TOOL_DEFINITIONS,
} from "@/lib/mcp/tools";
import { createGearForUser, updateGearForUser } from "@/lib/gear/service";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ToolHandlersByName } from "@/lib/mcp/tool-types";

type FakeResponse = { data?: unknown; error?: { message: string } | null; count?: number };

// A fake Supabase client. Each `from(table)` call takes the next queued
// response for that table; every builder method returns the same chain.
function fakeSupabase(queues: Record<string, FakeResponse[]>) {
  const calls: Array<{ table: string; method: string; args: unknown[] }> = [];

  function from(table: string) {
    const response = queues[table]?.shift() ?? { data: null, error: null };
    const chain: Record<string, unknown> = {
      then: (resolve: (value: FakeResponse) => unknown) =>
        Promise.resolve({ error: null, ...response }).then(resolve),
    };
    for (const method of [
      "select", "insert", "update", "delete", "eq", "neq", "in", "gte", "lt",
      "order", "limit", "single", "maybeSingle", "is", "lte",
    ]) {
      chain[method] = (...args: unknown[]) => {
        calls.push({ table, method, args });
        return chain;
      };
    }
    return chain;
  }

  return { client: { from } as unknown as SupabaseClient, calls };
}

function parse(result: { content: Array<{ text: string }> }) {
  return JSON.parse(result.content[0].text);
}

function isoDaysFromToday(offset: number) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

const USER = "user-1";

describe("MCP account isolation", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it.each([undefined, "  ", "not-a-uuid"])(
    "allows only ping without a valid MCP_USER_ID (%s)",
    async (owner) => {
      vi.stubEnv("MCP_USER_ID", owner);
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.invalid");
      vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-key");
      const fetch = vi.fn();
      vi.stubGlobal("fetch", fetch);
      const run = createConfiguredToolRunner();

      for (const { name } of TOOL_DEFINITIONS) {
        const result = await run(name, { user_id: USER });
        if (name === "ping") {
          expect(parse(result).ok).toBe(true);
        } else {
          expect(result.isError, name).toBe(true);
          expect(result.content[0].text, name).toContain("MCP_USER_ID");
        }
      }
      expect(fetch).not.toHaveBeenCalled();
    }
  );

  it("sends the configured owner on a service-key film query", async () => {
    const owner = "12345678-1234-4234-9234-123456789abc";
    vi.stubEnv("MCP_USER_ID", ` ${owner} `);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.invalid");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-key");
    const fetch = vi.fn<(url: string) => Promise<Response>>().mockResolvedValue(Response.json([]));
    vi.stubGlobal("fetch", fetch);
    const run = createConfiguredToolRunner();

    const result = await run("filter_films", { brand: "Kodak", user_id: "other" });
    expect(result.isError).toBeFalsy();
    expect(fetch).toHaveBeenCalledTimes(1);
    const query = new URL(fetch.mock.calls[0][0]).searchParams;
    expect(query.getAll("user_id")).toEqual([`eq.${owner}`]);
    expect(query.get("brand")).toBe("ilike.%Kodak%");
  });

  it.each(["get_film_inventory", "check_low_stock", "get_film_stats"])(
    "%s filters films before returning totals",
    async (name) => {
      const { client, calls } = fakeSupabase({ films: [{ data: [] }] });
      const result = await runTool(createToolHandlers(client, USER), name, {});
      expect(result.isError).toBeFalsy();
      expect(calls).toContainEqual({ table: "films", method: "eq", args: ["user_id", USER] });
      expect(calls).toContainEqual({ table: "films", method: "is", args: ["deleted_at", null] });
    }
  );

  it.each([
    ["edit_film", { count: 1 }],
    ["delete_film", {}],
    ["update_film_quantity", { quantity: 1, usage_note: "shot" }],
    ["spool_bulk_film", { exposures_to_spool: 36, cassettes_created: 1, spool_note: "one" }],
  ] as const)("%s stops at the scoped film lookup for a foreign id", async (name, args) => {
    const { client, calls } = fakeSupabase({ films: [{ data: null }] });
    const result = await runTool(createToolHandlers(client, USER), name, { film_id: "foreign", ...args });
    expect(result.content[0].text).toContain("Film not found");
    expect(calls).toContainEqual({ table: "films", method: "eq", args: ["user_id", USER] });
    expect(calls.every((call) => call.table === "films")).toBe(true);
    expect(calls.some((call) => call.method === "update")).toBe(false);
  });

  it.each([
    ["edit_trip", "trips", "trip_id", { status: "completed" }],
    ["edit_gear", "gear", "gear_id", { notes: "new" }],
  ] as const)("%s cannot transfer ownership or edit undeclared columns", async (name, table, id, fields) => {
    const { client, calls } = fakeSupabase({ [table]: [{ data: { id: "owned" } }] });
    const result = await runTool(createToolHandlers(client, USER), name, {
      [id]: "owned", ...fields, user_id: "other", id: "other", camera_id: "foreign",
    });
    expect(result.isError).toBeFalsy();
    expect(calls).toContainEqual({ table, method: "update", args: [fields] });
    expect(calls).toContainEqual({ table, method: "eq", args: ["id", "owned"] });
    expect(calls).toContainEqual({ table, method: "eq", args: ["user_id", USER] });
  });

  it("filters both kinds of related items when showing trip details", async () => {
    const { client, calls } = fakeSupabase({ trips: [{ data: { id: "t1" } }] });
    await createToolHandlers(client, USER).get_trip_details({ trip_id: "t1" });
    expect(calls).toContainEqual({ table: "trips", method: "eq", args: ["user_id", USER] });
    for (const related of ["films", "gear"]) {
      const table = `trip_${related}`;
      expect(calls).toContainEqual({ table, method: "select", args: [expect.stringContaining(`${related}!inner`)] });
      expect(calls).toContainEqual({ table, method: "eq", args: [`${related}.user_id`, USER] });
    }
  });

  it("does not reveal another account's available stock when reserving", async () => {
    const { client, calls } = fakeSupabase({
      trips: [{ data: { title: "Lisbon" } }],
      films_with_availability: [{ data: null }],
    });
    await expect(createToolHandlers(client, USER).reserve_film_for_trip({
      trip_id: "t1", film_id: "foreign", quantity: 1,
    })).rejects.toThrow("Film not found");
    for (const table of ["trips", "films_with_availability"]) {
      expect(calls).toContainEqual({ table, method: "eq", args: ["user_id", USER] });
    }
    expect(calls.some((call) => call.table === "trip_films")).toBe(false);
  });

  it("checks only owned trips for reservations before deleting gear", async () => {
    const gear = { id: "g1", name: "CL", brand: "Leica", type: "camera" };
    const { client, calls } = fakeSupabase({
      gear: [{ data: gear }, { data: gear }],
      trip_gear: [{ data: [{ trips: { title: "Lisbon", start_date: isoDaysFromToday(5) } }] }],
    });
    await expect(createToolHandlers(client, USER).delete_gear({ gear_id: "g1" })).rejects.toThrow("Lisbon");
    expect(calls).toContainEqual({ table: "trip_gear", method: "eq", args: ["trips.user_id", USER] });
    expect(calls.some((call) => call.method === "delete")).toBe(false);
  });

  it.each([
    ["remove_film_reservation", "films"],
    ["update_film_reservation_quantity", "films"],
    ["remove_gear_reservation", "gear"],
  ])("%s requires both owners before mutating a reservation", async (name, related) => {
    const { client, calls } = fakeSupabase({});
    const result = await runTool(createToolHandlers(client, USER), name, {
      trip_id: "t1", film_id: "f1", gear_id: "g1", quantity: 1,
    });
    expect(result.isError).toBe(true);
    const table = `trip_${related}`;
    for (const parent of ["trips", related]) {
      expect(calls).toContainEqual({ table, method: "select", args: [expect.stringContaining(`${parent}!inner`)] });
      expect(calls).toContainEqual({ table, method: "eq", args: [`${parent}.user_id`, USER] });
    }
    expect(calls.some((call) => ["update", "delete"].includes(call.method))).toBe(false);
  });

  it("does not fall back to foreign IDs when loaded film joins are filtered", async () => {
    const row = { id: "roll", film_id: "foreign-film", camera_id: "foreign-camera", camera: null, film: null };
    const { client } = fakeSupabase({
      gear: [{ data: [] }],
      loaded_films: [{ data: [row] }, { data: [row] }],
    });
    const result = await createToolHandlers(client, USER).get_loaded_films({});
    expect(result.content[0].text).not.toContain("foreign-");
  });

  it("does not link a lens to another user's camera on creation or update", async () => {
    const { client, calls } = fakeSupabase({});
    const lens = { name: "50mm", brand: "Leica", type: "lens", condition: "good", camera_id: "foreign" } as const;
    await expect(createGearForUser(client, USER, lens)).rejects.toThrow("Gear not found");
    await expect(updateGearForUser(client, USER, "g1", lens)).rejects.toThrow("Gear not found");
    expect(calls).toContainEqual({ table: "gear", method: "eq", args: ["user_id", USER] });
    expect(calls.some((call) => ["insert", "update"].includes(call.method))).toBe(false);
  });
});

describe("list_trips", () => {
  afterEach(() => vi.useRealTimers());
  it("returns a trip whose dates span today as ongoing", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-05T23:30:00-07:00"));
    const trips = [
      { id: "past", title: "Past", start_date: isoDaysFromToday(-10), end_date: isoDaysFromToday(-5), status: "past", trip_films: [] },
      { id: "now", title: "Now", start_date: isoDaysFromToday(-2), end_date: isoDaysFromToday(3), status: "ongoing", trip_films: [{ quantity: 2 }] },
      { id: "ends-today", title: "Ends today", start_date: isoDaysFromToday(-1), end_date: isoDaysFromToday(0), status: "ongoing", trip_films: [] },
      { id: "next", title: "Next", start_date: isoDaysFromToday(5), end_date: isoDaysFromToday(8), status: "upcoming", trip_films: [] },
    ];
    const { client } = fakeSupabase({ trips: [{ data: trips }, { data: trips }] });
    const handlers = createToolHandlers(client, USER);

    const withoutPast = parse(await handlers.list_trips({ include_past: false }));
    expect(withoutPast.ongoing_trips.map((t: { id: string }) => t.id).sort()).toEqual(["ends-today", "now"]);
    expect(withoutPast.upcoming_trips.map((t: { id: string }) => t.id)).toEqual(["next"]);
    expect(withoutPast.past_trips).toEqual([]);
    expect(withoutPast.summary).toEqual({ total_trips: 4, upcoming_trips: 1, ongoing_trips: 2, past_trips: 1 });

    const withPast = parse(await handlers.list_trips({ include_past: true }));
    expect(withPast.past_trips.map((t: { id: string }) => t.id)).toEqual(["past"]);
  });
});

describe("list_gear with include_trip_reservations", () => {
  it("fetches reservations for all gear in one query and attaches them", async () => {
    const gear = [
      { id: "g1", name: "CL", brand: "Leica", type: "camera", purchase_price: 100 },
      { id: "g2", name: "Nokton", brand: "Voigtländer", type: "lens", purchase_price: 50 },
      { id: "g3", name: "Meter", brand: "Revue", type: "accessory", purchase_price: 5 },
    ];
    const reservations = [
      { gear_id: "g1", trips: { id: "t1", title: "Dubrovnik", start_date: "2026-10-13", end_date: "2026-10-16" } },
      { gear_id: "g1", trips: { id: "t2", title: "Lisbon", start_date: "2026-09-22", end_date: "2026-09-26" } },
      { gear_id: "g2", trips: { id: "t1", title: "Dubrovnik", start_date: "2026-10-13", end_date: "2026-10-16" } },
    ];
    const { client, calls } = fakeSupabase({
      gear: [{ data: gear }],
      trip_gear: [{ data: reservations }],
    });
    const handlers = createToolHandlers(client, USER);

    const result = parse(await handlers.list_gear({ include_trip_reservations: true }));

    expect(calls.filter((c) => c.table === "trip_gear" && c.method === "select")).toHaveLength(1);
    expect(calls).toContainEqual({ table: "trip_gear", method: "eq", args: ["trips.user_id", USER] });
    expect(calls.find((c) => c.table === "trip_gear" && c.method === "in")?.args).toEqual(["gear_id", ["g1", "g2", "g3"]]);
    expect(result.summary.total_gear).toBe(3);
    const byId = Object.fromEntries(result.gear.map((g: { id: string; trip_reservations: unknown[] }) => [g.id, g.trip_reservations]));
    expect(byId.g1.map((r: { trips: { title: string } }) => r.trips.title)).toEqual(["Dubrovnik", "Lisbon"]);
    expect(byId.g2).toHaveLength(1);
    expect(byId.g3).toEqual([]);
  });

  it("surfaces a query error instead of returning partial data", async () => {
    const { client } = fakeSupabase({
      gear: [{ data: [{ id: "g1", name: "CL", brand: "Leica", type: "camera" }] }],
      trip_gear: [{ data: null, error: { message: "boom" } }],
    });
    const handlers = createToolHandlers(client, USER);
    await expect(handlers.list_gear({ include_trip_reservations: true })).rejects.toThrow("Failed to fetch gear reservations: boom");
  });
});

describe("reservation messages name the film, gear, and trip", () => {
  it("remove_film_reservation reads the joined trip and film objects", async () => {
    const { client } = fakeSupabase({
      trip_films: [
        { data: { quantity: 1, trips: { title: "Dubrovnik" }, films: { name: "Portra 800", brand: "Kodak" } } },
      ],
      trips: [{ data: { id: "t1", title: "Dubrovnik" } }],
    });
    const handlers = createToolHandlers(client, USER);

    const result = parse(await handlers.remove_film_reservation({ trip_id: "t1", film_id: "f1" }));
    expect(result.message).toBe('Removed 1 roll(s) of Kodak Portra 800 from trip "Dubrovnik"');
    expect(result.removed_reservation).toEqual({ quantity: 1, film: "Kodak Portra 800", trip: "Dubrovnik" });
  });

  it("update_film_reservation_quantity reads the joined objects", async () => {
    const { client } = fakeSupabase({
      trip_films: [
        { data: { quantity: 1, trips: { title: "Dubrovnik" }, films: { name: "HP5", brand: "Ilford" } } },
      ],
      trips: [{ data: { id: "t1", title: "Dubrovnik" } }],
    });
    const handlers = createToolHandlers(client, USER);

    const result = parse(await handlers.update_film_reservation_quantity({ trip_id: "t1", film_id: "f1", quantity: 3 }));
    expect(result.message).toBe('Updated reservation for Ilford HP5 in trip "Dubrovnik" from 1 to 3 roll(s)');
  });

  it("remove_gear_reservation reads the joined objects", async () => {
    const { client } = fakeSupabase({
      trip_gear: [
        { data: { trips: { title: "Dubrovnik" }, gear: { name: "CL", brand: "Leica", type: "camera" } } },
      ],
      trips: [{ data: { id: "t1", title: "Dubrovnik" } }],
      gear: [{ data: { id: "g1", name: "CL", brand: "Leica", type: "camera" } }],
    });
    const handlers = createToolHandlers(client, USER);

    const result = parse(await handlers.remove_gear_reservation({ trip_id: "t1", gear_id: "g1" }));
    expect(result.message).toBe('Removed Leica CL (camera) from trip "Dubrovnik"');
  });


});

describe("bulk film quantity writes", () => {
  const bulkFilm = {
    id: "f1", name: "V3 500T", brand: "35mmdealer", iso: 500, format: "35mm",
    type: "Color Negative", expiration_date: "2028-01-01", is_bulk_film: true,
    count: 0, spooled_cassettes: 0, bulk_remaining_exposures: 540,
  };

  it("spool_bulk_film refuses an identical call that was just recorded", async () => {
    const { client, calls } = fakeSupabase({
      films: [{ data: bulkFilm }],
      film_usage: [{ data: [{ id: "u1" }] }],
    });
    const handlers = createToolHandlers(client, USER);

    const result = await runTool(handlers, "spool_bulk_film", {
      film_id: "f1", exposures_to_spool: 216, cassettes_created: 6, spool_note: "six",
    });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("Duplicate call");
    expect(calls).toContainEqual({ table: "film_usage", method: "eq", args: ["films.user_id", USER] });
    expect(calls.some((c) => c.method === "update" || c.method === "insert")).toBe(false);
  });

  it("spool_bulk_film subtracts the exposures one time", async () => {
    const { client, calls } = fakeSupabase({
      films: [{ data: bulkFilm }, { data: bulkFilm }, {}],
      film_usage: [{ data: [] }, {}],
    });
    const handlers = createToolHandlers(client, USER);

    const result = parse(await handlers.spool_bulk_film({
      film_id: "f1", exposures_to_spool: 216, cassettes_created: 6, spool_note: "six",
    }));

    expect(result.remaining_exposures).toBe(324);
    expect(calls.filter((c) => c.method === "update")).toHaveLength(1);
    expect(calls.find((c) => c.method === "update")?.args[0]).toEqual({
      bulk_remaining_exposures: 324, spooled_cassettes: 6, count: 6,
    });
  });

  it("edit_film with count on a bulk film also sets spooled_cassettes", async () => {
    const { client, calls } = fakeSupabase({
      films: [{ data: bulkFilm }, {}, { data: bulkFilm }],
    });
    const handlers = createToolHandlers(client, USER);

    await handlers.edit_film({ film_id: "f1", count: 6 });

    const written = calls.find((c) => c.method === "update")?.args[0] as Record<string, unknown>;
    expect(written.count).toBe(6);
    expect(written.spooled_cassettes).toBe(6);
  });
});

describe("runTool", () => {
  it("turns a thrown error into an MCP error result", async () => {
    const handlers = { list_gear: async () => { throw new Error("nope"); } } as unknown as ToolHandlersByName;
    const result = await runTool(handlers, "list_gear", {});
    expect(result).toEqual({ content: [{ type: "text", text: 'Error: Tool "list_gear" failed: nope' }], isError: true });
  });

  it.each(["nope", "toString", "constructor"])("reports unknown tool %s as an error", async (name) => {
    const result = await runTool({} as ToolHandlersByName, name, {});
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe(`Error: Unknown tool: ${name}`);
  });

  it("ping answers with the server version", async () => {
    const { client } = fakeSupabase({});
    const handlers = createToolHandlers(client, USER);
    const result = parse(await runTool(handlers, "ping", {}));
    expect(result.ok).toBe(true);
    expect(typeof result.server_version).toBe("string");

  });
});
