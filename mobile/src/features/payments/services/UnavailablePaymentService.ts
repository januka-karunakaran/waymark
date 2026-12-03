/**
 * Waymark Mobile — Feature 05.4: Payment Gateway & Secure Checkout
 * Task 05.4.1: Production-Safe Fallback PaymentService
 *
 * Enforces Zero-Simulation Principle:
 * When no approved merchant account or payment provider is configured,
 * all checkout, status, and refund operations fail closed safely without
 * fabricating payment intents, redirect URLs, or booking confirmations.
 */

import {
  PaymentIntentRecord,
  PaymentProviderCapability,
  PaymentResult,
  RefundStatusRecord
} from '../types/paymentTypes';
import { CheckoutSession, CheckoutSessionRequest } from '../types/checkoutTypes';
import { PaymentService } from './PaymentService';

const UNCONFIGURED_MESSAGE =
  'Payment gateway is not configured. Live payment collection is disabled until an approved merchant account and provider credentials are provisioned.';

export class UnavailablePaymentService implements PaymentService {
  async getReadiness(): Promise<PaymentResult<PaymentProviderCapability>> {
    return {
      success: true,
      data: {
        providerCode: 'unconfigured',
        readiness: 'not_configured',
        supportedCurrencies: [],
        supportsHostedCheckout: false,
        supportsRefunds: false,
        reason: UNCONFIGURED_MESSAGE
      }
    };
  }

  async createCheckoutSession(
    _request: CheckoutSessionRequest
  ): Promise<PaymentResult<CheckoutSession>> {
    return {
      success: false,
      error: {
        code: 'NOT_CONFIGURED',
        message: UNCONFIGURED_MESSAGE
      }
    };
  }

  async getPaymentStatus(_paymentIntentId: string): Promise<PaymentResult<PaymentIntentRecord>> {
    return {
      success: false,
      error: {
        code: 'NOT_CONFIGURED',
        message: UNCONFIGURED_MESSAGE
      }
    };
  }

  async cancelCheckoutSession(_sessionId: string): Promise<PaymentResult<PaymentIntentRecord>> {
    return {
      success: false,
      error: {
        code: 'NOT_CONFIGURED',
        message: UNCONFIGURED_MESSAGE
      }
    };
  }

  async getRefundStatus(_paymentIntentId: string): Promise<PaymentResult<RefundStatusRecord>> {
    return {
      success: false,
      error: {
        code: 'NOT_CONFIGURED',
        message: UNCONFIGURED_MESSAGE
      }
    };
  }
}
