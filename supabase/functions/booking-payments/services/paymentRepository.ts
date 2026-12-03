/**
 * Waymark Mobile — Feature 05.4: Payment Gateway & Secure Checkout
 * Task 05.4.2: Payment Persistence Repository (PostgreSQL RPC & Test Double)
 */

import { CurrencyCode } from '../../../../mobile/src/features/booking/types/fareTypes';
import { BookingStatus } from '../../../../mobile/src/features/booking/types/bookingTypes';
import { PaymentErrorCode, PaymentIntentRecord, PaymentProviderCode } from '../types';
import { SchemaScopedSupabaseRpcClient } from '../../booking-reservations/services/bookingLifecycle';

export interface InitiateCheckoutOutcome {
  success: boolean;
  paymentIntent?: PaymentIntentRecord;
  isIdempotentReplay?: boolean;
  errorCode?: PaymentErrorCode;
  errorMessage?: string;
}

export interface AttachSessionOutcome {
  success: boolean;
  paymentIntent?: PaymentIntentRecord;
  errorCode?: PaymentErrorCode;
  errorMessage?: string;
}

export interface LookupPaymentOutcome {
  success: boolean;
  paymentIntent?: PaymentIntentRecord;
  errorCode?: PaymentErrorCode;
  errorMessage?: string;
}

export interface PaymentRepository {
  isConfigured(): boolean;
  initiatePaymentCheckout(params: {
    userId: string;
    bookingId: string;
    providerCode: PaymentProviderCode;
    idempotencyKey: string;
    requestHash: string;
  }): Promise<InitiateCheckoutOutcome>;
  attachProviderSession(params: {
    userId: string;
    paymentIntentId: string;
    providerSessionId: string;
    sessionExpiresAt: string;
  }): Promise<AttachSessionOutcome>;
  getPaymentIntent(params: {
    userId: string;
    paymentIntentId: string;
  }): Promise<LookupPaymentOutcome>;
}

export class UnconfiguredPaymentRepository implements PaymentRepository {
  isConfigured(): boolean {
    return false;
  }

  async initiatePaymentCheckout(): Promise<InitiateCheckoutOutcome> {
    return {
      success: false,
      errorCode: 'NOT_CONFIGURED',
      errorMessage: 'Payment database repository is not configured.'
    };
  }

  async attachProviderSession(): Promise<AttachSessionOutcome> {
    return {
      success: false,
      errorCode: 'NOT_CONFIGURED',
      errorMessage: 'Payment database repository is not configured.'
    };
  }

  async getPaymentIntent(): Promise<LookupPaymentOutcome> {
    return {
      success: false,
      errorCode: 'NOT_CONFIGURED',
      errorMessage: 'Payment database repository is not configured.'
    };
  }
}

export class SupabaseRpcPaymentRepository implements PaymentRepository {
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

  async initiatePaymentCheckout(params: {
    userId: string;
    bookingId: string;
    providerCode: PaymentProviderCode;
    idempotencyKey: string;
    requestHash: string;
  }): Promise<InitiateCheckoutOutcome> {
    try {
      const { data, error } = await this.getPrivateClient().rpc('initiate_payment_checkout', {
        p_user_id: params.userId,
        p_booking_id: params.bookingId,
        p_provider_code: params.providerCode,
        p_idempotency_key: params.idempotencyKey,
        p_request_hash: params.requestHash
      });

      if (error || !data || typeof data !== 'object') {
        return {
          success: false,
          errorCode: 'PROVIDER_UNAVAILABLE',
          errorMessage: 'Database checkout initiation failed.'
        };
      }

      const rpc = data as {
        success: boolean;
        payment_intent?: PaymentIntentRecord;
        is_idempotent_replay?: boolean;
        error_code?: PaymentErrorCode;
        error_message?: string;
      };

      if (!rpc.success || !rpc.payment_intent) {
        return {
          success: false,
          errorCode: rpc.error_code || 'PROVIDER_UNAVAILABLE',
          errorMessage: rpc.error_message || 'Checkout initiation failed.'
        };
      }

      return {
        success: true,
        paymentIntent: rpc.payment_intent,
        isIdempotentReplay: Boolean(rpc.is_idempotent_replay)
      };
    } catch {
      return {
        success: false,
        errorCode: 'PROVIDER_UNAVAILABLE',
        errorMessage: 'Unexpected database error during checkout initiation.'
      };
    }
  }

  async attachProviderSession(params: {
    userId: string;
    paymentIntentId: string;
    providerSessionId: string;
    sessionExpiresAt: string;
  }): Promise<AttachSessionOutcome> {
    try {
      const { data, error } = await this.getPrivateClient().rpc('attach_provider_checkout_session', {
        p_user_id: params.userId,
        p_payment_intent_id: params.paymentIntentId,
        p_provider_session_id: params.providerSessionId,
        p_session_expires_at: params.sessionExpiresAt
      });

      if (error || !data || typeof data !== 'object') {
        return {
          success: false,
          errorCode: 'PROVIDER_UNAVAILABLE',
          errorMessage: 'Failed to persist provider checkout session.'
        };
      }

      const rpc = data as {
        success: boolean;
        payment_intent?: PaymentIntentRecord;
        error_code?: PaymentErrorCode;
        error_message?: string;
      };

      if (!rpc.success || !rpc.payment_intent) {
        return {
          success: false,
          errorCode: rpc.error_code || 'PROVIDER_UNAVAILABLE',
          errorMessage: rpc.error_message || 'Failed to attach checkout session.'
        };
      }

      return { success: true, paymentIntent: rpc.payment_intent };
    } catch {
      return {
        success: false,
        errorCode: 'PROVIDER_UNAVAILABLE',
        errorMessage: 'Unexpected database error while attaching checkout session.'
      };
    }
  }

  async getPaymentIntent(params: {
    userId: string;
    paymentIntentId: string;
  }): Promise<LookupPaymentOutcome> {
    try {
      const { data, error } = await this.getPrivateClient().rpc('get_payment_intent_for_user', {
        p_user_id: params.userId,
        p_payment_intent_id: params.paymentIntentId
      });

      if (error || !data || typeof data !== 'object') {
        return {
          success: false,
          errorCode: 'PROVIDER_UNAVAILABLE',
          errorMessage: 'Failed to retrieve payment status.'
        };
      }

      const rpc = data as {
        success: boolean;
        payment_intent?: PaymentIntentRecord;
        error_code?: PaymentErrorCode;
        error_message?: string;
      };

      if (!rpc.success || !rpc.payment_intent) {
        return {
          success: false,
          errorCode: rpc.error_code || 'BOOKING_NOT_FOUND',
          errorMessage: rpc.error_message || 'Payment intent not found.'
        };
      }

      return { success: true, paymentIntent: rpc.payment_intent };
    } catch {
      return {
        success: false,
        errorCode: 'PROVIDER_UNAVAILABLE',
        errorMessage: 'Unexpected error during payment lookup.'
      };
    }
  }
}

export interface TestBookingRecord {
  id: string;
  userId: string;
  totalAmountMinorUnits: number;
  currency: CurrencyCode;
  status: BookingStatus;
  holdExpiresAt: string | null;
}

/**
 * Isolated Test Double Repository modeling ownership, hold expiry,
 * idempotency, and DB failure rollback. NEVER used in production.
 */
export class TestDoublePaymentRepository implements PaymentRepository {
  private bookings: Map<string, TestBookingRecord>;
  private intents: Map<string, PaymentIntentRecord & { requestHash: string }>;
  private idempotencyIndex: Map<string, string>;
  private simulateDbFailure: boolean;
  private nowProvider: () => number;

  constructor(options?: {
    initialBookings?: TestBookingRecord[];
    simulateDbFailure?: boolean;
    nowProvider?: () => number;
  }) {
    this.bookings = new Map((options?.initialBookings ?? []).map((b) => [b.id, { ...b }]));
    this.intents = new Map();
    this.idempotencyIndex = new Map();
    this.simulateDbFailure = Boolean(options?.simulateDbFailure);
    this.nowProvider = options?.nowProvider ?? (() => Date.now());
  }

  isConfigured(): boolean {
    return true;
  }

  setSimulateDbFailure(val: boolean): void {
    this.simulateDbFailure = val;
  }

  setNowProvider(fn: () => number): void {
    this.nowProvider = fn;
  }

  updateBookingStatus(bookingId: string, status: BookingStatus): void {
    const b = this.bookings.get(bookingId);
    if (b) {
      b.status = status;
    }
  }

  async initiatePaymentCheckout(params: {
    userId: string;
    bookingId: string;
    providerCode: PaymentProviderCode;
    idempotencyKey: string;
    requestHash: string;
  }): Promise<InitiateCheckoutOutcome> {
    if (this.simulateDbFailure) {
      return {
        success: false,
        errorCode: 'PROVIDER_UNAVAILABLE',
        errorMessage: 'Simulated database error during checkout initiation.'
      };
    }

    const booking = this.bookings.get(params.bookingId);
    if (!booking || booking.userId !== params.userId) {
      return {
        success: false,
        errorCode: 'BOOKING_NOT_FOUND',
        errorMessage: 'Booking was not found or does not belong to the authenticated user.'
      };
    }

    if (booking.status !== 'held') {
      return {
        success: false,
        errorCode: booking.status === 'expired' ? 'HOLD_EXPIRED' : 'INVALID_STATE_TRANSITION',
        errorMessage: `Booking with status '${booking.status}' is not eligible for checkout.`
      };
    }

    const nowMs = this.nowProvider();
    if (!booking.holdExpiresAt || new Date(booking.holdExpiresAt).getTime() <= nowMs) {
      return {
        success: false,
        errorCode: 'HOLD_EXPIRED',
        errorMessage: 'Reservation hold has expired and cannot initiate checkout.'
      };
    }

    const idemCompound = `${params.userId}:${params.idempotencyKey}`;
    const existingId = this.idempotencyIndex.get(idemCompound);
    if (existingId) {
      const existing = this.intents.get(existingId);
      if (existing) {
        if (existing.bookingId !== params.bookingId || existing.requestHash !== params.requestHash) {
          return {
            success: false,
            errorCode: 'IDEMPOTENCY_CONFLICT',
            errorMessage: 'Idempotency key was previously used with different checkout parameters.'
          };
        }
        return {
          success: true,
          paymentIntent: { ...existing },
          isIdempotentReplay: true
        };
      }
    }

    const nowIso = new Date(nowMs).toISOString();
    const id = `pi-${Math.random().toString(16).slice(2, 10)}-0000-4000-8000-000000000001`;
    const record: PaymentIntentRecord & { requestHash: string } = {
      id,
      bookingId: booking.id,
      userId: params.userId,
      amountMinorUnits: booking.totalAmountMinorUnits,
      currency: booking.currency,
      providerCode: params.providerCode,
      providerSessionId: null,
      status: 'pending',
      idempotencyKey: params.idempotencyKey,
      createdAt: nowIso,
      updatedAt: nowIso,
      requestHash: params.requestHash
    };
    this.intents.set(id, record);
    this.idempotencyIndex.set(idemCompound, id);

    return {
      success: true,
      paymentIntent: { ...record },
      isIdempotentReplay: false
    };
  }

  async attachProviderSession(params: {
    userId: string;
    paymentIntentId: string;
    providerSessionId: string;
    sessionExpiresAt: string;
  }): Promise<AttachSessionOutcome> {
    if (this.simulateDbFailure) {
      return {
        success: false,
        errorCode: 'PROVIDER_UNAVAILABLE',
        errorMessage: 'Simulated database failure while saving checkout session.'
      };
    }

    const existing = this.intents.get(params.paymentIntentId);
    if (!existing || existing.userId !== params.userId) {
      return {
        success: false,
        errorCode: 'BOOKING_NOT_FOUND',
        errorMessage: 'Payment intent not found.'
      };
    }

    existing.providerSessionId = params.providerSessionId;
    existing.status = 'requires_action';
    existing.updatedAt = new Date(this.nowProvider()).toISOString();

    return {
      success: true,
      paymentIntent: { ...existing }
    };
  }

  async getPaymentIntent(params: {
    userId: string;
    paymentIntentId: string;
  }): Promise<LookupPaymentOutcome> {
    const existing = this.intents.get(params.paymentIntentId);
    if (!existing || existing.userId !== params.userId) {
      return {
        success: false,
        errorCode: 'BOOKING_NOT_FOUND',
        errorMessage: 'Payment intent was not found or does not belong to the authenticated user.'
      };
    }
    return {
      success: true,
      paymentIntent: { ...existing }
    };
  }
}
