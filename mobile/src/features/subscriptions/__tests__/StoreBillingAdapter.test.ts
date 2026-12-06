import {
  PurchaseInFlightGuard,
  UnavailableStoreBillingAdapter,
} from '../index';

describe('Feature 08.2 — Store Billing Adapter & Guards', () => {
  it('fails closed when native store billing is unavailable', async () => {
    const adapter = new UnavailableStoreBillingAdapter();
    expect(adapter.isNativeBillingAvailable).toBe(false);

    const products = await adapter.loadProducts(['waymark_premium_monthly']);
    expect(products.ok).toBe(false);

    const purchase = await adapter.purchaseMonthlySubscription('u-1', 'waymark_premium_monthly');
    expect(purchase.ok).toBe(false);

    const restore = await adapter.restorePurchases('u-1');
    expect(restore.ok).toBe(false);
  });

  it('prevents duplicate concurrent purchase taps', async () => {
    const guard = new PurchaseInFlightGuard();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const first = guard.run(async () => {
      await gate;
      return { ok: true as const, data: 'done' };
    });

    const second = await guard.run(async () => ({ ok: true as const, data: 'duplicate' }));
    expect(second.ok).toBe(false);
    if (!second.ok) {
      expect(second.error.code).toBe('VALIDATION_ERROR');
    }

    release();
    const firstRes = await first;
    expect(firstRes.ok).toBe(true);
  });
});
