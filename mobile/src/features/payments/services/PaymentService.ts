/**
 * Waymark Mobile — Feature 05.4: Payment Gateway & Secure Checkout
 * Task 05.4.1: Provider-Independent PaymentService Contract
 */

import {
  PaymentIntentRecord,
  PaymentProviderCapability,
  PaymentResult,
  RefundStatusRecord
} from '../types/paymentTypes';
import { CheckoutSession, CheckoutSessionRequest } from '../types/checkoutTypes';

export interface PaymentService {
  /**
   * Reports current payment provider configuration & currency capabilities.
   */
  getReadiness(): Promise<PaymentResult<PaymentProviderCapability>>;

  /**
   * Requests a server-authoritative checkout session for an active held booking.
   */
  createCheckoutSession(request: CheckoutSessionRequest): Promise<PaymentResult<CheckoutSession>>;

  /**
   * Queries authoritative server-side payment status (never trusts redirect params).
   */
  getPaymentStatus(paymentIntentId: string): Promise<PaymentResult<PaymentIntentRecord>>;

  /**
   * Cancels an open checkout session if supported by the provider.
   */
  cancelCheckoutSession(sessionId: string): Promise<PaymentResult<PaymentIntentRecord>>;

  /**
   * Retrieves refund status when applicable; returns explicit unsupported/not_configured
   * when no refund gateway integration is active.
   */
  getRefundStatus(paymentIntentId: string): Promise<PaymentResult<RefundStatusRecord>>;
}
