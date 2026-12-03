-- ============================================================================
-- Waymark Mobile — Feature 05.5: Digital Tickets, Booking History & Final QA
-- Migration: 20261203250000_waymark_ticket_verification_lifecycle.sql
-- Task 05.5.2: Atomic Ticket Consumption, Revocation & Audit Persistence
-- ============================================================================

alter table public.digital_tickets
    add column if not exists consumed_at timestamptz,
    add column if not exists consumed_by_authority varchar(128),
    add column if not exists revoked_by_authority varchar(128);

-- 1. ATOMIC SINGLE-USE TICKET CONSUMPTION
create or replace function private.consume_digital_ticket(
    p_ticket_id uuid,
    p_verifier_authority varchar(128),
    p_expected_departure_id text,
    p_expected_credential_digest varchar(128),
    p_expected_credential_version integer
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
    v_ticket public.digital_tickets%rowtype;
begin
    if p_verifier_authority is null or lower(trim(p_verifier_authority)) in ('', 'unconfigured', 'local', 'mock', 'client') then
        return jsonb_build_object(
            'success', false,
            'outcome', 'rejected',
            'error_code', 'UNAUTHORIZED_VERIFIER',
            'error_message', 'Authorized operator verifier identity is required.'
        );
    end if;

    if p_ticket_id is null or p_expected_departure_id is null or p_expected_credential_digest is null then
        return jsonb_build_object(
            'success', false,
            'outcome', 'rejected',
            'error_code', 'INVALID_REQUEST',
            'error_message', 'Ticket ID, departure ID, and credential digest are required.'
        );
    end if;

    -- Lock ticket row to guarantee single-use atomicity across concurrent scanners
    select * into v_ticket
    from public.digital_tickets
    where id = p_ticket_id
    for update;

    if not found then
        return jsonb_build_object(
            'success', false,
            'outcome', 'rejected',
            'error_code', 'TICKET_NOT_FOUND',
            'error_message', 'Ticket was not found.'
        );
    end if;

    if v_ticket.departure_id != p_expected_departure_id then
        insert into public.ticket_verification_events (ticket_id, verifier_authority, verification_outcome)
        values (v_ticket.id, p_verifier_authority, 'rejected');

        return jsonb_build_object(
            'success', false,
            'outcome', 'rejected',
            'error_code', 'SCOPE_MISMATCH',
            'error_message', 'Ticket departure does not match scanner departure scope.'
        );
    end if;

    if v_ticket.credential_digest != p_expected_credential_digest
       or v_ticket.credential_version != coalesce(p_expected_credential_version, -1) then
        insert into public.ticket_verification_events (ticket_id, verifier_authority, verification_outcome)
        values (v_ticket.id, p_verifier_authority, 'invalid_signature');

        return jsonb_build_object(
            'success', false,
            'outcome', 'rejected',
            'error_code', 'CREDENTIAL_MISMATCH',
            'error_message', 'Credential digest or version does not match persisted ticket.'
        );
    end if;

    if v_ticket.status = 'used' then
        insert into public.ticket_verification_events (ticket_id, verifier_authority, verification_outcome)
        values (v_ticket.id, p_verifier_authority, 'duplicate_scan');

        return jsonb_build_object(
            'success', false,
            'outcome', 'duplicate_scan',
            'error_code', 'ALREADY_USED',
            'error_message', 'Single-use ticket has already been consumed.'
        );
    end if;

    if v_ticket.status != 'valid' or v_ticket.revoked_at is not null then
        insert into public.ticket_verification_events (ticket_id, verifier_authority, verification_outcome)
        values (v_ticket.id, p_verifier_authority, 'revoked');

        return jsonb_build_object(
            'success', false,
            'outcome', 'rejected',
            'error_code', 'TICKET_REVOKED',
            'error_message', format('Ticket cannot be used in status %L.', v_ticket.status)
        );
    end if;

    if now() < v_ticket.valid_from then
        insert into public.ticket_verification_events (ticket_id, verifier_authority, verification_outcome)
        values (v_ticket.id, p_verifier_authority, 'rejected');

        return jsonb_build_object(
            'success', false,
            'outcome', 'rejected',
            'error_code', 'CREDENTIAL_NOT_YET_VALID',
            'error_message', 'Ticket validity window has not started.'
        );
    end if;

    if now() > v_ticket.valid_until then
        insert into public.ticket_verification_events (ticket_id, verifier_authority, verification_outcome)
        values (v_ticket.id, p_verifier_authority, 'expired');

        return jsonb_build_object(
            'success', false,
            'outcome', 'rejected',
            'error_code', 'TICKET_EXPIRED',
            'error_message', 'Ticket validity window has expired.'
        );
    end if;

    update public.digital_tickets
    set status = 'used',
        consumed_at = now(),
        consumed_by_authority = p_verifier_authority,
        updated_at = now()
    where id = v_ticket.id;

    insert into public.ticket_verification_events (ticket_id, verifier_authority, verification_outcome)
    values (v_ticket.id, p_verifier_authority, 'valid');

    return jsonb_build_object(
        'success', true,
        'outcome', 'consumed',
        'ticket_id', v_ticket.id,
        'status', 'used',
        'consumed_at', now()
    );
end;
$$;

-- 2. AUTHORIZED SERVER-SIDE TICKET REVOCATION (NO AUTOMATIC PAYMENT REFUNDS)
create or replace function private.revoke_digital_ticket(
    p_ticket_id uuid,
    p_authority_id varchar(128),
    p_reason text default 'Revoked by authority'
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
    v_ticket public.digital_tickets%rowtype;
begin
    if p_authority_id is null or lower(trim(p_authority_id)) in ('', 'unconfigured', 'local', 'mock', 'client') then
        return jsonb_build_object(
            'success', false,
            'error_code', 'UNAUTHORIZED_VERIFIER',
            'error_message', 'Authorized revocation identity is required.'
        );
    end if;

    select * into v_ticket
    from public.digital_tickets
    where id = p_ticket_id
    for update;

    if not found then
        return jsonb_build_object(
            'success', false,
            'error_code', 'TICKET_NOT_FOUND',
            'error_message', 'Ticket was not found.'
        );
    end if;

    if v_ticket.status in ('void', 'cancelled', 'refunded') then
        return jsonb_build_object(
            'success', true,
            'already_revoked', true,
            'ticket_id', v_ticket.id,
            'status', v_ticket.status,
            'revoked_at', v_ticket.revoked_at
        );
    end if;

    update public.digital_tickets
    set status = 'void',
        revoked_at = now(),
        revoked_by_authority = p_authority_id,
        revocation_reason = coalesce(nullif(trim(p_reason), ''), 'Revoked by authority'),
        updated_at = now()
    where id = v_ticket.id;

    insert into public.ticket_verification_events (ticket_id, verifier_authority, verification_outcome)
    values (v_ticket.id, p_authority_id, 'revoked');

    return jsonb_build_object(
        'success', true,
        'already_revoked', false,
        'ticket_id', v_ticket.id,
        'status', 'void',
        'revoked_at', now()
    );
end;
$$;

revoke all on function private.consume_digital_ticket(
    uuid, varchar, text, varchar, integer
) from public, anon, authenticated;

grant execute on function private.consume_digital_ticket(
    uuid, varchar, text, varchar, integer
) to service_role;

revoke all on function private.revoke_digital_ticket(
    uuid, varchar, text
) from public, anon, authenticated;

grant execute on function private.revoke_digital_ticket(
    uuid, varchar, text
) to service_role;
