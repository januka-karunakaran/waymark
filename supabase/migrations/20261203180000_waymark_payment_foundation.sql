-- ============================================================================
-- Waymark Mobile — Feature 05.4: Payment Gateway & Secure Checkout
-- Migration: 20261203180000_waymark_payment_foundation.sql
-- Task 05.4.1: Secure Payment Foundation Tables, Constraints & RLS
-- Description:
--   1. Creates `public.payment_intents` for server-authoritative payment tracking.
--   2. Creates `public.payment_webhook_events` for replay-protected webhook logs
--      with minimized metadata and 90-day retention expiry.
--   3. Creates `public.payment_reconciliations` for late-payment & mismatch audit.
--   4. Enforces strict RLS: authenticated users can only SELECT their own
--      payment_intents; zero direct client writes; zero client access to
--      webhook events or reconciliations.
--   5. Zero storage of PAN/card numbers, CVV/CVC, PINs, or track data.
-- ============================================================================

-- 1. PAYMENT INTENTS TABLE
create table if not exists public.payment_intents (
    id uuid primary key default gen_random_uuid(),
    booking_id uuid not null references public.booking_reservations(id) on delete cascade,
    user_id uuid not null references auth.users(id) on delete cascade,
    amount_minor_units bigint not null check (amount_minor_units > 0),
    currency varchar(3) not null check (currency in ('USD', 'EUR', 'GBP', 'LKR', 'JPY', 'AUD', 'CAD', 'CHF', 'SGD')),
    provider_code varchar(32) not null check (provider_code in ('unconfigured', 'payhere', 'stripe', 'paypal')),
    provider_session_id varchar(128),
    provider_transaction_ref varchar(128),
    status varchar(32) not null default 'pending' check (status in (
        'not_configured',
        'pending',
        'requires_action',
        'processing',
        'succeeded',
        'failed',
        'cancelled',
        'refund_pending',
        'refunded',
        'reconciliation_required'
    )),
    idempotency_key varchar(128) not null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint uq_payment_intents_user_idempotency unique (user_id, idempotency_key)
);

create index if not exists idx_payment_intents_booking_id
    on public.payment_intents (booking_id, created_at desc);

create index if not exists idx_payment_intents_user_id
    on public.payment_intents (user_id, created_at desc);

create unique index if not exists uq_payment_intents_provider_session
    on public.payment_intents (provider_code, provider_session_id)
    where provider_session_id is not null;

create unique index if not exists uq_payment_intents_provider_tx
    on public.payment_intents (provider_code, provider_transaction_ref)
    where provider_transaction_ref is not null;

drop trigger if exists set_payment_intents_updated_at on public.payment_intents;
create trigger set_payment_intents_updated_at
    before update on public.payment_intents
    for each row
    execute function public.handle_updated_at();

-- 2. PAYMENT WEBHOOK EVENTS TABLE (SERVER-ONLY, REPLAY-PROTECTED)
create table if not exists public.payment_webhook_events (
    id uuid primary key default gen_random_uuid(),
    provider_code varchar(32) not null check (provider_code in ('unconfigured', 'payhere', 'stripe', 'paypal')),
    provider_event_id varchar(128) not null,
    event_type varchar(64) not null,
    payment_intent_id uuid references public.payment_intents(id) on delete set null,
    signature_verified boolean not null default false,
    processing_status varchar(32) not null default 'received' check (processing_status in (
        'received',
        'processed',
        'ignored_duplicate',
        'failed',
        'reconciliation_required'
    )),
    -- Strictly minimized non-PCI metadata; 90-day retention policy via expires_at
    payload_summary jsonb,
    received_at timestamptz not null default now(),
    processed_at timestamptz,
    expires_at timestamptz not null default (now() + interval '90 days'),
    constraint uq_payment_webhook_provider_event unique (provider_code, provider_event_id)
);

create index if not exists idx_payment_webhook_events_expires_at
    on public.payment_webhook_events (expires_at);

-- 3. PAYMENT RECONCILIATION OUTCOMES TABLE (SERVER-ONLY)
create table if not exists public.payment_reconciliations (
    id uuid primary key default gen_random_uuid(),
    payment_intent_id uuid not null references public.payment_intents(id) on delete cascade,
    booking_id uuid not null references public.booking_reservations(id) on delete cascade,
    outcome varchar(40) not null check (outcome in (
        'matched_confirmed',
        'late_payment_hold_expired',
        'amount_mismatch',
        'currency_mismatch',
        'manual_review_required',
        'refund_pending'
    )),
    expected_amount_minor_units bigint not null check (expected_amount_minor_units > 0),
    observed_amount_minor_units bigint not null check (observed_amount_minor_units >= 0),
    currency varchar(3) not null check (currency in ('USD', 'EUR', 'GBP', 'LKR', 'JPY', 'AUD', 'CAD', 'CHF', 'SGD')),
    notes text,
    created_at timestamptz not null default now()
);

create index if not exists idx_payment_reconciliations_booking
    on public.payment_reconciliations (booking_id, created_at desc);

-- ============================================================================
-- 4. ROW LEVEL SECURITY (RLS) & STRICT PRIVILEGE ISOLATION
-- ============================================================================

-- A. payment_intents: authenticated users may ONLY SELECT their own intents
alter table public.payment_intents enable row level security;
revoke all on public.payment_intents from public, anon, authenticated;
grant select on public.payment_intents to authenticated;

create policy "Authenticated users can read own payment intents"
    on public.payment_intents
    for select
    to authenticated
    using (auth.uid() = user_id);

-- B. payment_webhook_events: zero direct client access (service_role only)
alter table public.payment_webhook_events enable row level security;
revoke all on public.payment_webhook_events from public, anon, authenticated;

-- C. payment_reconciliations: zero direct client access (service_role only)
alter table public.payment_reconciliations enable row level security;
revoke all on public.payment_reconciliations from public, anon, authenticated;
