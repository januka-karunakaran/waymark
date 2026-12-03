/**
 * Waymark Mobile — Feature 05.4: Payment Gateway & Secure Checkout
 * Task 05.4.3: Provider Status Reconciliation Interface
 */

import { CurrencyCode } from '../../../../mobile/src/features/booking/types/fareTypes';
import { PaymentErrorCode, PaymentProviderCode, PaymentStatus } from '../../../../mobile/src/features/payments/types/paymentTypes';

export interface ProviderStatusQueryResult {
  success: boolean;
  providerCode: PaymentProviderCode;
  providerStatus?: PaymentStatus;
  amountMinorUnits?: number;
  currency?: CurrencyCode;
  errorCode?: PaymentErrorCode;
  errorMessage?: string;
}

export interface PaymentStatusReconciler {
  isConfigured(): boolean;
  fetchAuthoritativeProviderStatus(providerSessionId: string): Promise<ProviderStatusQueryResult>;
}

export class UnconfiguredPaymentStatusReconciler implements PaymentStatusReconciler {
  isConfigured(): boolean {
    return false;
  }

  async fetchAuthoritativeProviderStatus(
    _providerSessionId: string
  ): Promise<ProviderStatusQueryResult> {
    return {
      success: false,
      providerCode: 'unconfigured',
      errorCode: 'NOT_CONFIGURED',
      errorMessage: 'Provider status reconciliation API is not configured.'
    };
  }
}
