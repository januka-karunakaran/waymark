/**
 * Waymark Mobile — Feature 05.4: Payment Gateway & Secure Checkout
 * Task 05.4.2: Provider-Independent Payment Provider Abstraction
 */

import { CurrencyCode } from '../../../../mobile/src/features/booking/types/fareTypes';
import {
  PaymentProviderCapability,
  PaymentProviderCode,
  ProviderCreateSessionInput,
  ProviderCreateSessionResult
} from '../types';

export interface ServerPaymentProvider {
  isConfigured(): boolean;
  getCapability(): PaymentProviderCapability;
  createHostedSession(input: ProviderCreateSessionInput): Promise<ProviderCreateSessionResult>;
}

/**
 * Production Safe Default:
 * No merchant account or gateway credentials exist.
 * Strictly fails closed with NOT_CONFIGURED and never fabricates checkout URLs.
 */
export class UnconfiguredPaymentProvider implements ServerPaymentProvider {
  isConfigured(): boolean {
    return false;
  }

  getCapability(): PaymentProviderCapability {
    return {
      providerCode: 'unconfigured',
      readiness: 'not_configured',
      supportedCurrencies: [],
      supportsHostedCheckout: false,
      supportsRefunds: false,
      reason: 'No approved payment gateway or merchant account is configured.'
    };
  }

  async createHostedSession(
    _input: ProviderCreateSessionInput
  ): Promise<ProviderCreateSessionResult> {
    return {
      success: false,
      providerCode: 'unconfigured',
      errorCode: 'NOT_CONFIGURED',
      errorMessage: 'Payment gateway is not configured. Live checkout is disabled.'
    };
  }
}

/**
 * Isolated Test Double Payment Provider for automated tests only.
 * NEVER used in production.
 */
export class TestDoublePaymentProvider implements ServerPaymentProvider {
  private providerCode: PaymentProviderCode;
  private supportedCurrencies: readonly CurrencyCode[];
  private simulateOutage: boolean;
  private simulateInvalidResponse: boolean;
  private sessionCounter = 0;

  constructor(options?: {
    providerCode?: PaymentProviderCode;
    supportedCurrencies?: readonly CurrencyCode[];
    simulateOutage?: boolean;
    simulateInvalidResponse?: boolean;
  }) {
    this.providerCode = options?.providerCode ?? 'payhere';
    this.supportedCurrencies = options?.supportedCurrencies ?? ['LKR', 'USD'];
    this.simulateOutage = Boolean(options?.simulateOutage);
    this.simulateInvalidResponse = Boolean(options?.simulateInvalidResponse);
  }

  isConfigured(): boolean {
    return true;
  }

  setSimulateOutage(val: boolean): void {
    this.simulateOutage = val;
  }

  getCapability(): PaymentProviderCapability {
    return {
      providerCode: this.providerCode,
      readiness: this.simulateOutage ? 'unavailable' : 'ready',
      supportedCurrencies: this.supportedCurrencies,
      supportsHostedCheckout: true,
      supportsRefunds: false
    };
  }

  async createHostedSession(
    input: ProviderCreateSessionInput
  ): Promise<ProviderCreateSessionResult> {
    if (this.simulateOutage) {
      return {
        success: false,
        providerCode: this.providerCode,
        errorCode: 'PROVIDER_UNAVAILABLE',
        errorMessage: 'Payment provider is temporarily unavailable.'
      };
    }

    if (this.simulateInvalidResponse) {
      return {
        success: true,
        providerCode: this.providerCode,
        providerSessionId: 'sess_bad_url_001',
        checkoutUrl: 'http://insecure.evil.example/pay'
      };
    }

    this.sessionCounter += 1;
    const sessionId = `sess_test_${this.providerCode}_${this.sessionCounter}`;
    return {
      success: true,
      providerCode: this.providerCode,
      providerSessionId: sessionId,
      checkoutUrl: `https://sandbox.payhere.lk/pay/checkout/${sessionId}`,
      expiresAt: input.expiresAt
    };
  }
}
