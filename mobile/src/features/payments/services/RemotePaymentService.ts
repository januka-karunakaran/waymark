/**
 * Waymark Mobile — Feature 05.4: Payment Gateway & Secure Checkout
 * Task 05.4.2: RemotePaymentService Client Adapter
 */

import { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseClient } from '../../auth/providers/supabaseClient';
import {
  PaymentErrorCode,
  PaymentIntentRecord,
  PaymentProviderCapability,
  PaymentResult,
  RefundStatusRecord
} from '../types/paymentTypes';
import { CheckoutSession, CheckoutSessionRequest } from '../types/checkoutTypes';
import { validateCheckoutRequest } from '../validation/paymentValidation';
import { validateHostedCheckoutUrl } from '../validation/checkoutUrlValidation';
import { PaymentService } from './PaymentService';
import { PaymentApiResponse } from '../../../../../supabase/functions/booking-payments/types';

export interface RemotePaymentServiceConfig {
  supabaseClient?: SupabaseClient | null;
  functionName?: string;
  timeoutMs?: number;
  customInvoker?: (action: string, payload: unknown) => Promise<PaymentResult<unknown>>;
}

const DEFAULT_TIMEOUT_MS = 15_000;

export class RemotePaymentService implements PaymentService {
  private client: SupabaseClient | null;
  private functionName: string;
  private timeoutMs: number;
  private customInvoker?: (action: string, payload: unknown) => Promise<PaymentResult<unknown>>;

  constructor(config: RemotePaymentServiceConfig = {}) {
    this.client = config.supabaseClient ?? null;
    this.functionName = config.functionName || 'booking-payments';
    this.timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.customInvoker = config.customInvoker;
  }

  private getEffectiveClient(): SupabaseClient | null {
    return this.client ?? getSupabaseClient();
  }

  private mapErrorCode(code: string | undefined): PaymentErrorCode {
    const valid: PaymentErrorCode[] = [
      'NOT_CONFIGURED',
      'INVALID_REQUEST',
      'INVALID_AMOUNT',
      'UNSUPPORTED_CURRENCY',
      'UNAUTHORIZED',
      'BOOKING_NOT_FOUND',
      'HOLD_EXPIRED',
      'INVALID_STATE_TRANSITION',
      'IDEMPOTENCY_CONFLICT',
      'PROVIDER_UNAVAILABLE',
      'SENSITIVE_INPUT_REJECTED',
      'UNSUPPORTED_OPERATION',
      'RECONCILIATION_REQUIRED'
    ];
    return valid.includes(code as PaymentErrorCode)
      ? (code as PaymentErrorCode)
      : 'PROVIDER_UNAVAILABLE';
  }

  private async invokeWithTimeout<T>(
    action: string,
    payload: unknown,
    requireAuth: boolean
  ): Promise<PaymentResult<T>> {
    if (this.customInvoker) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const timeoutPromise = new Promise<PaymentResult<unknown>>((resolve) => {
          timer = setTimeout(() => {
            resolve({
              success: false,
              error: {
                code: 'PROVIDER_UNAVAILABLE',
                message: 'Payment request timed out. Please check payment status before retrying.'
              }
            });
          }, this.timeoutMs);
        });
        const res = await Promise.race([this.customInvoker(action, payload), timeoutPromise]);
        return res as PaymentResult<T>;
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    const client = this.getEffectiveClient();
    if (!client) {
      return {
        success: false,
        error: {
          code: 'NOT_CONFIGURED',
          message: 'Supabase client is not configured for payment operations.'
        }
      };
    }

    if (requireAuth) {
      const { data: sessionData, error: sessionError } = await client.auth.getSession();
      if (sessionError || !sessionData.session) {
        return {
          success: false,
          error: {
            code: 'UNAUTHORIZED',
            message: 'Active authentication session is required for payment operations.'
          }
        };
      }
    }

    try {
      const { data, error } = await client.functions.invoke(this.functionName, {
        body: { action, payload }
      });

      if (error) {
        return {
          success: false,
          error: {
            code: 'PROVIDER_UNAVAILABLE',
            message: error.message || 'Payment service communication error.'
          }
        };
      }

      const response = data as PaymentApiResponse<T>;
      if (!response || !response.success) {
        return {
          success: false,
          error: {
            code: this.mapErrorCode(response?.error?.code),
            message: response?.error?.message || 'Payment operation failed.'
          }
        };
      }

      return { success: true, data: response.data };
    } catch {
      return {
        success: false,
        error: {
          code: 'PROVIDER_UNAVAILABLE',
          message: 'Unexpected network error communicating with payment service.'
        }
      };
    }
  }

  async getReadiness(): Promise<PaymentResult<PaymentProviderCapability>> {
    return this.invokeWithTimeout<PaymentProviderCapability>('readiness', {}, false);
  }

  async createCheckoutSession(
    request: CheckoutSessionRequest
  ): Promise<PaymentResult<CheckoutSession>> {
    const preflight = validateCheckoutRequest(request);
    if (!preflight.success) {
      return preflight;
    }

    const res = await this.invokeWithTimeout<CheckoutSession>(
      'create_checkout_session',
      preflight.data,
      true
    );
    if (!res.success) {
      return res;
    }

    const urlCheck = validateHostedCheckoutUrl(res.data.checkoutUrl, res.data.providerCode);
    if (!urlCheck.success) {
      return urlCheck;
    }

    return {
      success: true,
      data: {
        ...res.data,
        checkoutUrl: urlCheck.data
      }
    };
  }

  async getPaymentStatus(paymentIntentId: string): Promise<PaymentResult<PaymentIntentRecord>> {
    if (!paymentIntentId || !paymentIntentId.trim()) {
      return {
        success: false,
        error: {
          code: 'INVALID_REQUEST',
          message: 'paymentIntentId is required.'
        }
      };
    }

    return this.invokeWithTimeout<PaymentIntentRecord>(
      'get_payment_status',
      { paymentIntentId: paymentIntentId.trim() },
      true
    );
  }

  async cancelCheckoutSession(_sessionId: string): Promise<PaymentResult<PaymentIntentRecord>> {
    return {
      success: false,
      error: {
        code: 'UNSUPPORTED_OPERATION',
        message: 'Checkout session cancellation is not supported directly by this provider.'
      }
    };
  }

  async getRefundStatus(_paymentIntentId: string): Promise<PaymentResult<RefundStatusRecord>> {
    return {
      success: false,
      error: {
        code: 'NOT_CONFIGURED',
        message: 'Refund reconciliation is not configured in Task 05.4.2.'
      }
    };
  }
}
