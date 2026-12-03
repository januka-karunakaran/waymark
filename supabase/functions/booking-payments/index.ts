/**
 * Waymark Mobile — Feature 05.4: Payment Gateway & Secure Checkout
 * Task 05.4.2: Supabase Edge Function Entrypoint for Booking Payments
 */

import { defaultJwtVerifier } from '../booking-reservations/index';
import { PaymentApiEnvelope, PaymentApiResponse } from './types';
import { MAX_PAYMENT_REQUEST_BYTES } from './validation/checkoutValidation';
import {
  ServerPaymentProvider,
  UnconfiguredPaymentProvider
} from './services/paymentProvider';
import {
  PaymentRepository,
  UnconfiguredPaymentRepository
} from './services/paymentRepository';
import { handleCreateCheckoutSession } from './handlers/createCheckoutSession';
import { handleGetPaymentStatus } from './handlers/getPaymentStatus';

export const PAYMENT_CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

export interface PaymentEdgeFunctionContext {
  provider?: ServerPaymentProvider;
  repository?: PaymentRepository;
  jwtVerifier?: (authHeader: string | null) => Promise<{ userId: string | null; error?: string }>;
}

export async function processPaymentHttpRequest(
  request: {
    method: string;
    headers: Record<string, string | undefined>;
    rawBody?: string;
  },
  contextOverrides?: PaymentEdgeFunctionContext
): Promise<{ status: number; headers: Record<string, string>; body: string }> {
  if (request.method === 'OPTIONS') {
    return { status: 204, headers: PAYMENT_CORS_HEADERS, body: '' };
  }

  const jsonHeaders = {
    ...PAYMENT_CORS_HEADERS,
    'Content-Type': 'application/json'
  };

  try {
    if (request.rawBody && request.rawBody.length > MAX_PAYMENT_REQUEST_BYTES) {
      const errorResp: PaymentApiResponse<never> = {
        success: false,
        error: {
          code: 'INVALID_REQUEST',
          message: `Request payload exceeds maximum allowed size of ${MAX_PAYMENT_REQUEST_BYTES} bytes.`
        }
      };
      return { status: 413, headers: jsonHeaders, body: JSON.stringify(errorResp) };
    }

    let envelope: PaymentApiEnvelope;
    try {
      envelope = JSON.parse(request.rawBody || '{}');
    } catch {
      const errorResp: PaymentApiResponse<never> = {
        success: false,
        error: {
          code: 'INVALID_REQUEST',
          message: 'Malformed JSON payload.'
        }
      };
      return { status: 400, headers: jsonHeaders, body: JSON.stringify(errorResp) };
    }

    const provider = contextOverrides?.provider ?? new UnconfiguredPaymentProvider();
    const repository = contextOverrides?.repository ?? new UnconfiguredPaymentRepository();

    if (envelope.action === 'readiness') {
      return {
        status: 200,
        headers: jsonHeaders,
        body: JSON.stringify({
          success: true,
          data: provider.getCapability()
        })
      };
    }

    const authHeader = request.headers['authorization'] || request.headers['Authorization'] || null;
    const jwtVerifier = contextOverrides?.jwtVerifier ?? defaultJwtVerifier;
    const authResult = await jwtVerifier(authHeader);

    if (!authResult.userId) {
      const errorResp: PaymentApiResponse<never> = {
        success: false,
        error: {
          code: 'UNAUTHORIZED',
          message: authResult.error || 'Authentication required for payment operations.'
        }
      };
      return { status: 401, headers: jsonHeaders, body: JSON.stringify(errorResp) };
    }

    switch (envelope.action) {
      case 'create_checkout_session': {
        const res = await handleCreateCheckoutSession(envelope.payload, {
          authenticatedUserId: authResult.userId,
          provider,
          repository
        });
        const status = res.success
          ? 201
          : res.error.code === 'UNAUTHORIZED'
          ? 401
          : res.error.code === 'BOOKING_NOT_FOUND'
          ? 404
          : res.error.code === 'IDEMPOTENCY_CONFLICT' ||
            res.error.code === 'INVALID_STATE_TRANSITION' ||
            res.error.code === 'HOLD_EXPIRED'
          ? 409
          : res.error.code === 'NOT_CONFIGURED' || res.error.code === 'PROVIDER_UNAVAILABLE'
          ? 503
          : 400;
        return { status, headers: jsonHeaders, body: JSON.stringify(res) };
      }

      case 'get_payment_status': {
        const res = await handleGetPaymentStatus(envelope.payload, {
          authenticatedUserId: authResult.userId,
          repository
        });
        const status = res.success
          ? 200
          : res.error.code === 'UNAUTHORIZED'
          ? 401
          : res.error.code === 'BOOKING_NOT_FOUND'
          ? 404
          : res.error.code === 'NOT_CONFIGURED' || res.error.code === 'PROVIDER_UNAVAILABLE'
          ? 503
          : 400;
        return { status, headers: jsonHeaders, body: JSON.stringify(res) };
      }

      default: {
        const errorResp: PaymentApiResponse<never> = {
          success: false,
          error: {
            code: 'INVALID_REQUEST',
            message: `Unsupported payment action '${String(envelope.action)}'.`
          }
        };
        return { status: 400, headers: jsonHeaders, body: JSON.stringify(errorResp) };
      }
    }
  } catch {
    const errorResp: PaymentApiResponse<never> = {
      success: false,
      error: {
        code: 'PROVIDER_UNAVAILABLE',
        message: 'Unexpected error in payment gateway boundary.'
      }
    };
    return { status: 500, headers: jsonHeaders, body: JSON.stringify(errorResp) };
  }
}
