import type { SubscriptionResult } from '../types/subscriptionTypes';

export interface StoreProduct {
  productId: string;
  title: string;
  localizedPrice: string;
  currencyCode: string;
  billingInterval: 'monthly';
}

export type PurchaseStatus =
  | 'pending_verification'
  | 'canceled'
  | 'deferred'
  | 'unavailable'
  | 'failed';

export interface PurchaseOutcome {
  status: PurchaseStatus;
  productId: string;
  providerTransactionId: string | null;
  message?: string;
}

export interface RestoreOutcome {
  restoredCount: number;
  requiresBackendSync: boolean;
}

export interface StoreBillingAdapter {
  readonly isNativeBillingAvailable: boolean;
  loadProducts(productIds: string[]): Promise<SubscriptionResult<StoreProduct[]>>;
  purchaseMonthlySubscription(
    userId: string,
    productId: string,
  ): Promise<SubscriptionResult<PurchaseOutcome>>;
  restorePurchases(userId: string): Promise<SubscriptionResult<RestoreOutcome>>;
}

export class UnavailableStoreBillingAdapter implements StoreBillingAdapter {
  readonly isNativeBillingAvailable = false;

  constructor(
    private readonly reason = 'Native store billing is not available in this runtime (Expo Go or unconfigured SDK).',
  ) {}

  async loadProducts(_productIds: string[]): Promise<SubscriptionResult<StoreProduct[]>> {
    return {
      ok: false,
      error: { code: 'NOT_CONFIGURED', message: this.reason },
    };
  }

  async purchaseMonthlySubscription(
    _userId: string,
    _productId: string,
  ): Promise<SubscriptionResult<PurchaseOutcome>> {
    return {
      ok: false,
      error: { code: 'NOT_CONFIGURED', message: this.reason },
    };
  }

  async restorePurchases(_userId: string): Promise<SubscriptionResult<RestoreOutcome>> {
    return {
      ok: false,
      error: { code: 'NOT_CONFIGURED', message: this.reason },
    };
  }
}

export class PurchaseInFlightGuard {
  private inFlight = false;

  async run<T>(fn: () => Promise<SubscriptionResult<T>>): Promise<SubscriptionResult<T>> {
    if (this.inFlight) {
      return {
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'A purchase or restore operation is already in progress.',
        },
      };
    }
    this.inFlight = true;
    try {
      return await fn();
    } finally {
      this.inFlight = false;
    }
  }
}
