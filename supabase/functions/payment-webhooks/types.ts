/**
 * Waymark Mobile — Feature 05.4: Payment Gateway & Secure Checkout
 * Task 05.4.3: Payment Webhook & Reconciliation Types
 */

import { CurrencyCode } from '../../../mobile/src/features/booking/types/fareTypes';
import {
  PaymentErrorCode,
  PaymentProviderCode,
  PaymentStatus
} from '../../../mobile/src/features/payments/types/paymentTypes';

export type ObservedProviderPaymentStatus =
  | 'pending'
  | 'processing'
  | 'succeeded'
  | 'failed'
  | 'cancelled';

export type ReconciliationOutcomeCode =
  | 'matched_confirmed'
  | 'late_payment_hold_expired'
  | 'amount_mismatch'
  | 'currency_mismatch'
  | 'manual_review_required'
  | 'refund_pending';

/**
 * Envelope produced ONLY by a trusted PaymentWebhookVerifier after
 * provider-specific raw-body signature verification succeeds.
 */
export interface VerifiedWebhookEnvelope {
  providerCode: Exclude<PaymentProviderCode, 'unconfigured'>;
  providerEventId: string;
  eventType: string;
  paymentIntentId?: string;
  providerSessionId?: string;
  providerTransactionRef?: string;
  observedStatus: ObservedProviderPaymentStatus;
  observedAmountMinorUnits: number;
  observedCurrency: CurrencyCode;
  environment: 'sandbox' | 'production';
  eventTimestamp: string;
  isTestFixture?: boolean;
}

export interface WebhookVerificationOutcome {
  isVerified: boolean;
  envelope?: VerifiedWebhookEnvelope;
  errorCode?: PaymentErrorCode;
  errorMessage?: string;
}

export interface ReconcileWebhookResult {
  success: boolean;
  isDuplicate: boolean;
  processingStatus: 'processed' | 'ignored_duplicate' | 'reconciliation_required';
  reconciliationOutcome?: ReconciliationOutcomeCode | null;
  paymentIntentId?: string | null;
  paymentStatus?: PaymentStatus;
  bookingStatus?: string;
  errorCode?: PaymentErrorCode;
  errorMessage?: string;
}

export interface WebhookApiResponse {
  received: boolean;
  isDuplicate?: boolean;
  processingStatus?: string;
  reconciliationOutcome?: ReconciliationOutcomeCode | null;
  errorCode?: PaymentErrorCode;
  message?: string;
}
