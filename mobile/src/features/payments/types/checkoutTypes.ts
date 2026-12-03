/**
 * Waymark Mobile — Feature 05.4: Payment Gateway & Secure Checkout
 * Task 05.4.1: Checkout Session Request & Response Contracts
 */

import { CurrencyCode } from '../../booking/types/fareTypes';
import { PaymentProviderCode, PaymentStatus } from './paymentTypes';

/**
 * Client checkout initiation request.
 * Security rule: Client NEVER supplies authoritative amount, currency,
 * merchant recipient, or payment status.
 */
export interface CheckoutSessionRequest {
  bookingId: string;
  idempotencyKey: string;
  returnUrl?: string;
  cancelUrl?: string;
}

export interface CheckoutSession {
  sessionId: string;
  paymentIntentId: string;
  bookingId: string;
  providerCode: PaymentProviderCode;
  checkoutUrl: string;
  authoritativeAmountMinorUnits: number;
  currency: CurrencyCode;
  status: PaymentStatus;
  expiresAt: string;
  createdAt: string;
}
