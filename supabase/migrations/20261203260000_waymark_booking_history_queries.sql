-- ============================================================================
-- Waymark Mobile — Feature 05.5: Digital Tickets, Booking History & Final QA
-- Migration: 20261203260000_waymark_booking_history_queries.sql
-- Task 05.5.3: Owner-Scoped Paginated Booking History RPC
-- ============================================================================

create or replace function public.get_my_booking_history(
    p_cursor timestamptz default null,
    p_limit integer default 20
)
returns table (
    booking_id uuid,
    departure_id text,
    origin_name text,
    destination_name text,
    service_identifier text,
    departure_time timestamptz,
    passenger_count integer,
    total_amount_minor_units bigint,
    currency varchar(3),
    booking_status varchar(32),
    hold_expires_at timestamptz,
    payment_status varchar(32),
    ticket_count bigint,
    created_at timestamptz,
    updated_at timestamptz
)
language plpgsql
stable
security invoker
set search_path = pg_catalog, public, pg_temp
as $$
declare
    v_user_id uuid := auth.uid();
    v_safe_limit integer := greatest(1, least(coalesce(p_limit, 20), 50));
begin
    if v_user_id is null then
        raise exception 'Authentication required to access booking history.' using errcode = '42501';
    end if;

    return query
    select
        br.id as booking_id,
        br.departure_id,
        bd.origin_name,
        bd.destination_name,
        bd.service_identifier,
        bd.departure_time,
        br.passenger_count,
        br.total_amount_minor_units,
        br.currency,
        br.status as booking_status,
        br.hold_expires_at,
        (
            select pi.status
            from public.payment_intents pi
            where pi.booking_id = br.id
              and pi.user_id = v_user_id
            order by pi.created_at desc
            limit 1
        ) as payment_status,
        (
            select count(*)
            from public.digital_tickets dt
            where dt.booking_id = br.id
              and dt.user_id = v_user_id
        ) as ticket_count,
        br.created_at,
        br.updated_at
    from public.booking_reservations br
    join public.bookable_departures bd on bd.id = br.departure_id
    where br.user_id = v_user_id
      and (p_cursor is null or br.created_at < p_cursor)
    order by br.created_at desc, br.id desc
    limit v_safe_limit;
end;
$$;

revoke all on function public.get_my_booking_history(timestamptz, integer) from public, anon;
grant execute on function public.get_my_booking_history(timestamptz, integer) to authenticated, service_role;
