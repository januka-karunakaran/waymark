/**
 * Waymark Mobile — Feature 05.4: Payment Gateway & Secure Checkout
 * Task 05.4.3: Webhook Event & Reconciliation Repository
 */

import { CurrencyCode } from '../../../../mobile/src/features/booking/types/fareTypes';
import { BookingStatus } from '../../../../mobile/src/features/booking/types/bookingTypes';
import {
  PaymentIntentRecord,
  PaymentProviderCode,
  PaymentStatus
} from '../../../../mobile/src/features/payments/types/paymentTypes';
import { SchemaScopedSupabaseRpcClient } from '../../booking-reservations/services/bookingLifecycle';
import {
  ReconcileWebhookResult,
  ReconciliationOutcomeCode,
  VerifiedWebhookEnvelope
} from '../types';

export interface WebhookEventRepository {
  isConfigured(): boolean;
  reconcileVerifiedEvent(
    envelope: VerifiedWebhookEnvelope,
    eventHash: string
  ): Promise<ReconcileWebhookResult>;
}

export class UnconfiguredWebhookEventRepository implements WebhookEventRepository {
  isConfigured(): boolean {
    return false;
  }

  async reconcileVerifiedEvent(): Promise<ReconcileWebhookResult> {
    return {
      success: false,
      isDuplicate: false,
      processingStatus: 'reconciliation_required',
      errorCode: 'NOT_CONFIGURED',
      errorMessage: 'Webhook reconciliation repository is not configured.'
    };
  }
}

export class SupabaseRpcWebhookEventRepository implements WebhookEventRepository {
  private serviceClient: SchemaScopedSupabaseRpcClient;

  constructor(serviceClient: SchemaScopedSupabaseRpcClient) {
    this.serviceClient = serviceClient;
  }

  isConfigured(): boolean {
    return Boolean(this.serviceClient);
  }

  private getPrivateClient() {
    if (typeof this.serviceClient.schema === 'function') {
      return this.serviceClient.schema('private');
    }
    return this.serviceClient;
  }

  async reconcileVerifiedEvent(
    envelope: VerifiedWebhookEnvelope,
    eventHash: string
  ): Promise<ReconcileWebhookResult> {
    try {
      const { data, error } = await this.getPrivateClient().rpc('reconcile_payment_webhook_event', {
        p_provider_code: envelope.providerCode,
        p_provider_event_id: envelope.providerEventId,
        p_event_type: envelope.eventType,
        p_payment_intent_id: envelope.paymentIntentId ?? null,
        p_provider_session_id: envelope.providerSessionId ?? null,
        p_provider_transaction_ref: envelope.providerTransactionRef ?? null,
        p_observed_status: envelope.observedStatus,
        p_observed_amount_minor_units: envelope.observedAmountMinorUnits,
        p_observed_currency: envelope.observedCurrency,
        p_event_hash: eventHash,
        p_payload_summary: {
          environment: envelope.environment,
          eventTimestamp: envelope.eventTimestamp
        }
      });

      if (error || !data || typeof data !== 'object') {
        return {
          success: false,
          isDuplicate: false,
          processingStatus: 'reconciliation_required',
          errorCode: 'PROVIDER_UNAVAILABLE',
          errorMessage: 'Database reconciliation transaction failed.'
        };
      }

      const rpc = data as {
        success: boolean;
        is_duplicate?: boolean;
        processing_status?: ReconcileWebhookResult['processingStatus'];
        reconciliation_outcome?: ReconciliationOutcomeCode | null;
        payment_intent_id?: string | null;
        payment_status?: PaymentStatus;
        booking_status?: string;
        error_code?: ReconcileWebhookResult['errorCode'];
        error_message?: string;
      };

      if (!rpc.success) {
        return {
          success: false,
          isDuplicate: false,
          processingStatus: 'reconciliation_required',
          errorCode: rpc.error_code || 'PROVIDER_UNAVAILABLE',
          errorMessage: rpc.error_message || 'Webhook reconciliation failed.'
        };
      }

      return {
        success: true,
        isDuplicate: Boolean(rpc.is_duplicate),
        processingStatus: rpc.processing_status || 'processed',
        reconciliationOutcome: rpc.reconciliation_outcome ?? null,
        paymentIntentId: rpc.payment_intent_id ?? null,
        paymentStatus: rpc.payment_status,
        bookingStatus: rpc.booking_status
      };
    } catch {
      return {
        success: false,
        isDuplicate: false,
        processingStatus: 'reconciliation_required',
        errorCode: 'PROVIDER_UNAVAILABLE',
        errorMessage: 'Unexpected database error during webhook reconciliation.'
      };
    }
  }
}

export interface TestReconcileBooking {
  id: string;
  userId: string;
  status: BookingStatus;
  holdExpiresAt: string | null;
}

export interface TestReconciliationRecord {
  paymentIntentId: string;
  bookingId: string;
  outcome: ReconciliationOutcomeCode;
  expectedAmountMinorUnits: number;
  observedAmountMinorUnits: number;
  currency: CurrencyCode;
}

/**
 * Isolated Test Double modeling transactional webhook deduplication,
 * amount/currency verification, out-of-order protection, and late-payment
 * after expiry. NEVER used in production.
 */
export class TestDoubleWebhookEventRepository implements WebhookEventRepository {
  private events: Map<string, { eventHash: string; paymentIntentId: string | null }>;
  private intents: Map<string, PaymentIntentRecord & { providerTransactionRef?: string | null }>;
  private bookings: Map<string, TestReconcileBooking>;
  private reconciliations: TestReconciliationRecord[];
  private simulateDbFailure: boolean;
  private nowProvider: () => number;

  constructor(options?: {
    initialIntents?: PaymentIntentRecord[];
    initialBookings?: TestReconcileBooking[];
    simulateDbFailure?: boolean;
    nowProvider?: () => number;
  }) {
    this.events = new Map();
    this.intents = new Map((options?.initialIntents ?? []).map((i) => [i.id, { ...i }]));
    this.bookings = new Map((options?.initialBookings ?? []).map((b) => [b.id, { ...b }]));
    this.reconciliations = [];
    this.simulateDbFailure = Boolean(options?.simulateDbFailure);
    this.nowProvider = options?.nowProvider ?? (() => Date.now());
  }

  isConfigured(): boolean {
    return true;
  }

  setSimulateDbFailure(val: boolean): void {
    this.simulateDbFailure = val;
  }

  getIntent(id: string): PaymentIntentRecord | undefined {
    const i = this.intents.get(id);
    return i ? { ...i } : undefined;
  }

  getBooking(id: string): TestReconcileBooking | undefined {
    const b = this.bookings.get(id);
    return b ? { ...b } : undefined;
  }

  getReconciliations(): TestReconciliationRecord[] {
    return [...this.reconciliations];
  }

  async reconcileVerifiedEvent(
    envelope: VerifiedWebhookEnvelope,
    eventHash: string
  ): Promise<ReconcileWebhookResult> {
    if (this.simulateDbFailure) {
      return {
        success: false,
        isDuplicate: false,
        processingStatus: 'reconciliation_required',
        errorCode: 'PROVIDER_UNAVAILABLE',
        errorMessage: 'Simulated database error during webhook reconciliation.'
      };
    }

    const eventKey = `${envelope.providerCode}:${envelope.providerEventId}`;
    const existingEvent = this.events.get(eventKey);
    if (existingEvent) {
      if (existingEvent.eventHash !== eventHash) {
        return {
          success: false,
          isDuplicate: false,
          processingStatus: 'reconciliation_required',
          errorCode: 'IDEMPOTENCY_CONFLICT',
          errorMessage: 'Provider event ID was previously recorded with conflicting content.'
        };
      }
      return {
        success: true,
        isDuplicate: true,
        processingStatus: 'ignored_duplicate',
        paymentIntentId: existingEvent.paymentIntentId
      };
    }

    let intent: (PaymentIntentRecord & { providerTransactionRef?: string | null }) | undefined;
    if (envelope.paymentIntentId) {
      const candidate = this.intents.get(envelope.paymentIntentId);
      if (candidate && candidate.providerCode === envelope.providerCode) {
        intent = candidate;
      }
    } else if (envelope.providerSessionId) {
      intent = Array.from(this.intents.values()).find(
        (i) =>
          i.providerCode === envelope.providerCode &&
          i.providerSessionId === envelope.providerSessionId
      );
    }

    if (!intent) {
      this.events.set(eventKey, { eventHash, paymentIntentId: null });
      return {
        success: true,
        isDuplicate: false,
        processingStatus: 'reconciliation_required',
        reconciliationOutcome: 'manual_review_required',
        paymentIntentId: null
      };
    }

    const booking = this.bookings.get(intent.bookingId);
    if (!booking) {
      this.events.set(eventKey, { eventHash, paymentIntentId: intent.id });
      intent.status = 'reconciliation_required';
      return {
        success: true,
        isDuplicate: false,
        processingStatus: 'reconciliation_required',
        reconciliationOutcome: 'manual_review_required',
        paymentIntentId: intent.id
      };
    }

    let reconciliationOutcome: ReconciliationOutcomeCode | null = null;
    let finalPaymentStatus: PaymentStatus = intent.status;
    let processingStatus: ReconcileWebhookResult['processingStatus'] = 'processed';
    const nowMs = this.nowProvider();

    if (envelope.observedAmountMinorUnits !== intent.amountMinorUnits) {
      reconciliationOutcome = 'amount_mismatch';
      finalPaymentStatus = 'reconciliation_required';
      processingStatus = 'reconciliation_required';
    } else if (envelope.observedCurrency !== intent.currency) {
      reconciliationOutcome = 'currency_mismatch';
      finalPaymentStatus = 'reconciliation_required';
      processingStatus = 'reconciliation_required';
    } else if (
      (intent.status === 'succeeded' || intent.status === 'refunded') &&
      (envelope.observedStatus === 'pending' || envelope.observedStatus === 'processing')
    ) {
      finalPaymentStatus = intent.status;
    } else if (
      (intent.status === 'succeeded' || intent.status === 'refunded') &&
      (envelope.observedStatus === 'failed' || envelope.observedStatus === 'cancelled')
    ) {
      reconciliationOutcome = 'manual_review_required';
      finalPaymentStatus = 'reconciliation_required';
      processingStatus = 'reconciliation_required';
    } else if (envelope.observedStatus === 'succeeded') {
      const isHoldActive =
        booking.status === 'held' &&
        Boolean(booking.holdExpiresAt) &&
        new Date(booking.holdExpiresAt!).getTime() > nowMs;

      if (!isHoldActive) {
        reconciliationOutcome = 'late_payment_hold_expired';
        finalPaymentStatus = 'reconciliation_required';
        processingStatus = 'reconciliation_required';
      } else {
        reconciliationOutcome = 'matched_confirmed';
        finalPaymentStatus = 'succeeded';
        processingStatus = 'processed';
      }
    } else {
      finalPaymentStatus = envelope.observedStatus;
    }

    intent.status = finalPaymentStatus;
    intent.providerTransactionRef = envelope.providerTransactionRef ?? intent.providerTransactionRef;
    intent.updatedAt = new Date(nowMs).toISOString();

    if (reconciliationOutcome) {
      this.reconciliations.push({
        paymentIntentId: intent.id,
        bookingId: booking.id,
        outcome: reconciliationOutcome,
        expectedAmountMinorUnits: intent.amountMinorUnits,
        observedAmountMinorUnits: envelope.observedAmountMinorUnits,
        currency: envelope.observedCurrency
      });
    }

    this.events.set(eventKey, { eventHash, paymentIntentId: intent.id });

    return {
      success: true,
      isDuplicate: false,
      processingStatus,
      reconciliationOutcome,
      paymentIntentId: intent.id,
      paymentStatus: finalPaymentStatus,
      bookingStatus: booking.status
    };
  }
}
