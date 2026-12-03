/**
 * Waymark Mobile — Feature 05.4: Payment Gateway & Secure Checkout
 * Task 05.4.3: Fail-Closed Unconfigured Webhook Verifier
 */

import { PaymentProviderCode } from '../../../../mobile/src/features/payments/types/paymentTypes';
import { WebhookVerificationOutcome } from '../types';
import { PaymentWebhookVerifier, RawWebhookRequest } from './PaymentWebhookVerifier';

export class UnconfiguredWebhookVerifier implements PaymentWebhookVerifier {
  isConfigured(): boolean {
    return false;
  }

  getProviderCode(): PaymentProviderCode {
    return 'unconfigured';
  }

  async verifyRawWebhook(_request: RawWebhookRequest): Promise<WebhookVerificationOutcome> {
    return {
      isVerified: false,
      errorCode: 'NOT_CONFIGURED',
      errorMessage: 'Payment webhook verification is not configured. No approved payment provider is active.'
    };
  }
}
