/**
 * Waymark Mobile — Feature 05.4: Payment Gateway & Secure Checkout
 * Task 05.4.2: Edge Function Types & Result Contracts
 */

import { CurrencyCode } from '../../../mobile/src/features/booking/types/fareTypes';
import {
  PaymentErrorCode,
  PaymentIntentRecord,
  PaymentProviderCapability,
  PaymentProviderCode
} from '../../../mobile/src/features/payments/types/paymentTypes';
import { CheckoutSession } from '../../../mobile/src/features/payments/types/checkoutTypes';

export type PaymentAction = 'readiness' | 'create_checkout_session' | 'get_payment_status';

export interface PaymentApiEnvelope<T = unknown> {
  action: PaymentAction;
  payload: T;
}

export interface PaymentBackendError {
  code: PaymentErrorCode;
  message: string;
}

export type PaymentApiResponse<T> =
  | { success: true; data: T }
  | { success: false; error: PaymentBackendError };

export interface PaymentStatusLookupPayload {
  paymentIntentId: string;
}

export interface ProviderCreateSessionInput {
  paymentIntentId: string;
  bookingId: string;
  amountMinorUnits: number;
  currency: CurrencyCode;
  idempotencyKey: string;
  expiresAt: string;
  returnUrl?: string;
  cancelUrl?: string;
}

export interface ProviderCreateSessionResult {
  success: boolean;
  providerCode: PaymentProviderCode;
  providerSessionId?: string;
  checkoutUrl?: string;
  expiresAt?: string;
  errorCode?: PaymentErrorCode;
  errorMessage?: string;
}

export type {
  CurrencyCode,
  PaymentErrorCode,
  PaymentIntentRecord,
  PaymentProviderCapability,
  PaymentProviderCode,
  CheckoutSession
};
