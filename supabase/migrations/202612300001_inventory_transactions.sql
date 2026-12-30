-- A reservation is a target, not a second hold on rolls already shot for it.
-- Keep the existing column order and types for clients that read this view.
CREATE OR REPLACE VIEW public.films_with_availability WITH (security_invoker = true) AS
WITH shots AS (
    SELECT trip_id, film_id, sum(quantity) AS quantity
    FROM public.film_usage
    WHERE usage_type = 'shoot' AND trip_id IS NOT NULL
    GROUP BY trip_id, film_id
), reservations AS (
    SELECT tf.film_id, t.user_id,
           sum(greatest(0, tf.quantity - coalesce(s.quantity, 0))::integer) AS quantity
    FROM public.trip_films tf
    JOIN public.trips t ON t.id = tf.trip_id
    LEFT JOIN shots s USING (trip_id, film_id)
    WHERE t.status <> 'completed'
    GROUP BY tf.film_id, t.user_id
), loads AS (
    SELECT film_id, user_id, count(*) AS quantity
    FROM public.loaded_films WHERE unloaded_at IS NULL
    GROUP BY film_id, user_id
)
SELECT f.id, f.name, f.brand, f.iso, f.format, f.type, f.expiration_date,
       f.price, f.count, f.notes, f.editing_notes, f.is_ecn, f.deleted_at,
       f.is_bulk_film, f.bulk_length_meters, f.bulk_quantity, f.calculated_rolls,
       f.bulk_remaining_exposures, f.spooled_cassettes, f.bulk_rolls_used,
       f.created_at, f.updated_at, f.user_id,
       coalesce(CASE WHEN f.is_bulk_film THEN f.spooled_cassettes ELSE f.count END, 0) AS total_count,
       coalesce(r.quantity, 0) + coalesce(l.quantity, 0) AS reserved_quantity,
       coalesce(r.quantity, 0) AS trip_reserved_quantity,
       coalesce(l.quantity, 0) AS loaded_quantity,
       greatest(0, (CASE WHEN f.is_bulk_film THEN f.spooled_cassettes ELSE f.count END)
                   - coalesce(r.quantity, 0) - coalesce(l.quantity, 0)) AS available_count
FROM public.films f
LEFT JOIN reservations r ON r.film_id = f.id AND r.user_id = f.user_id
LEFT JOIN loads l ON l.film_id = f.id AND l.user_id = f.user_id;

-- Always lock the trip before its films. The following statement sees changes
-- committed by a competing writer while we waited for the film lock.
CREATE FUNCTION public.check_film_hold() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    owner_id uuid;
    trip_status text;
BEGIN
    IF TG_TABLE_NAME = 'trip_films' THEN
        SELECT user_id, status INTO owner_id, trip_status FROM public.trips
        WHERE id = NEW.trip_id FOR NO KEY UPDATE;
        IF trip_status = 'completed' THEN
            RAISE EXCEPTION 'This trip is already completed';
        END IF;
        -- Let owners reduce even a previously overbooked reservation.
        IF TG_OP = 'UPDATE' AND OLD.trip_id = NEW.trip_id AND OLD.film_id = NEW.film_id
           AND NEW.quantity <= OLD.quantity THEN RETURN NEW; END IF;
    ELSE
        owner_id := NEW.user_id;
        IF NOT EXISTS (SELECT FROM public.gear WHERE id = NEW.camera_id
                       AND user_id = owner_id AND type = 'camera') THEN
            RAISE EXCEPTION 'Camera not found';
        END IF;
    END IF;

    PERFORM 1 FROM public.films WHERE id = NEW.film_id AND user_id = owner_id
        AND deleted_at IS NULL FOR NO KEY UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Film not found'; END IF;
    IF EXISTS (SELECT FROM public.films_with_availability WHERE id = NEW.film_id
               AND reserved_quantity > total_count) THEN
        RAISE EXCEPTION 'Not enough available stock';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER check_trip_hold AFTER INSERT OR UPDATE ON public.trip_films
    FOR EACH ROW EXECUTE FUNCTION public.check_film_hold();
CREATE TRIGGER check_camera_hold AFTER INSERT OR UPDATE ON public.loaded_films
    FOR EACH ROW WHEN (NEW.unloaded_at IS NULL) EXECUTE FUNCTION public.check_film_hold();

CREATE FUNCTION public.record_film_shot(
    p_user_id uuid, p_film_id uuid, p_quantity integer, p_note text, p_trip_id uuid DEFAULT NULL
) RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    remaining integer;
BEGIN
    IF p_quantity IS NULL OR p_quantity < 1 THEN RAISE EXCEPTION 'Invalid quantity'; END IF;
    IF p_trip_id IS NOT NULL THEN
        PERFORM 1 FROM public.trips WHERE id = p_trip_id AND user_id = p_user_id FOR NO KEY UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Trip not found'; END IF;
    END IF;

    SELECT CASE WHEN is_bulk_film THEN spooled_cassettes ELSE count END INTO remaining
    FROM public.films WHERE id = p_film_id AND user_id = p_user_id FOR NO KEY UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Film not found'; END IF;
    IF coalesce(remaining, 0) < p_quantity THEN RAISE EXCEPTION 'Not enough stock'; END IF;
    remaining := remaining - p_quantity;

    UPDATE public.films SET count = remaining,
        spooled_cassettes = CASE WHEN is_bulk_film THEN remaining ELSE spooled_cassettes END
    WHERE id = p_film_id AND user_id = p_user_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Cannot update film'; END IF;
    INSERT INTO public.film_usage (film_id, quantity, usage_type, usage_note, trip_id)
    VALUES (p_film_id, p_quantity, 'shoot', p_note, p_trip_id);
    IF EXISTS (SELECT FROM public.films_with_availability WHERE id = p_film_id
               AND reserved_quantity > total_count) THEN
        RAISE EXCEPTION 'Not enough available stock';
    END IF;
    RETURN remaining;
END;
$$;

CREATE FUNCTION public.finish_loaded_roll(
    p_user_id uuid, p_loaded_id uuid, p_outcome text, p_note text, p_trip_id uuid DEFAULT NULL
) RETURNS timestamptz LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    stock_id uuid;
    finished_at timestamptz;
BEGIN
    UPDATE public.loaded_films SET unloaded_at = now(), outcome = p_outcome
    WHERE id = p_loaded_id AND user_id = p_user_id AND unloaded_at IS NULL
    RETURNING film_id, unloaded_at INTO stock_id, finished_at;
    IF NOT FOUND THEN RAISE EXCEPTION 'That roll has already been unloaded or was not found'; END IF;
    IF p_outcome = 'shot' THEN
        PERFORM public.record_film_shot(p_user_id, stock_id, 1, p_note, p_trip_id);
    END IF;
    RETURN finished_at;
END;
$$;

-- Every client completes a trip by changing its status. A failure on any
-- stock rolls back the entire transition, including earlier deductions.
CREATE FUNCTION public.settle_trip_films() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    item record;
    outstanding integer;
BEGIN
    FOR item IN SELECT film_id, quantity FROM public.trip_films
                WHERE trip_id = NEW.id ORDER BY film_id LOOP
        IF NEW.status = 'completed' THEN
            SELECT item.quantity - coalesce(sum(quantity), 0) INTO outstanding
            FROM public.film_usage WHERE trip_id = NEW.id AND film_id = item.film_id
                AND usage_type = 'shoot';
            IF outstanding > 0 THEN
                PERFORM public.record_film_shot(NEW.user_id, item.film_id, outstanding,
                    'Trip: ' || NEW.title || ' (completed)', NEW.id);
            END IF;
        ELSE
            -- Reopening cannot reclaim stock already held elsewhere.
            PERFORM 1 FROM public.films WHERE id = item.film_id AND user_id = NEW.user_id FOR NO KEY UPDATE;
            IF NOT FOUND THEN RAISE EXCEPTION 'Film not found'; END IF;
            IF EXISTS (SELECT FROM public.films_with_availability WHERE id = item.film_id
                       AND reserved_quantity > total_count) THEN
                RAISE EXCEPTION 'Not enough available stock';
            END IF;
        END IF;
    END LOOP;
    RETURN NEW;
END;
$$;

CREATE TRIGGER settle_trip_films AFTER UPDATE OF status ON public.trips
    FOR EACH ROW WHEN ((OLD.status = 'completed') <> (NEW.status = 'completed'))
    EXECUTE FUNCTION public.settle_trip_films();

REVOKE EXECUTE ON FUNCTION public.record_film_shot(uuid, uuid, integer, text, uuid),
    public.finish_loaded_roll(uuid, uuid, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_film_shot(uuid, uuid, integer, text, uuid),
    public.finish_loaded_roll(uuid, uuid, text, text, uuid) TO authenticated, service_role;
