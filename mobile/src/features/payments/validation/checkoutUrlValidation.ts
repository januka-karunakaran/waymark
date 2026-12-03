/**
 * Waymark Mobile — Feature 05.4: Payment Gateway & Secure Checkout
 * Task 05.4.2: Strict Hosted Checkout URL Allowlist Validation
 */

import { PaymentProviderCode, PaymentResult } from '../types/paymentTypes';

const ALLOWED_PROVIDER_HOSTS: Record<Exclude<PaymentProviderCode, 'unconfigured'>, readonly string[]> = {
  payhere: ['www.payhere.lk', 'sandbox.payhere.lk'],
  stripe: ['checkout.stripe.com'],
  paypal: ['www.paypal.com', 'www.sandbox.paypal.com']
};

export function validateHostedCheckoutUrl(
  rawUrl: unknown,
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

  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return {
      success: false,
      error: {
        code: 'INVALID_REQUEST',
        message: 'Provider checkout URL is missing.'
      }
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return {
      success: false,
      error: {
        code: 'INVALID_REQUEST',
        message: 'Provider checkout URL is malformed.'
      }
    };
  }

  if (parsed.protocol !== 'https:') {
    return {
      success: false,
      error: {
        code: 'INVALID_REQUEST',
        message: 'Hosted checkout URL must use HTTPS.'
      }
    };
  }

  if (parsed.username || parsed.password) {
    return {
      success: false,
      error: {
        code: 'INVALID_REQUEST',
        message: 'Hosted checkout URL must not contain embedded credentials.'
      }
    };
  }

  const allowedHosts = ALLOWED_PROVIDER_HOSTS[providerCode];
  const hostname = parsed.hostname.toLowerCase();
  if (!allowedHosts.includes(hostname)) {
    return {
      success: false,
      error: {
        code: 'INVALID_REQUEST',
        message: `Hosted checkout hostname '${hostname}' is not in the approved allowlist for '${providerCode}'.`
      }
    };
  }

  return { success: true, data: parsed.toString() };
}
