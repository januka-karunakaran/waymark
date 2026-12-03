/**
 * Waymark Mobile — Feature 05.4: Payment Gateway & Secure Checkout
 * Task 05.4.2: Authoritative Payment Status Lookup Handler
 */

import { PaymentApiResponse, PaymentIntentRecord } from '../types';
import { validateServerPaymentLookupPayload } from '../validation/checkoutValidation';
import { PaymentRepository } from '../services/paymentRepository';

export interface GetPaymentStatusHandlerContext {
  authenticatedUserId: string;
  repository: PaymentRepository;
}

export async function handleGetPaymentStatus(
  rawPayload: unknown,
  context: GetPaymentStatusHandlerContext
): Promise<PaymentApiResponse<PaymentIntentRecord>> {
  if (!context.authenticatedUserId || !context.authenticatedUserId.trim()) {
    return {
      success: false,
      error: {
        code: 'UNAUTHORIZED',
        message: 'Authentication required to query payment status.'
      }
    };
  }

  const validation = validateServerPaymentLookupPayload(rawPayload);
  if (!validation.isValid || !validation.data) {
    return {
      success: false,
      error: {
        code: validation.errorCode || 'INVALID_REQUEST',
        message: validation.errorMessage || 'Invalid payment lookup payload.'
      }
    };
  }

  if (!context.repository.isConfigured()) {
    return {
      success: false,
      error: {
        code: 'NOT_CONFIGURED',
        message: 'Payment repository is not configured.'
      }
    };
  }

  const outcome = await context.repository.getPaymentIntent({
    userId: context.authenticatedUserId,
    paymentIntentId: validation.data.paymentIntentId
  });

  if (!outcome.success || !outcome.paymentIntent) {
    return {
      success: false,
      error: {
        code: outcome.errorCode || 'BOOKING_NOT_FOUND',
        message: outcome.errorMessage || 'Payment intent was not found.'
      }
    };
  }

  return {
    success: true,
    data: outcome.paymentIntent
  };
}
