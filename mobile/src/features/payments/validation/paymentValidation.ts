/**
 * Waymark Mobile — Feature 05.4: Payment Gateway & Secure Checkout
 * Task 05.4.1: Money, Currency Exponent, & Security Input Validation
 */

import { CurrencyCode } from '../../booking/types/fareTypes';
import { PaymentError, PaymentProviderCode, PaymentResult } from '../types/paymentTypes';
import { CheckoutSessionRequest } from '../types/checkoutTypes';

/**
 * ISO 4217 decimal exponents for supported Waymark currencies.
 * Never assume all currencies use 2 decimal places (e.g. JPY has exponent 0).
 */
export const CURRENCY_EXPONENTS: Record<CurrencyCode, number> = {
  USD: 2,
  EUR: 2,
  GBP: 2,
  LKR: 2,
  JPY: 0,
  AUD: 2,
  CAD: 2,
  CHF: 2,
  SGD: 2
};

export const SUPPORTED_CURRENCIES: readonly CurrencyCode[] = Object.keys(
  CURRENCY_EXPONENTS
) as CurrencyCode[];

export const MAX_PAYMENT_MINOR_UNITS = 100_000_000; // Safe upper bound per transaction

const IDEMPOTENCY_KEY_REGEX = /^[A-Za-z0-9_-]{16,128}$/;
const UUID_OR_ID_REGEX = /^[A-Za-z0-9_-]{8,128}$/;
const DANGEROUS_CHAR_REGEX = /[<>{}\0]/;

/**
 * Forbidden client-supplied fields that could attempt price tampering,
 * status spoofing, or raw card/PAN/CVV transmission.
 */
const FORBIDDEN_PAYMENT_FIELDS = [
  'amountMinorUnits',
  'totalAmountMinorUnits',
  'amount',
  'price',
  'currency',
  'status',
  'paymentStatus',
  'isPaid',
  'userId',
  'user_id',
  'merchantId',
  'merchantSecret',
  'cardNumber',
  'pan',
  'cvv',
  'cvc',
  'pin',
  'trackData'
] as const;

export function getCurrencyExponent(currency: CurrencyCode): number {
  return CURRENCY_EXPONENTS[currency];
}

export function validateCurrencyCode(currency: unknown): PaymentResult<CurrencyCode> {
  if (typeof currency !== 'string' || !SUPPORTED_CURRENCIES.includes(currency as CurrencyCode)) {
    return {
      success: false,
      error: {
        code: 'UNSUPPORTED_CURRENCY',
        message: `Currency '${String(currency)}' is not a supported ISO 4217 currency.`
      }
    };
  }
  return { success: true, data: currency as CurrencyCode };
}

export function validateMinorUnitAmount(
  amountMinorUnits: unknown,
  currency: CurrencyCode,
  providerSupportedCurrencies?: readonly CurrencyCode[]
): PaymentResult<number> {
  const currencyCheck = validateCurrencyCode(currency);
  if (!currencyCheck.success) {
    return currencyCheck;
  }

  if (
    providerSupportedCurrencies &&
    !providerSupportedCurrencies.includes(currencyCheck.data)
  ) {
    return {
      success: false,
      error: {
        code: 'UNSUPPORTED_CURRENCY',
        message: `Configured payment provider does not support currency '${currencyCheck.data}'.`
      }
    };
  }

  if (
    typeof amountMinorUnits !== 'number' ||
    !Number.isSafeInteger(amountMinorUnits) ||
    amountMinorUnits <= 0 ||
    amountMinorUnits > MAX_PAYMENT_MINOR_UNITS
  ) {
    return {
      success: false,
      error: {
        code: 'INVALID_AMOUNT',
        message: 'Payment amount must be a positive safe integer in currency minor units within allowed bounds.'
      }
    };
  }

  return { success: true, data: amountMinorUnits };
}

export function validateCheckoutRequest(rawInput: unknown): PaymentResult<CheckoutSessionRequest> {
  if (typeof rawInput !== 'object' || rawInput === null) {
    return {
      success: false,
      error: {
        code: 'INVALID_REQUEST',
        message: 'Checkout request payload must be a valid JSON object.'
      }
    };
  }

  const record = rawInput as Record<string, unknown>;

  for (const field of FORBIDDEN_PAYMENT_FIELDS) {
    if (field in record && record[field] !== undefined) {
      const isSensitive = ['cardNumber', 'pan', 'cvv', 'cvc', 'pin', 'trackData'].includes(field);
      return {
        success: false,
        error: {
          code: isSensitive ? 'SENSITIVE_INPUT_REJECTED' : 'INVALID_REQUEST',
          message: isSensitive
            ? `Security violation: raw card credential '${field}' is strictly forbidden.`
            : `Security violation: client-controlled field '${field}' is strictly prohibited.`
        }
      };
    }
  }

  if (typeof record.bookingId !== 'string' || !UUID_OR_ID_REGEX.test(record.bookingId.trim())) {
    return {
      success: false,
      error: {
        code: 'INVALID_REQUEST',
        message: 'Valid bookingId is required to initiate checkout.'
      }
    };
  }

  if (
    typeof record.idempotencyKey !== 'string' ||
    !IDEMPOTENCY_KEY_REGEX.test(record.idempotencyKey.trim())
  ) {
    return {
      success: false,
      error: {
        code: 'INVALID_REQUEST',
        message: 'idempotencyKey must be 16-128 characters [A-Za-z0-9_-].'
      }
    };
  }

  const bookingId = record.bookingId.trim();
  const idempotencyKey = record.idempotencyKey.trim();

  if (DANGEROUS_CHAR_REGEX.test(bookingId)) {
    return {
      success: false,
      error: {
        code: 'INVALID_REQUEST',
        message: 'bookingId contains illegal characters.'
      }
    };
  }

  return {
    success: true,
    data: {
      bookingId,
      idempotencyKey,
      returnUrl: typeof record.returnUrl === 'string' ? record.returnUrl : undefined,
      cancelUrl: typeof record.cancelUrl === 'string' ? record.cancelUrl : undefined
    }
  };
}

export function validateProviderSessionReference(
  sessionId: unknown,
  providerCode: PaymentProviderCode
): PaymentResult<string> {
  if (providerCode === 'unconfigured') {
    return {
      success: false,
      error: {
        code: 'NOT_CONFIGURED',
        message: 'Payment provider is not configured.'
      }
    };
  }

  if (
    typeof sessionId !== 'string' ||
    !sessionId.trim() ||
    sessionId.trim().length > 128 ||
    DANGEROUS_CHAR_REGEX.test(sessionId)
  ) {
    return {
      success: false,
      error: {
        code: 'INVALID_REQUEST',
        message: 'Invalid provider session reference.'
      }
    };
  }

  return { success: true, data: sessionId.trim() };
}

export function sanitizePaymentError(
  code: PaymentError['code'],
  publicMessage: string
): PaymentError {
  return {
    code,
    message: publicMessage
  };
}
