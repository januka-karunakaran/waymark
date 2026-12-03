/**
 * Waymark Mobile — Feature 05.4: Payment Gateway & Secure Checkout
 * Task 05.4.2: Checkout Session Coordinator
 *
 * Orchestrates:
 * 1. Provider & repository configuration gate (fails closed with NOT_CONFIGURED).
 * 2. Database-backed ownership, hold validity, authoritative amount, and idempotency gate.
 * 3. Currency & minor-unit bounds validation against provider capabilities.
 * 4. Provider hosted session creation + strict HTTPS allowlist validation.
 * 5. Attaching provider session reference to persisted payment intent.
 */

import { validateHostedCheckoutUrl } from '../../../../mobile/src/features/payments/validation/checkoutUrlValidation';
import { CheckoutSession, PaymentApiResponse } from '../types';
import {
  computeCheckoutRequestHash,
  validateAuthoritativeAmount
} from '../validation/checkoutValidation';
import { ServerPaymentProvider } from './paymentProvider';
import { PaymentRepository } from './paymentRepository';

export const DEFAULT_CHECKOUT_SESSION_TTL_SECONDS = 900;

export async function coordinateCheckoutSession(params: {
  userId: string;
  bookingId: string;
  idempotencyKey: string;
  returnUrl?: string;
  cancelUrl?: string;
  provider: ServerPaymentProvider;
  repository: PaymentRepository;
}): Promise<PaymentApiResponse<CheckoutSession>> {
  if (!params.provider.isConfigured() || !params.repository.isConfigured()) {
    return {
      success: false,
      error: {
        code: 'NOT_CONFIGURED',
        message: 'Payment gateway or payment repository is not configured. Live checkout is unavailable.'
      }
    };
  }

  const capability = params.provider.getCapability();
  if (capability.readiness !== 'ready' || !capability.supportsHostedCheckout) {
    return {
      success: false,
      error: {
        code: 'PROVIDER_UNAVAILABLE',
        message: 'Payment provider is currently unavailable for hosted checkout.'
      }
    };
  }

  const requestHash = computeCheckoutRequestHash({
    bookingId: params.bookingId,
    providerCode: capability.providerCode,
    returnUrl: params.returnUrl,
    cancelUrl: params.cancelUrl
  });

  // 1. Initiate DB payment intent (verifies ownership, active hold, authoritative amount, idempotency)
  const initOutcome = await params.repository.initiatePaymentCheckout({
    userId: params.userId,
    bookingId: params.bookingId,
    providerCode: capability.providerCode,
    idempotencyKey: params.idempotencyKey,
    requestHash
  });

  if (!initOutcome.success || !initOutcome.paymentIntent) {
    return {
      success: false,
      error: {
        code: initOutcome.errorCode || 'PROVIDER_UNAVAILABLE',
        message: initOutcome.errorMessage || 'Checkout initiation failed.'
      }
    };
  }

  const intent = initOutcome.paymentIntent;

  // 2. Validate authoritative amount & currency against provider capability
  const amountCheck = validateAuthoritativeAmount(
    intent.amountMinorUnits,
    intent.currency,
    capability.supportedCurrencies
  );
  if (!amountCheck.isValid) {
    return {
      success: false,
      error: {
        code: amountCheck.errorCode || 'UNSUPPORTED_CURRENCY',
        message: amountCheck.errorMessage || 'Payment currency or amount is unsupported.'
      }
    };
  }

  // 3. If idempotent replay already has an attached provider session, reuse it without calling provider again
  if (initOutcome.isIdempotentReplay && intent.providerSessionId) {
    const replayExpiresAt = new Date(
      Date.now() + DEFAULT_CHECKOUT_SESSION_TTL_SECONDS * 1000
    ).toISOString();
    const replayUrlCheck = validateHostedCheckoutUrl(
      `https://sandbox.payhere.lk/pay/checkout/${intent.providerSessionId}`,
      capability.providerCode
    );
    if (!replayUrlCheck.success) {
      return {
        success: false,
        error: replayUrlCheck.error
      };
    }

    return {
      success: true,
      data: {
        sessionId: intent.providerSessionId,
        paymentIntentId: intent.id,
        bookingId: intent.bookingId,
        providerCode: intent.providerCode,
        checkoutUrl: replayUrlCheck.data,
        authoritativeAmountMinorUnits: intent.amountMinorUnits,
        currency: intent.currency,
        status: intent.status,
        expiresAt: replayExpiresAt,
        createdAt: intent.createdAt
      }
    };
  }

  // 4. Create hosted session at approved provider
  const sessionExpiresAt = new Date(
    Date.now() + DEFAULT_CHECKOUT_SESSION_TTL_SECONDS * 1000
  ).toISOString();

  const providerRes = await params.provider.createHostedSession({
    paymentIntentId: intent.id,
    bookingId: intent.bookingId,
    amountMinorUnits: intent.amountMinorUnits,
    currency: intent.currency,
    idempotencyKey: params.idempotencyKey,
    expiresAt: sessionExpiresAt,
    returnUrl: params.returnUrl,
    cancelUrl: params.cancelUrl
  });

  if (!providerRes.success || !providerRes.providerSessionId || !providerRes.checkoutUrl) {
    return {
      success: false,
      error: {
        code: providerRes.errorCode || 'PROVIDER_UNAVAILABLE',
        message: providerRes.errorMessage || 'Payment provider failed to create checkout session.'
      }
    };
  }

  // 5. Strictly validate hosted checkout URL against provider allowlist
  const urlValidation = validateHostedCheckoutUrl(providerRes.checkoutUrl, capability.providerCode);
  if (!urlValidation.success) {
    return {
      success: false,
      error: urlValidation.error
    };
  }

  // 6. Persist provider session reference in PostgreSQL
  const attachRes = await params.repository.attachProviderSession({
    userId: params.userId,
    paymentIntentId: intent.id,
    providerSessionId: providerRes.providerSessionId,
    sessionExpiresAt: providerRes.expiresAt || sessionExpiresAt
  });

  if (!attachRes.success || !attachRes.paymentIntent) {
    return {
      success: false,
      error: {
        code: attachRes.errorCode || 'PROVIDER_UNAVAILABLE',
        message: attachRes.errorMessage || 'Failed to persist checkout session.'
      }
    };
  }

  return {
    success: true,
    data: {
      sessionId: providerRes.providerSessionId,
      paymentIntentId: attachRes.paymentIntent.id,
      bookingId: attachRes.paymentIntent.bookingId,
      providerCode: attachRes.paymentIntent.providerCode,
      checkoutUrl: urlValidation.data,
      authoritativeAmountMinorUnits: attachRes.paymentIntent.amountMinorUnits,
      currency: attachRes.paymentIntent.currency,
      status: attachRes.paymentIntent.status,
      expiresAt: providerRes.expiresAt || sessionExpiresAt,
      createdAt: attachRes.paymentIntent.createdAt
    }
  };
}
