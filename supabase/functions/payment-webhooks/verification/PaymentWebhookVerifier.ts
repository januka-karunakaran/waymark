/**
 * Waymark Mobile — Feature 05.4: Payment Gateway & Secure Checkout
 * Task 05.4.3: Provider-Specific Webhook Verification Interface
 */

import {
  PaymentProviderCode
} from '../../../../mobile/src/features/payments/types/paymentTypes';
import {
  VerifiedWebhookEnvelope,
  WebhookVerificationOutcome
} from '../types';

export interface RawWebhookRequest {
  rawBody: string;
  headers: Record<string, string | undefined>;
}

export interface PaymentWebhookVerifier {
  isConfigured(): boolean;
  getProviderCode(): PaymentProviderCode;
  verifyRawWebhook(request: RawWebhookRequest): Promise<WebhookVerificationOutcome>;
}

/**
 * Isolated Test-Only Verifier for automated unit & integration tests.
 * Requires explicit `x-waymark-test-signature` header and valid JSON test envelope.
 * NEVER selectable in production runtime.
 */
export class TestDoubleWebhookVerifier implements PaymentWebhookVerifier {
  private expectedSecret: string;
  private providerCode: Exclude<PaymentProviderCode, 'unconfigured'>;
  private expectedEnvironment: 'sandbox' | 'production';
  private maxTimestampAgeMs: number;

  constructor(options?: {
    expectedSecret?: string;
    providerCode?: Exclude<PaymentProviderCode, 'unconfigured'>;
    expectedEnvironment?: 'sandbox' | 'production';
    maxTimestampAgeMs?: number;
  }) {
    this.expectedSecret = options?.expectedSecret ?? 'test-only-webhook-secret';
    this.providerCode = options?.providerCode ?? 'payhere';
    this.expectedEnvironment = options?.expectedEnvironment ?? 'sandbox';
    this.maxTimestampAgeMs = options?.maxTimestampAgeMs ?? 5 * 60 * 1000;
  }

  isConfigured(): boolean {
    return true;
  }

  getProviderCode(): PaymentProviderCode {
    return this.providerCode;
  }

  async verifyRawWebhook(request: RawWebhookRequest): Promise<WebhookVerificationOutcome> {
    const sig =
      request.headers['x-waymark-test-signature'] ||
      request.headers['X-Waymark-Test-Signature'];

    if (!sig || !sig.trim()) {
      return {
        isVerified: false,
        errorCode: 'UNAUTHORIZED',
        errorMessage: 'Missing webhook signature header.'
      };
    }

    // Bind test signature to rawBody length + expectedSecret to catch raw body tampering
    const expectedSig = `test-sig:${this.expectedSecret}:${request.rawBody.length}`;
    if (sig !== expectedSig) {
      return {
        isVerified: false,
        errorCode: 'UNAUTHORIZED',
        errorMessage: 'Invalid webhook signature or tampered raw payload.'
      };
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(request.rawBody);
    } catch {
      return {
        isVerified: false,
        errorCode: 'INVALID_REQUEST',
        errorMessage: 'Malformed webhook JSON payload.'
      };
    }

    if (parsed.environment !== this.expectedEnvironment) {
      return {
        isVerified: false,
        errorCode: 'INVALID_REQUEST',
        errorMessage: `Webhook environment '${String(parsed.environment)}' does not match configured '${this.expectedEnvironment}'.`
      };
    }

    if (typeof parsed.eventTimestamp !== 'string') {
      return {
        isVerified: false,
        errorCode: 'UNAUTHORIZED',
        errorMessage: 'Missing webhook event timestamp.'
      };
    }

    const tsMs = new Date(parsed.eventTimestamp).getTime();
    if (Number.isNaN(tsMs) || Math.abs(Date.now() - tsMs) > this.maxTimestampAgeMs) {
      return {
        isVerified: false,
        errorCode: 'UNAUTHORIZED',
        errorMessage: 'Webhook signature timestamp is outside allowed tolerance.'
      };
    }

    const envelope: VerifiedWebhookEnvelope = {
      providerCode: this.providerCode,
      providerEventId: String(parsed.providerEventId ?? ''),
      eventType: String(parsed.eventType ?? ''),
      paymentIntentId: typeof parsed.paymentIntentId === 'string' ? parsed.paymentIntentId : undefined,
      providerSessionId: typeof parsed.providerSessionId === 'string' ? parsed.providerSessionId : undefined,
      providerTransactionRef:
        typeof parsed.providerTransactionRef === 'string' ? parsed.providerTransactionRef : undefined,
      observedStatus: parsed.observedStatus as VerifiedWebhookEnvelope['observedStatus'],
      observedAmountMinorUnits: Number(parsed.observedAmountMinorUnits),
      observedCurrency: parsed.observedCurrency as VerifiedWebhookEnvelope['observedCurrency'],
      environment: this.expectedEnvironment,
      eventTimestamp: parsed.eventTimestamp,
      isTestFixture: true
    };

    return {
      isVerified: true,
      envelope
    };
  }
}
