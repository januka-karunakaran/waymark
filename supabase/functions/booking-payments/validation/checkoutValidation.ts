/**
 * Waymark Mobile — Feature 05.4: Payment Gateway & Secure Checkout
 * Task 05.4.2: Server-Side Checkout Payload & URL Validation
 */

import {
  validateCheckoutRequest,
  validateMinorUnitAmount
} from '../../../../mobile/src/features/payments/validation/paymentValidation';
import { CheckoutSessionRequest } from '../../../../mobile/src/features/payments/types/checkoutTypes';
import {
  CurrencyCode,
  PaymentErrorCode,
  PaymentStatusLookupPayload
} from '../types';

export const MAX_PAYMENT_REQUEST_BYTES = 16 * 1024;
const UUID_OR_ID_REGEX = /^[A-Za-z0-9_-]{8,128}$/;

export interface ServerValidationOutcome<T> {
  isValid: boolean;
  errorCode?: PaymentErrorCode;
  errorMessage?: string;
  data?: T;
}

export function validateServerCheckoutPayload(
  rawInput: unknown
): ServerValidationOutcome<CheckoutSessionRequest> {
  const res = validateCheckoutRequest(rawInput);
  if (!res.success) {
    return {
      isValid: false,
      errorCode: res.error.code,
      errorMessage: res.error.message
    };
  }
  return { isValid: true, data: res.data };
}

export function validateServerPaymentLookupPayload(
  rawInput: unknown
): ServerValidationOutcome<PaymentStatusLookupPayload> {
  if (typeof rawInput !== 'object' || rawInput === null) {
    return {
      isValid: false,
      errorCode: 'INVALID_REQUEST',
      errorMessage: 'Request payload must be a JSON object.'
    };
  }
  const record = rawInput as Record<string, unknown>;
  if (
    typeof record.paymentIntentId !== 'string' ||
    !UUID_OR_ID_REGEX.test(record.paymentIntentId.trim())
  ) {
    return {
      isValid: false,
      errorCode: 'INVALID_REQUEST',
      errorMessage: 'Valid paymentIntentId is required.'
    };
  }
  return {
    isValid: true,
    data: { paymentIntentId: record.paymentIntentId.trim() }
  };
}

export function validateAuthoritativeAmount(
  amountMinorUnits: number,
  currency: CurrencyCode,
  supportedCurrencies: readonly CurrencyCode[]
): ServerValidationOutcome<number> {
  const res = validateMinorUnitAmount(amountMinorUnits, currency, supportedCurrencies);
  if (!res.success) {
    return {
      isValid: false,
      errorCode: res.error.code,
      errorMessage: res.error.message
    };
  }
  return { isValid: true, data: res.data };
}

export function computeCheckoutRequestHash(params: {
  bookingId: string;
  providerCode: string;
  returnUrl?: string;
  cancelUrl?: string;
}): string {
  const canonical = `${params.bookingId.trim()}:${params.providerCode}:${params.returnUrl ?? ''}:${params.cancelUrl ?? ''}`;
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < canonical.length; i++) {
    const ch = canonical.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const p1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const p2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `chk_${p1}${p2}`;
}
