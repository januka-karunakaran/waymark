-- ============================================================================
-- Waymark Mobile — Feature 05.5: Digital Tickets, Booking History & Final QA
-- Migration: 20261203240000_waymark_ticket_foundation.sql
-- Task 05.5.1: Digital Ticket Schema, Unique Entitlements, RLS & Server Gate
-- ============================================================================

-- 1. DIGITAL TICKETS TABLE
create table if not exists public.digital_tickets (
    id uuid primary key default gen_random_uuid(),
    booking_id uuid not null references public.booking_reservations(id) on delete restrict,
    departure_id text not null references public.bookable_departures(id) on delete restrict,
    user_id uuid not null references auth.users(id) on delete cascade,
    entitlement_key varchar(128) not null,
    passenger_display_name varchar(160) not null,
    passenger_type varchar(24) not null default 'adult' check (
        passenger_type in ('adult', 'child', 'senior', 'student')
    ),
    issuing_authority varchar(128) not null,
    operator_ticket_ref varchar(128),
    issued_at timestamptz not null default now(),
    valid_from timestamptz not null default now(),
    valid_until timestamptz not null,
    status varchar(24) not null default 'valid' check (
        status in ('valid', 'used', 'cancelled', 'refunded', 'void')
    ),
    credential_version integer not null default 1 check (credential_version >= 1),
    verification_key_id varchar(64) not null,
    -- Secure digest or verification reference only; NEVER store private signing keys or raw secrets
    credential_digest varchar(128) not null,
    revoked_at timestamptz,
    revocation_reason text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint chk_digital_tickets_validity_window check (valid_until > valid_from),
    constraint uq_digital_tickets_booking_entitlement unique (booking_id, entitlement_key),
    constraint uq_digital_tickets_entitlement_version unique (booking_id, entitlement_key, credential_version),
    constraint uq_digital_tickets_credential_digest unique (credential_digest)
);

create unique index if not exists idx_digital_tickets_operator_ref
    on public.digital_tickets (issuing_authority, operator_ticket_ref)
    where operator_ticket_ref is not null;

create index if not exists idx_digital_tickets_user_issued
    on public.digital_tickets (user_id, issued_at desc);

create trigger trg_digital_tickets_updated_at
    before update on public.digital_tickets
    for each row
    execute function public.handle_updated_at();

-- 2. TICKET ISSUANCE RECORDS TABLE (IDEMPOTENCY & AUDIT)
create table if not exists public.ticket_issuance_records (
    id uuid primary key default gen_random_uuid(),
    booking_id uuid not null references public.booking_reservations(id) on delete restrict,
    user_id uuid not null references auth.users(id) on delete cascade,
    idempotency_key varchar(128) not null,
    entitlement_key varchar(128) not null,
    issuing_authority varchar(128) not null,
    ticket_id uuid references public.digital_tickets(id) on delete set null,
    issuance_status varchar(32) not null check (
        issuance_status in ('pending', 'issued', 'rejected', 'revoked')
    ),
    rejection_code varchar(64),
    created_at timestamptz not null default now(),
    constraint uq_ticket_issuance_idempotency unique (booking_id, idempotency_key)
);

-- 3. TICKET VERIFICATION EVENTS TABLE (SERVER-ONLY AUDIT)
create table if not exists public.ticket_verification_events (
    id uuid primary key default gen_random_uuid(),
    ticket_id uuid not null references public.digital_tickets(id) on delete cascade,
    verifier_authority varchar(128) not null,
    verification_outcome varchar(32) not null check (
        verification_outcome in ('valid', 'used', 'expired', 'revoked', 'invalid_signature', 'duplicate_scan', 'rejected')
    ),
    verified_at timestamptz not null default now()
);

create index if not exists idx_ticket_verification_events_ticket
    on public.ticket_verification_events (ticket_id, verified_at desc);

-- ============================================================================
-- 4. ROW LEVEL SECURITY (RLS) & STRICT PRIVILEGE ISOLATION
-- ============================================================================

-- A. digital_tickets: authenticated users may ONLY SELECT their own tickets
alter table public.digital_tickets enable row level security;
revoke all on public.digital_tickets from public, anon, authenticated;
grant select on public.digital_tickets to authenticated;

create policy "Authenticated users can read own digital tickets"
    on public.digital_tickets
    for select
    to authenticated
    using (auth.uid() = user_id);

-- B. ticket_issuance_records & ticket_verification_events: server-only (service_role)
alter table public.ticket_issuance_records enable row level security;
revoke all on public.ticket_issuance_records from public, anon, authenticated;

alter table public.ticket_verification_events enable row level security;
revoke all on public.ticket_verification_events from public, anon, authenticated;

-- ============================================================================
-- 5. SERVER-ONLY ELIGIBILITY GATE FOR FUTURE AUTHORIZED ISSUANCE
-- ============================================================================

create or replace function private.evaluate_ticket_issuance_eligibility(
    p_user_id uuid,
    p_booking_id uuid,
    p_entitlement_key varchar(128),
    p_issuing_authority varchar(128),
    p_payment_required boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
    v_booking public.booking_reservations%rowtype;
    v_departure public.bookable_departures%rowtype;
    v_payment_succeeded boolean := false;
    v_existing_ticket_id uuid;
begin
    if p_user_id is null or p_booking_id is null or p_entitlement_key is null or length(trim(p_entitlement_key)) = 0 then
        return jsonb_build_object(
            'eligible', false,
            'error_code', 'INVALID_REQUEST',
            'reason', 'Valid userId, bookingId, and entitlementKey are required.'
        );
    end if;

    if p_issuing_authority is null or lower(trim(p_issuing_authority)) in ('', 'unconfigured', 'local', 'local-mock', 'mock', 'client-self-issued', 'fake-issuer') then
        return jsonb_build_object(
            'eligible', false,
            'error_code', 'NOT_CONFIGURED',
            'reason', 'No authorized transport operator ticket issuer is configured.'
        );
    end if;

    select * into v_booking
    from public.booking_reservations
    where id = p_booking_id
    for update;

    if not found then
        return jsonb_build_object(
            'eligible', false,
            'error_code', 'BOOKING_NOT_FOUND',
            'reason', 'Booking record was not found.'
        );
    end if;

    if v_booking.user_id != p_user_id then
        return jsonb_build_object(
            'eligible', false,
            'error_code', 'FORBIDDEN',
            'reason', 'Authenticated user does not own this booking.'
        );
    end if;

    if v_booking.status != 'confirmed' then
        return jsonb_build_object(
            'eligible', false,
            'error_code', 'BOOKING_NOT_ELIGIBLE',
            'reason', format('Booking status %L is not eligible; operator-confirmed booking is required.', v_booking.status)
        );
    end if;

    select * into v_departure
    from public.bookable_departures
    where id = v_booking.departure_id;

    if not found or v_departure.bookable_status != 'available' then
        return jsonb_build_object(
            'eligible', false,
            'error_code', 'DEPARTURE_INVALID',
            'reason', 'Departure is missing or unavailable for ticket issuance.'
        );
    end if;

    if p_payment_required then
        select exists(
            select 1 from public.payment_intents
            where booking_id = p_booking_id
              and user_id = p_user_id
              and status = 'succeeded'
        ) into v_payment_succeeded;

        if not v_payment_succeeded then
            return jsonb_build_object(
                'eligible', false,
                'error_code', 'PAYMENT_VERIFICATION_REQUIRED',
                'reason', 'Verified payment (succeeded) is required before ticket issuance.'
            );
        end if;
    end if;

    select id into v_existing_ticket_id
    from public.digital_tickets
    where booking_id = p_booking_id
      and entitlement_key = p_entitlement_key;

    if found then
        return jsonb_build_object(
            'eligible', false,
            'error_code', 'DUPLICATE_ISSUANCE',
            'reason', 'A ticket has already been issued for this booking entitlement.'
        );
    end if;

    return jsonb_build_object(
        'eligible', true,
        'booking_id', v_booking.id,
        'departure_id', v_booking.departure_id,
        'reason', 'All database prerequisites satisfied for authorized ticket issuance.'
    );
end;
$$;

revoke all on function private.evaluate_ticket_issuance_eligibility(
    uuid, uuid, varchar, varchar, boolean
) from public, anon, authenticated;

grant execute on function private.evaluate_ticket_issuance_eligibility(
    uuid, uuid, varchar, varchar, boolean
) to service_role;
