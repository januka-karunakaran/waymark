import {
  createSubscriptionService,
  hasPremiumBenefit,
  isEntitlementCurrentlyActive,
  isPlanPurchasable,
  isValidSubscriptionState,
  UnavailableSubscriptionService,
} from '../index';

describe('Feature 08.1 — Subscription & Entitlement Foundation', () => {
  it('validates lifecycle states', () => {
    expect(isValidSubscriptionState('ACTIVE')).toBe(true);
    expect(isValidSubscriptionState('CANCELED')).toBe(true);
    expect(isValidSubscriptionState('REVOKED')).toBe(true);
    expect(isValidSubscriptionState('CLIENT_HACKED')).toBe(false);
  });

  it('retains access for canceled subscription until validUntil, then revokes', () => {
    const now = Date.parse('2026-12-06T10:00:00.000Z');
    const canceledStillValid = {
      userId: 'u-1',
      tier: 'premium' as const,
      lifecycleState: 'CANCELED' as const,
      validUntil: '2026-12-10T10:00:00.000Z',
      sourceSubscriptionId: 'sub-1',
      billingDomain: 'digital_membership' as const,
      updatedAt: '2026-12-06T09:00:00.000Z',
    };
    expect(isEntitlementCurrentlyActive(canceledStillValid, now)).toBe(true);
    expect(hasPremiumBenefit(canceledStillValid, 'advanced_journey_preferences', now)).toBe(true);

    const expired = {
      ...canceledStillValid,
      validUntil: '2026-12-05T10:00:00.000Z',
    };
    expect(isEntitlementCurrentlyActive(expired, now)).toBe(false);

    const revoked = {
      ...canceledStillValid,
      lifecycleState: 'REVOKED' as const,
    };
    expect(isEntitlementCurrentlyActive(revoked, now)).toBe(false);
  });

  it('blocks purchasing when store products are not configured', () => {
    expect(
      isPlanPurchasable({
        id: 'plan-1',
        code: 'waymark_premium_monthly',
        name: 'Waymark Premium',
        tier: 'premium',
        billingInterval: 'monthly',
        planningPriceLkr: 499,
        appleProductId: null,
        googleProductId: null,
        benefits: ['advanced_journey_preferences'],
        isStoreConfigured: false,
      }),
    ).toBe(false);
  });

  it('fails closed when subscription service is unavailable', async () => {
    const service = createSubscriptionService(null);
    expect(service).toBeInstanceOf(UnavailableSubscriptionService);
    const res = await service.getEntitlement('u-1');
    expect(res.ok).toBe(false);
  });
});
