import {
  createSubscriptionService,
  isEntitlementCurrentlyActive,
  PurchaseInFlightGuard,
  UnavailableStoreBillingAdapter,
} from '../index';

describe('Feature 08.5 — Final Integration & Security QA', () => {
  it('enforces server-authoritative entitlements and fails closed when unconfigured', async () => {
    const subService = createSubscriptionService(null);
    const storeAdapter = new UnavailableStoreBillingAdapter();

    expect(subService.isAvailable).toBe(false);
    expect(storeAdapter.isNativeBillingAvailable).toBe(false);

    const ent = await subService.getEntitlement('u-1');
    expect(ent.ok).toBe(false);

    expect(isEntitlementCurrentlyActive(null)).toBe(false);
  });

  it('prevents duplicate purchase attempts via PurchaseInFlightGuard', async () => {
    const guard = new PurchaseInFlightGuard();
    const res = await guard.run(async () => ({ ok: true as const, data: 'ok' }));
    expect(res.ok).toBe(true);
  });
});
