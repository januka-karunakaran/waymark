/**
 * Waymark Mobile — Feature 05.4: Payment Gateway & Secure Checkout
 * Task 05.4.1: Core Payment Domain Models & Status Lifecycles
 */

import { CurrencyCode } from '../../booking/types/fareTypes';

export type PaymentProviderCode = 'unconfigured' | 'payhere' | 'stripe' | 'paypal';

export type PaymentReadinessState = 'not_configured' | 'ready' | 'degraded' | 'unavailable';

/**
 * Authoritative payment intent lifecycle statuses.
 * Note: Checkout redirect success NEVER equals 'succeeded'.
 */
export type PaymentStatus =
  | 'not_configured'
  | 'pending'
  | 'requires_action'
  | 'processing'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'refund_pending'
  | 'refunded'
  | 'reconciliation_required';

export type RefundStatus = 'not_requested' | 'pending' | 'succeeded' | 'failed' | 'unavailable';

export type PaymentErrorCode =
  | 'NOT_CONFIGURED'
  | 'INVALID_REQUEST'
  | 'INVALID_AMOUNT'
  | 'UNSUPPORTED_CURRENCY'
  | 'UNAUTHORIZED'
  | 'BOOKING_NOT_FOUND'
  | 'HOLD_EXPIRED'
  | 'INVALID_STATE_TRANSITION'
  | 'IDEMPOTENCY_CONFLICT'
  | 'PROVIDER_UNAVAILABLE'
  | 'SENSITIVE_INPUT_REJECTED'
  | 'UNSUPPORTED_OPERATION'
  | 'RECONCILIATION_REQUIRED';

export interface PaymentError {
  code: PaymentErrorCode;
  message: string;
  details?: Record<string, unknown>;
}

export type PaymentResult<T> =
  | { success: true; data: T }
  | { success: false; error: PaymentError };

export interface PaymentProviderCapability {
  providerCode: PaymentProviderCode;
  readiness: PaymentReadinessState;
  supportedCurrencies: readonly CurrencyCode[];
  supportsHostedCheckout: boolean;
  supportsRefunds: boolean;
  reason?: string;
}

export interface PaymentIntentRecord {
  id: string;
  bookingId: string;
  userId: string;
  amountMinorUnits: number;
  currency: CurrencyCode;
  providerCode: PaymentProviderCode;
  providerSessionId: string | null;
  status: PaymentStatus;
  idempotencyKey: string;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentVerificationOutcome {
  paymentIntentId: string;
  bookingId: string;
  verifiedStatus: PaymentStatus;
  verifiedAmountMinorUnits: number;
  verifiedCurrency: CurrencyCode;
  providerTransactionRef: string | null;
  verifiedAt: string;
}

export interface WebhookEventIdentity {
  providerCode: PaymentProviderCode;
  providerEventId: string;
  eventType: string;
  receivedAt: string;
}

export interface RefundStatusRecord {
  paymentIntentId: string;
  bookingId: string;
  status: RefundStatus;
  refundAmountMinorUnits: number;
  currency: CurrencyCode;
  providerRefundId: string | null;
  updatedAt: string;
}
