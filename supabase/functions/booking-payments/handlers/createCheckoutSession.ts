/**
 * Waymark Mobile — Feature 05.4: Payment Gateway & Secure Checkout
 * Task 05.4.2: Create Checkout Session Handler
 */

import { CheckoutSession, PaymentApiResponse } from '../types';
import { validateServerCheckoutPayload } from '../validation/checkoutValidation';
import { coordinateCheckoutSession } from '../services/checkoutCoordinator';
import { ServerPaymentProvider } from '../services/paymentProvider';
import { PaymentRepository } from '../services/paymentRepository';

export interface CreateCheckoutHandlerContext {
  authenticatedUserId: string;
  provider: ServerPaymentProvider;
  repository: PaymentRepository;
}

export async function handleCreateCheckoutSession(
  rawPayload: unknown,
  context: CreateCheckoutHandlerContext
): Promise<PaymentApiResponse<CheckoutSession>> {
  if (!context.authenticatedUserId || !context.authenticatedUserId.trim()) {
    return {
      success: false,
      error: {
        code: 'UNAUTHORIZED',
        message: 'Authentication required to initiate checkout.'
      }
    };
  }

  const validation = validateServerCheckoutPayload(rawPayload);
  if (!validation.isValid || !validation.data) {
    return {
      success: false,
      error: {
        code: validation.errorCode || 'INVALID_REQUEST',
        message: validation.errorMessage || 'Invalid checkout request payload.'
      }
    };
  }

  return coordinateCheckoutSession({
    userId: context.authenticatedUserId,
    bookingId: validation.data.bookingId,
    idempotencyKey: validation.data.idempotencyKey,
    returnUrl: validation.data.returnUrl,
    cancelUrl: validation.data.cancelUrl,
    provider: context.provider,
    repository: context.repository
  });
}
